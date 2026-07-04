import { octree } from 'd3-octree';
import { PHYSICS_CONFIG } from './physicsConfig.js';
import { constrainEdgeLengths } from './edgeConstraints.js';
import { separateVertices } from './vertexSeparation.js';

function pairCode(a, b, stride) {
  return a < b ? a * stride + b : b * stride + a;
}

function linkedIndexPairs(links, stride) {
  const pairs = new Set();
  for (const link of links || []) {
    const source = link.source;
    const target = link.target;
    if (!Number.isInteger(source) || !Number.isInteger(target) || source === target) continue;
    pairs.add(pairCode(source, target, stride));
  }
  return pairs;
}

export class PhysicsGPUOctree {
  constructor(device) {
    this.device = device;
    this.nodeCount = 0;
    this.edgeCount = 0;
    this.alpha = PHYSICS_CONFIG.initialAlpha;
    this.alphaDecay = PHYSICS_CONFIG.alphaDecay;
    this.tickCount = 0;
    this.generation = 0;
    this.chargeStrength = PHYSICS_CONFIG.chargeStrength;
    this.setupPipelines();
  }

  destroyBuffers() {
    const buffers = [
      this.positionBuffer,
      this.fixedPositionBuffer,
      this.velocityBuffer,
      this.physicalPropsBuffer,
      this.halfLinkBuffer,
      this.nodeLinkOffsetBuffer,
      this.nodeLinkCountBuffer,
      this.paramsBuffer,
      this.stagingBuffer,
      this.stagingVelBuffer,
      this.octreeBuffer,
    ];
    for (const buffer of buffers) {
      try { buffer?.destroy?.(); } catch (e) {}
    }
    this.bindGroup = null;
  }

  dispose() {
    this.destroyBuffers();
  }

  setupPipelines() {
    const shaderCode = `
      struct Params {
        nodeCount: u32,
        edgeCount: u32,
        alpha: f32,
        velocityDecay: f32,
        linkStrength: f32,
        linkDistance: f32,
        chargeStrength: f32,
        chargeDistanceMax: f32,
        theta2: f32,
        distanceMin2: f32,
        gravityBase: f32,
        gravityMassInfluence: f32,
        chargeInertiaFactor: f32,
        maxVelocity: f32,
        gravityY: f32,
        pad3: u32,
      }

      struct OctreeNode {
        x: f32,
        y: f32,
        z: f32,
        value: f32,
        x0: f32, y0: f32, z0: f32, pad0: f32,
        x1: f32, y1: f32, z1: f32, pad1: f32,
        childIndices: array<i32, 8>,
        dataIndex: i32,
        isLeaf: u32,
        pad2: u32, pad3: u32,
      }

      @group(0) @binding(0) var<storage, read_write> positions: array<vec4f>;
      @group(0) @binding(1) var<storage, read_write> velocities: array<vec4f>;
      @group(0) @binding(2) var<storage, read> halfLinks: array<vec2f>; // neighborIdx, weight
      @group(0) @binding(3) var<storage, read> nodeLinkOffsets: array<u32>;
      @group(0) @binding(4) var<storage, read> nodeLinkCounts: array<u32>;
      @group(0) @binding(5) var<uniform> params: Params;
      @group(0) @binding(6) var<storage, read> fixedPositions: array<vec4f>;
      @group(0) @binding(7) var<storage, read> octreeNodes: array<OctreeNode>;
      @group(0) @binding(8) var<storage, read> physicalProps: array<vec2f>; // x: mass, y: stiffness

      @compute @workgroup_size(64)
      fn applyChargeOctree(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        
        let pos = positions[i].xyz;
        let phys = physicalProps[i];
        let mass = phys.x;
        var force = vec3f(0.0);
        
        var stack: array<u32, 64>;
        var stackSize = 1u;
        stack[0] = 0u;
        
        while (stackSize > 0u) {
          stackSize -= 1u;
          let nodeIdx = stack[stackSize];
          let node = octreeNodes[nodeIdx];
          
          if (node.value == 0.0) { continue; }
          
          var dx = node.x - pos.x;
          var dy = node.y - pos.y;
          var dz = node.z - pos.z;
          var l = dx*dx + dy*dy + dz*dz;
          
          // Jiggle for co-located or near co-located nodes
          if (l < 0.000001) {
            let combinedIdx = i + u32(abs(node.dataIndex));
            dx = 0.01 * (f32(combinedIdx % 3u) - 1.0);
            dy = 0.01 * (f32((combinedIdx + 1u) % 3u) - 1.0);
            dz = 0.01 * (f32((combinedIdx + 2u) % 3u) - 1.0);
            l = dx*dx + dy*dy + dz*dz;
          }
          
          let w = node.x1 - node.x0;
          
          if (w * w / params.theta2 < l) {
            if (l < params.chargeDistanceMax * params.chargeDistanceMax) {
              var fl = l;
              if (fl < params.distanceMin2) {
                fl = sqrt(params.distanceMin2 * fl);
              }
              
              // Mass increases resistance to repulsion (inertia in field)
              let forceMag = node.value * params.alpha / (fl * (1.0 + mass * params.chargeInertiaFactor));
              force += vec3f(dx * forceMag, dy * forceMag, dz * forceMag);
            }
          }
          else if (node.isLeaf == 0u) {
            for (var c = 0; c < 8; c++) {
              if (node.childIndices[c] >= 0 && stackSize < 64u) {
                stack[stackSize] = u32(node.childIndices[c]);
                stackSize += 1u;
              }
            }
          }
          else {
            // Leaves need exact particle-particle handling. Treating a leaf as
            // one aggregate center makes co-located/nearby vertices repel badly.
            for (var j = 0u; j < params.nodeCount; j++) {
              if (j == i) { continue; }

              let otherPos = positions[j].xyz;
              if (otherPos.x >= node.x0 && otherPos.x < node.x1 &&
                  otherPos.y >= node.y0 && otherPos.y < node.y1 &&
                  otherPos.z >= node.z0 && otherPos.z < node.z1) {
                var pdx = otherPos.x - pos.x;
                var pdy = otherPos.y - pos.y;
                var pdz = otherPos.z - pos.z;
                var pl = pdx*pdx + pdy*pdy + pdz*pdz;

                if (pl < params.chargeDistanceMax * params.chargeDistanceMax) {
                  if (pl < 0.000001) {
                    let combinedIdx = i + j;
                    pdx = 0.01 * (f32(combinedIdx % 3u) - 1.0);
                    pdy = 0.01 * (f32((combinedIdx + 1u) % 3u) - 1.0);
                    pdz = 0.01 * (f32((combinedIdx + 2u) % 3u) - 1.0);
                    pl = pdx*pdx + pdy*pdy + pdz*pdz;
                  }
                  if (pl < params.distanceMin2) {
                    pl = sqrt(params.distanceMin2 * pl);
                  }

                  let forceMag = params.chargeStrength * params.alpha / (pl * (1.0 + mass * params.chargeInertiaFactor));
                  force += vec3f(pdx * forceMag, pdy * forceMag, pdz * forceMag);
                }
              }
            }
          }
        }
        
        velocities[i] += vec4f(force, 0.0);
      }

      @compute @workgroup_size(64)
      fn applyLinks(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        
        let pos = positions[i].xyz;
        var force = vec3f(0.0);
        
        let start = nodeLinkOffsets[i];
        let count = nodeLinkCounts[i];
        
        for (var k = 0u; k < count; k++) {
          let link = halfLinks[start + k];
          let j = u32(link.x);
          let weight = link.y;
          
          let otherPos = positions[j].xyz;
          var delta = otherPos - pos;
          var dist = length(delta);
          if (dist < 0.001) {
            delta.x += 0.001;
            dist = length(delta);
          }
          
          // Links are hard priority: no mass affection here
          let l = (dist - params.linkDistance) / dist * params.alpha * params.linkStrength;
          force += delta * l * weight;
        }
        
        velocities[i] += vec4f(force, 0.0);
      }

      @compute @workgroup_size(64)
      fn integrate(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        
        let fixed = fixedPositions[i];
        let phys = physicalProps[i];
        let mass = phys.x;
        let stiffness = phys.y;
        
        // Check if node has fixed position (w component = 1.0 means fixed)
        if (fixed.w > 0.5) {
          // Reset to fixed position and zero velocity
          positions[i] = vec4f(fixed.xyz, 0.0);
          velocities[i] = vec4f(0.0);
        } else {
          // Normal integration
          var vel = velocities[i];
          
          // Match d3.forceY: velocity changes by target distance * strength * alpha.
          vel.y += (params.gravityY - positions[i].y) *
            (params.gravityBase + mass * params.gravityMassInfluence) * params.alpha;
          
          // Apply global decay AND local stiffness (damping/inertia)
          // stiffness = 1.0 means no movement (frozen)
          // stiffness = 0.0 means normal decay
          vel *= (params.velocityDecay * (1.0 - stiffness));
          
          // Clamp velocity to prevent explosion
          let maxVel = params.maxVelocity;
          let vMag = length(vel);
          if (vMag > maxVel) {
            vel = vel * (maxVel / vMag);
          }
          
          velocities[i] = vel;
          positions[i] += vel;
          
          // Clamp position to stay within a sane range
          positions[i] = clamp(positions[i], vec4f(-2000.0), vec4f(2000.0));
        }
      }
    `;

    const shaderModule = this.device.createShaderModule({ code: shaderCode });

    const bindGroupLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      ],
    });

    const pipelineLayout = this.device.createPipelineLayout({
      bindGroupLayouts: [bindGroupLayout],
    });

    this.applyChargePipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: shaderModule, entryPoint: 'applyChargeOctree' },
    });

    this.applyLinksPipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: shaderModule, entryPoint: 'applyLinks' },
    });

    this.integratePipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: shaderModule, entryPoint: 'integrate' },
    });

    this.bindGroupLayout = bindGroupLayout;
  }

  init(nodes, links) {
    this.destroyBuffers();
    this.generation++;
    this.nodeCount = nodes.length;
    this.nodes = nodes.map((n, i) => ({...n, index: i}));
    const seenLinks = new Set();
    const validLinks = links.filter((link) => {
      const source = link.source;
      const target = link.target;
      if (!Number.isInteger(source) || !Number.isInteger(target)) return false;
      if (source < 0 || target < 0 || source >= this.nodeCount || target >= this.nodeCount) return false;
      if (source === target) return false;
      const a = Math.min(source, target);
      const b = Math.max(source, target);
      const key = `${a}-${b}`;
      if (seenLinks.has(key)) return false;
      seenLinks.add(key);
      return true;
    });
    this.edgeCount = validLinks.length;
    this.links = validLinks.map((link) => ({ source: link.source, target: link.target }));

    const count = new Array(this.nodeCount).fill(0);
    validLinks.forEach(link => {
      count[link.source]++;
      count[link.target]++;
    });

    this.linkBias = validLinks.map(link =>
      count[link.source] / (count[link.source] + count[link.target])
    );

    this.rebuildOctree();

    const positions = new Float32Array(nodes.length * 4);
    const fixedPositions = new Float32Array(nodes.length * 4);
    
    for (let i = 0; i < nodes.length; i++) {
      positions[i * 4] = nodes[i].x ?? 0;
      positions[i * 4 + 1] = nodes[i].y ?? 0;
      positions[i * 4 + 2] = nodes[i].z ?? 0;
      positions[i * 4 + 3] = 0;
      
      // Check if node has fixed position
      const hasFixed = nodes[i].fx !== undefined && nodes[i].fx !== null;
      fixedPositions[i * 4] = hasFixed ? (nodes[i].fx ?? 0) : 0;
      fixedPositions[i * 4 + 1] = hasFixed ? (nodes[i].fy ?? 0) : 0;
      fixedPositions[i * 4 + 2] = hasFixed ? (nodes[i].fz ?? 0) : 0;
      fixedPositions[i * 4 + 3] = hasFixed ? 1.0 : 0.0; // w=1 means fixed
    }

    this.positionBuffer = this.device.createBuffer({
      size: positions.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Float32Array(this.positionBuffer.getMappedRange()).set(positions);
    this.positionBuffer.unmap();

    this.fixedPositionBuffer = this.device.createBuffer({
      size: fixedPositions.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Float32Array(this.fixedPositionBuffer.getMappedRange()).set(fixedPositions);
    this.fixedPositionBuffer.unmap();

    const velocities = new Float32Array(nodes.length * 4);
    for (let i = 0; i < nodes.length; i++) {
      velocities[i * 4] = nodes[i].vx ?? 0;
      velocities[i * 4 + 1] = nodes[i].vy ?? 0;
      velocities[i * 4 + 2] = nodes[i].vz ?? 0;
      velocities[i * 4 + 3] = 0;
    }

    this.velocityBuffer = this.device.createBuffer({
      size: velocities.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Float32Array(this.velocityBuffer.getMappedRange()).set(velocities);
    this.velocityBuffer.unmap();

    const physicalProps = new Float32Array(nodes.length * 2);
    for (let i = 0; i < nodes.length; i++) {
      physicalProps[i * 2] = nodes[i].mass ?? 1.0;
      physicalProps[i * 2 + 1] = nodes[i].stiffness ?? 0.0;
    }

    this.physicalPropsBuffer = this.device.createBuffer({
      size: physicalProps.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Float32Array(this.physicalPropsBuffer.getMappedRange()).set(physicalProps);
    this.physicalPropsBuffer.unmap();

    // Prepare node-based links
    const nodeLinkOffsets = new Uint32Array(this.nodeCount);
    let currentOffset = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      nodeLinkOffsets[i] = currentOffset;
      currentOffset += count[i];
    }
    
    const halfLinks = new ArrayBuffer(Math.max(currentOffset * 8, 8));
    const hlF32 = new Float32Array(halfLinks);
    
    const currentCounts = new Uint32Array(this.nodeCount);
    validLinks.forEach((link, i) => {
      const bias = this.linkBias[i];
      
      // Source
      const sIdx = (nodeLinkOffsets[link.source] + currentCounts[link.source]) * 2;
      hlF32[sIdx] = link.target;
      hlF32[sIdx + 1] = 1.0 - bias;
      currentCounts[link.source]++;
      
      // Target
      const tIdx = (nodeLinkOffsets[link.target] + currentCounts[link.target]) * 2;
      hlF32[tIdx] = link.source;
      hlF32[tIdx + 1] = bias;
      currentCounts[link.target]++;
    });

    this.halfLinkBuffer = this.device.createBuffer({
      size: halfLinks.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint8Array(this.halfLinkBuffer.getMappedRange()).set(new Uint8Array(halfLinks));
    this.halfLinkBuffer.unmap();

    this.nodeLinkOffsetBuffer = this.device.createBuffer({
      size: Math.max(nodeLinkOffsets.byteLength, 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint32Array(this.nodeLinkOffsetBuffer.getMappedRange()).set(nodeLinkOffsets);
    this.nodeLinkOffsetBuffer.unmap();

    const nodeLinkCounts = new Uint32Array(count);
    this.nodeLinkCountBuffer = this.device.createBuffer({
      size: Math.max(nodeLinkCounts.byteLength, 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint32Array(this.nodeLinkCountBuffer.getMappedRange()).set(nodeLinkCounts);
    this.nodeLinkCountBuffer.unmap();

    // Create mixed-type params buffer
    // 0: nodeCount (u32)
    // 1: edgeCount (u32)
    // 2-9: floats
    // 10-11: pads (u32)
    const paramsBuffer = new ArrayBuffer(64);
    const paramsF32 = new Float32Array(paramsBuffer);
    const paramsU32 = new Uint32Array(paramsBuffer);

    paramsU32[0] = this.nodeCount;
    paramsU32[1] = this.edgeCount;
    paramsF32[2] = this.alpha;
    paramsF32[3] = PHYSICS_CONFIG.velocityDecay;
    paramsF32[4] = PHYSICS_CONFIG.linkStrength;
    paramsF32[5] = PHYSICS_CONFIG.linkDistance;
    paramsF32[6] = PHYSICS_CONFIG.chargeStrength;
    paramsF32[7] = PHYSICS_CONFIG.chargeDistanceMax;
    paramsF32[8] = PHYSICS_CONFIG.theta2;
    paramsF32[9] = PHYSICS_CONFIG.distanceMin2;
    paramsF32[10] = PHYSICS_CONFIG.gravityBase;
    paramsF32[11] = PHYSICS_CONFIG.gravityMassInfluence;
    paramsF32[12] = PHYSICS_CONFIG.chargeInertiaFactor;
    paramsF32[13] = PHYSICS_CONFIG.maxVelocity;
    paramsF32[14] = PHYSICS_CONFIG.gravityY;
    paramsU32[15] = 0;   // pad3

    this.paramsBuffer = this.device.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint8Array(this.paramsBuffer.getMappedRange()).set(new Uint8Array(paramsBuffer));
    this.paramsBuffer.unmap();

    this.chargeStrength = paramsF32[6]; // Store for rebuildOctree

    this.stagingBuffer = this.device.createBuffer({
      size: Math.max(this.nodeCount * 16, 16),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });

    this.stagingVelBuffer = this.device.createBuffer({
      size: Math.max(this.nodeCount * 16, 16),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });

    this.paramsF32 = paramsF32; // Store reference to update alpha later
    this.createBindGroup();
  }

  rebuildOctree() {
    const validNodes = this.nodes.filter(n => isFinite(n.x) && isFinite(n.y) && isFinite(n.z));
    const tree = octree(validNodes, d => d.x, d => d.y, d => d.z);
    
    const flatTree = [];
    const nodeMap = new Map();
    
    const flatten = (node, bounds) => {
      const idx = flatTree.length;
      const entry = {
        x: 0, y: 0, z: 0,
        value: 0,
        x0: bounds.x0, y0: bounds.y0, z0: bounds.z0,
        x1: bounds.x1, y1: bounds.y1, z1: bounds.z1,
        childIndices: new Array(8).fill(-1),
        dataIndex: -1,
        isLeaf: 0,
      };
      
      flatTree.push(entry);
      nodeMap.set(node, idx);
      
      if (node.length) {
        const xm = (bounds.x0 + bounds.x1) / 2;
        const ym = (bounds.y0 + bounds.y1) / 2;
        const zm = (bounds.z0 + bounds.z1) / 2;
        
        for (let i = 0; i < 8; i++) {
          if (node[i]) {
            const childBounds = {
              x0: (i & 1) ? xm : bounds.x0,
              x1: (i & 1) ? bounds.x1 : xm,
              y0: (i & 2) ? ym : bounds.y0,
              y1: (i & 2) ? bounds.y1 : ym,
              z0: (i & 4) ? zm : bounds.z0,
              z1: (i & 4) ? bounds.z1 : zm,
            };
            entry.childIndices[i] = flatten(node[i], childBounds);
          }
        }
      } else {
        entry.isLeaf = 1;
        entry.dataIndex = node.data.index !== undefined ? node.data.index : -1;
        entry.x = node.data.x;
        entry.y = node.data.y;
        entry.z = node.data.z;
        
        // Handle linked list of co-located points (node.next)
        let val = this.chargeStrength;
        let n = node;
        while (n.next) {
          val += this.chargeStrength;
          n = n.next;
        }
        entry.value = val;
      }
      
      return idx;
    }
    
    const extent = tree.extent();
    if (extent) {
      const root = tree.root();
      flatten(root, {
        x0: extent[0][0], y0: extent[0][1], z0: extent[0][2],
        x1: extent[1][0], y1: extent[1][1], z1: extent[1][2],
      });
      this.octreeNodeCount = flatTree.length;
    } else {
      this.octreeNodeCount = 0;
    }

    if (flatTree.length === 0) {
      flatTree.push({
        x: 0, y: 0, z: 0, value: 0,
        x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0,
        childIndices: new Array(8).fill(-1),
        dataIndex: -1, isLeaf: 1
      });
    }
    
    for (let i = flatTree.length - 1; i >= 0; i--) {
      const node = flatTree[i];
      if (!node.isLeaf) {
        let totalValue = 0;
        let totalWeight = 0;
        let wx = 0, wy = 0, wz = 0;
        
        for (const childIdx of node.childIndices) {
          if (childIdx >= 0) {
            const child = flatTree[childIdx];
            totalValue += child.value;
            const weight = Math.abs(child.value);
            wx += child.x * weight;
            wy += child.y * weight;
            wz += child.z * weight;
            totalWeight += weight;
          }
        }
        
        node.value = totalValue; // Sum of strengths, matching d3-force
        if (totalWeight > 0) {
          node.x = wx / totalWeight;
          node.y = wy / totalWeight;
          node.z = wz / totalWeight;
        }
      }
    }
    
    const octreeData = new ArrayBuffer(flatTree.length * 24 * 4); // 24 words = 96 bytes
    const f32View = new Float32Array(octreeData);
    const i32View = new Int32Array(octreeData);
    const u32View = new Uint32Array(octreeData);
    
    for (let i = 0; i < flatTree.length; i++) {
      const node = flatTree[i];
      const offset = i * 24;
      f32View[offset] = node.x;
      f32View[offset + 1] = node.y;
      f32View[offset + 2] = node.z;
      f32View[offset + 3] = node.value;
      f32View[offset + 4] = node.x0;
      f32View[offset + 5] = node.y0;
      f32View[offset + 6] = node.z0;
      f32View[offset + 7] = 0; // pad0
      f32View[offset + 8] = node.x1;
      f32View[offset + 9] = node.y1;
      f32View[offset + 10] = node.z1;
      f32View[offset + 11] = 0; // pad1
      for (let j = 0; j < 8; j++) {
        i32View[offset + 12 + j] = node.childIndices[j];
      }
      i32View[offset + 20] = node.dataIndex;
      u32View[offset + 21] = node.isLeaf;
      u32View[offset + 22] = 0; // pad2
      u32View[offset + 23] = 0; // pad3
    }
    
    try { this.octreeBuffer?.destroy?.(); } catch (e) {}
    this.octreeBuffer = this.device.createBuffer({
      size: Math.max(octreeData.byteLength, 16),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint8Array(this.octreeBuffer.getMappedRange()).set(new Uint8Array(octreeData));
    this.octreeBuffer.unmap();
  }

  createBindGroup() {
    this.bindGroup = this.device.createBindGroup({
      layout: this.bindGroupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.positionBuffer } },
        { binding: 1, resource: { buffer: this.velocityBuffer } },
        { binding: 2, resource: { buffer: this.halfLinkBuffer } },
        { binding: 3, resource: { buffer: this.nodeLinkOffsetBuffer } },
        { binding: 4, resource: { buffer: this.nodeLinkCountBuffer } },
        { binding: 5, resource: { buffer: this.paramsBuffer } },
        { binding: 6, resource: { buffer: this.fixedPositionBuffer } },
        { binding: 7, resource: { buffer: this.octreeBuffer } },
        { binding: 8, resource: { buffer: this.physicalPropsBuffer } },
      ],
    });
  }

  async tick(iterations = 1) {
    if (!this.bindGroup) return; // Not initialized yet

    this.tickCount++;
    
    this.alpha += (0 - this.alpha) * this.alphaDecay;
    this.paramsF32[2] = this.alpha;
    this.device.queue.writeBuffer(this.paramsBuffer, 8, this.paramsF32, 2, 1);
    
    for (let i = 0; i < iterations; i++) {
      const commandEncoder = this.device.createCommandEncoder();
      
      // Top-level priority: Link force
      const linksPass = commandEncoder.beginComputePass();
      linksPass.setPipeline(this.applyLinksPipeline);
      linksPass.setBindGroup(0, this.bindGroup);
      linksPass.dispatchWorkgroups(Math.ceil(this.nodeCount / 64));
      linksPass.end();

      const chargePass = commandEncoder.beginComputePass();
      chargePass.setPipeline(this.applyChargePipeline);
      chargePass.setBindGroup(0, this.bindGroup);
      chargePass.dispatchWorkgroups(Math.ceil(this.nodeCount / 64));
      chargePass.end();

      const integratePass = commandEncoder.beginComputePass();
      integratePass.setPipeline(this.integratePipeline);
      integratePass.setBindGroup(0, this.bindGroup);
      integratePass.dispatchWorkgroups(Math.ceil(this.nodeCount / 64));
      integratePass.end();
      
      this.device.queue.submit([commandEncoder.finish()]);
    }
    
    await this.device.queue.onSubmittedWorkDone();
    
    // Rebuild octree for next frame
    const state = await this.readState();
    
    // Check if read was aborted due to generation change
    if (state.positions.length === 0 && this.nodeCount > 0) {
      return state;
    }

    this.constrainRuntimeEdges(state);

    for (let i = 0; i < this.nodeCount; i++) {
      if (state.positions[i]) {
        this.nodes[i].x = state.positions[i].x;
        this.nodes[i].y = state.positions[i].y;
        this.nodes[i].z = state.positions[i].z;
        this.nodes[i].vx = state.velocities[i].x;
        this.nodes[i].vy = state.velocities[i].y;
        this.nodes[i].vz = state.velocities[i].z;
      }
    }
    this.rebuildOctree();
    this.createBindGroup();
    return state;
  }

  constrainRuntimeEdges(state) {
    if (!state.positions.length || !this.links?.length) return;

    const nodes = state.positions.map((position, index) => ({
      ...this.nodes[index],
      x: position.x,
      y: position.y,
      z: position.z,
      vx: state.velocities[index]?.x ?? 0,
      vy: state.velocities[index]?.y ?? 0,
      vz: state.velocities[index]?.z ?? 0,
    }));
    const stats = constrainEdgeLengths(nodes, this.links, {
      iterations: PHYSICS_CONFIG.runtimeEdgeConstraintIterations,
      correctionStrength: PHYSICS_CONFIG.runtimeEdgeConstraintCorrection,
      numericEndpoints: 'index',
      measureStats: false,
    });
    let adjusted = stats.adjusted;

    const shouldSeparate =
      PHYSICS_CONFIG.runtimeVertexSeparationEnabled
      && this.nodeCount <= PHYSICS_CONFIG.runtimeVertexSeparationMaxNodes
      && this.tickCount % Math.max(1, PHYSICS_CONFIG.runtimeVertexSeparationInterval) === 0;

    if (shouldSeparate) {
      const separationStats = separateVertices(nodes, {
        iterations: PHYSICS_CONFIG.runtimeVertexSeparationIterations,
        ignoredPairs: linkedIndexPairs(this.links, nodes.length),
        ignoredPairStride: nodes.length,
      });
      adjusted += separationStats.adjusted;
      if (separationStats.adjusted > 0) {
        const postSeparationEdgeStats = constrainEdgeLengths(nodes, this.links, {
          iterations: PHYSICS_CONFIG.runtimeEdgeConstraintIterations,
          correctionStrength: PHYSICS_CONFIG.runtimeEdgeConstraintCorrection,
          numericEndpoints: 'index',
          measureStats: false,
        });
        adjusted += postSeparationEdgeStats.adjusted;
      }
    }

    if (adjusted === 0) return;

    const positions = new Float32Array(this.nodeCount * 4);
    const velocities = new Float32Array(this.nodeCount * 4);
    for (let i = 0; i < this.nodeCount; i++) {
      const node = nodes[i];
      state.positions[i] = { x: node.x, y: node.y, z: node.z };
      state.velocities[i] = { x: node.vx ?? 0, y: node.vy ?? 0, z: node.vz ?? 0 };
      positions[i * 4] = state.positions[i].x;
      positions[i * 4 + 1] = state.positions[i].y;
      positions[i * 4 + 2] = state.positions[i].z;
      velocities[i * 4] = state.velocities[i].x;
      velocities[i * 4 + 1] = state.velocities[i].y;
      velocities[i * 4 + 2] = state.velocities[i].z;
    }
    this.device.queue.writeBuffer(this.positionBuffer, 0, positions);
    this.device.queue.writeBuffer(this.velocityBuffer, 0, velocities);
  }

  async readState() {
    const posBuffer = this.stagingBuffer;
    const velBuffer = this.stagingVelBuffer;
    const gen = this.generation;
    if (!posBuffer || !velBuffer) return { positions: [], velocities: [] };

    const commandEncoder = this.device.createCommandEncoder();
    commandEncoder.copyBufferToBuffer(this.positionBuffer, 0, posBuffer, 0, this.nodeCount * 16);
    commandEncoder.copyBufferToBuffer(this.velocityBuffer, 0, velBuffer, 0, this.nodeCount * 16);
    this.device.queue.submit([commandEncoder.finish()]);

    try {
      await Promise.all([
        posBuffer.mapAsync(GPUMapMode.READ),
        velBuffer.mapAsync(GPUMapMode.READ)
      ]);
    } catch (e) {
      return { positions: [], velocities: [] };
    }
    
    // Check if generation changed while waiting (buffer was replaced)
    if (this.generation !== gen) {
      try { posBuffer.unmap(); } catch(e) {}
      try { velBuffer.unmap(); } catch(e) {}
      return { positions: [], velocities: [] };
    }

    const posData = new Float32Array(posBuffer.getMappedRange());
    const velData = new Float32Array(velBuffer.getMappedRange());
    
    const positions = [];
    const velocities = [];
    for (let i = 0; i < this.nodeCount; i++) {
      positions.push({
        x: posData[i * 4],
        y: posData[i * 4 + 1],
        z: posData[i * 4 + 2],
      });
      velocities.push({
        x: velData[i * 4],
        y: velData[i * 4 + 1],
        z: velData[i * 4 + 2],
      });
    }

    posBuffer.unmap();
    velBuffer.unmap();
    return { positions, velocities };
  }
}
