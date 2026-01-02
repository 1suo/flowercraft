import { octree } from 'd3-octree';

export class PhysicsGPUOctree {
  constructor(device) {
    this.device = device;
    this.nodeCount = 0;
    this.edgeCount = 0;
    this.alpha = 1.0;
    this.alphaDecay = 0.015;
    this.tickCount = 0;
    this.setupPipelines();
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
      @group(0) @binding(2) var<storage, read> edges: array<vec2u>;
      @group(0) @binding(3) var<storage, read> edgeBias: array<f32>;
      @group(0) @binding(4) var<storage, read> octreeNodes: array<OctreeNode>;
      @group(0) @binding(5) var<uniform> params: Params;
      @group(0) @binding(6) var<storage, read> fixedPositions: array<vec4f>;

      @compute @workgroup_size(64)
      fn applyChargeOctree(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        
        let pos = positions[i].xyz;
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
          
          let w = node.x1 - node.x0;
          
          if (w * w / params.theta2 < l) {
            if (l < params.chargeDistanceMax * params.chargeDistanceMax) {
              if (dx == 0.0) { dx = 0.000001; l += dx * dx; }
              if (dy == 0.0) { dy = 0.000001; l += dy * dy; }
              if (dz == 0.0) { dz = 0.000001; l += dz * dz; }
              
              if (l < params.distanceMin2) {
                l = sqrt(params.distanceMin2 * l);
              }
              
              let forceMag = node.value * params.alpha / l;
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
          else if (node.isLeaf == 1u) {
            // Process leaf particle using actual particle position (not leaf center)
            if (node.dataIndex != i32(i)) {
              let otherPos = positions[u32(node.dataIndex)].xyz;
              var dx2 = otherPos.x - pos.x;
              var dy2 = otherPos.y - pos.y;
              var dz2 = otherPos.z - pos.z;
              var l2 = dx2*dx2 + dy2*dy2 + dz2*dz2;
              
              if (l2 < params.chargeDistanceMax * params.chargeDistanceMax) {
                if (dx2 == 0.0) { dx2 = 0.000001; l2 += dx2 * dx2; }
                if (dy2 == 0.0) { dy2 = 0.000001; l2 += dy2 * dy2; }
                if (dz2 == 0.0) { dz2 = 0.000001; l2 += dz2 * dz2; }
                
                if (l2 < params.distanceMin2) {
                  l2 = sqrt(params.distanceMin2 * l2);
                }
                
                let forceMag = params.chargeStrength * params.alpha / l2;
                force += vec3f(dx2 * forceMag, dy2 * forceMag, dz2 * forceMag);
              }
            }
          }
        }
        
        velocities[i] += vec4f(force, 0.0);
      }

      @compute @workgroup_size(64)
      fn applyLinks(@builtin(global_invocation_id) id: vec3u) {
        let nodeIdx = id.x;
        if (nodeIdx >= params.nodeCount) { return; }
        
        let nodePos = positions[nodeIdx].xyz;
        let nodeVel = velocities[nodeIdx].xyz;
        var force = vec3f(0.0);
        
        // Iterate through all edges to find ones connected to this node
        for (var edgeIdx = 0u; edgeIdx < params.edgeCount; edgeIdx++) {
          let edge = edges[edgeIdx];
          let sourceIdx = edge.x;
          let targetIdx = edge.y;
          
          // Skip self-loops
          if (sourceIdx == targetIdx) { continue; }
          
          var isSource = false;
          var isTarget = false;
          var otherIdx = 0u;
          var bias = 0.0;
          
          if (sourceIdx == nodeIdx) {
            isSource = true;
            otherIdx = targetIdx;
            bias = 1.0 - edgeBias[edgeIdx];
          } else if (targetIdx == nodeIdx) {
            isTarget = true;
            otherIdx = sourceIdx;
            bias = edgeBias[edgeIdx];
          } else {
            continue;
          }
          
          let otherPos = positions[otherIdx].xyz;
          let otherVel = velocities[otherIdx].xyz;
          
          var delta: vec3f;
          if (isTarget) {
            delta = nodePos + nodeVel - otherPos - otherVel;
          } else {
            delta = otherPos + otherVel - nodePos - nodeVel;
          }
          
          if (length(delta) < 0.0001) {
            delta.x += 0.00001;
          }
          
          let dist = length(delta);
          let l = (dist - params.linkDistance) / dist * params.alpha * params.linkStrength;
          let linkForce = delta * l;
          
          if (isTarget) {
            force -= linkForce * bias;
          } else {
            force += linkForce * bias;
          }
        }
        
        velocities[nodeIdx] += vec4f(force, 0.0);
      }

      @compute @workgroup_size(64)
      fn integrate(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        
        let fixed = fixedPositions[i];
        
        // Check if node has fixed position (w component = 1.0 means fixed)
        if (fixed.w > 0.5) {
          // Reset to fixed position and zero velocity
          positions[i] = vec4f(fixed.xyz, 0.0);
          velocities[i] = vec4f(0.0);
        } else {
          // Normal integration
          var vel = velocities[i];
          vel *= params.velocityDecay;
          velocities[i] = vel;
          positions[i] += vel;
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
    this.nodeCount = nodes.length;
    this.edgeCount = links.length;
    this.nodes = nodes.map((n, i) => ({...n, index: i}));

    const count = new Array(this.nodeCount).fill(0);
    links.forEach(link => {
      count[link.source]++;
      count[link.target]++;
    });

    this.linkBias = links.map(link => 
      count[link.source] / (count[link.source] + count[link.target])
    );

    this.rebuildOctree();

    const positions = new Float32Array(nodes.length * 4);
    const fixedPositions = new Float32Array(nodes.length * 4);
    
    for (let i = 0; i < nodes.length; i++) {
      positions[i * 4] = nodes[i].x || 0;
      positions[i * 4 + 1] = nodes[i].y || 0;
      positions[i * 4 + 2] = nodes[i].z || 0;
      positions[i * 4 + 3] = 0;
      
      // Check if node has fixed position
      const hasFixed = nodes[i].fx !== undefined && nodes[i].fx !== null;
      fixedPositions[i * 4] = hasFixed ? nodes[i].fx : 0;
      fixedPositions[i * 4 + 1] = hasFixed ? nodes[i].fy : 0;
      fixedPositions[i * 4 + 2] = hasFixed ? nodes[i].fz : 0;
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
    this.velocityBuffer = this.device.createBuffer({
      size: velocities.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Float32Array(this.velocityBuffer.getMappedRange()).set(velocities);
    this.velocityBuffer.unmap();

    const edges = new Uint32Array(links.length * 2);
    const edgeBias = new Float32Array(links.length);
    
    for (let i = 0; i < links.length; i++) {
      edges[i * 2] = links[i].source;
      edges[i * 2 + 1] = links[i].target;
      edgeBias[i] = this.linkBias[i];
    }

    this.edgeBuffer = this.device.createBuffer({
      size: edges.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint32Array(this.edgeBuffer.getMappedRange()).set(edges);
    this.edgeBuffer.unmap();

    this.edgeBiasBuffer = this.device.createBuffer({
      size: edgeBias.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Float32Array(this.edgeBiasBuffer.getMappedRange()).set(edgeBias);
    this.edgeBiasBuffer.unmap();

    const params = new Float32Array([
      this.nodeCount,     // 0
      this.edgeCount,     // 1
      this.alpha,         // 2
      0.6,                // 3 velocityDecay (d3 default)
      0.5,                // 4 linkStrength
      10,                 // 5 linkDistance
      -1,                 // 6 chargeStrength (REDUCED FOR TESTING)
      20,                 // 7 chargeDistanceMax
      0.81,               // 8 theta2
      1.0,                // 9 distanceMin2
    ]);

    this.paramsBuffer = this.device.createBuffer({
      size: params.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Float32Array(this.paramsBuffer.getMappedRange()).set(params);
    this.paramsBuffer.unmap();

    this.params = params;
    this.createBindGroup();
  }

  rebuildOctree() {
    const tree = octree(this.nodes, d => d.x, d => d.y, d => d.z);
    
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
        let val = -10;
        let n = node;
        while (n.next) {
          val -= 10;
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
    
    for (let i = flatTree.length - 1; i >= 0; i--) {
      const node = flatTree[i];
      if (!node.isLeaf) {
        let totalValue = 0;
        let totalWeight = 0;
        let wx = 0, wy = 0, wz = 0;
        let numChildren = 0;
        
        for (const childIdx of node.childIndices) {
          if (childIdx >= 0) {
            numChildren++;
            const child = flatTree[childIdx];
            totalValue += child.value;
            const weight = Math.abs(child.value);
            wx += child.x * weight;
            wy += child.y * weight;
            wz += child.z * weight;
            totalWeight += weight;
          }
        }
        
        node.value = totalValue * Math.sqrt(4 / numChildren);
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
    
    if (this.octreeBuffer) this.octreeBuffer.destroy();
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
        { binding: 2, resource: { buffer: this.edgeBuffer } },
        { binding: 3, resource: { buffer: this.edgeBiasBuffer } },
        { binding: 4, resource: { buffer: this.octreeBuffer } },
        { binding: 5, resource: { buffer: this.paramsBuffer } },
        { binding: 6, resource: { buffer: this.fixedPositionBuffer } },
      ],
    });
  }

  async tick(iterations = 1) {
    this.tickCount++;
    
    this.alpha += (0 - this.alpha) * this.alphaDecay;
    this.params[2] = this.alpha;
    this.device.queue.writeBuffer(this.paramsBuffer, 8, this.params, 2, 1);
    
    const commandEncoder = this.device.createCommandEncoder();

    for (let i = 0; i < iterations; i++) {
      const chargePass = commandEncoder.beginComputePass();
      chargePass.setPipeline(this.applyChargePipeline);
      chargePass.setBindGroup(0, this.bindGroup);
      chargePass.dispatchWorkgroups(Math.ceil(this.nodeCount / 64));
      chargePass.end();

      const linksPass = commandEncoder.beginComputePass();
      linksPass.setPipeline(this.applyLinksPipeline);
      linksPass.setBindGroup(0, this.bindGroup);
      linksPass.dispatchWorkgroups(Math.ceil(this.nodeCount / 64));
      linksPass.end();

      const integratePass = commandEncoder.beginComputePass();
      integratePass.setPipeline(this.integratePipeline);
      integratePass.setBindGroup(0, this.bindGroup);
      integratePass.dispatchWorkgroups(Math.ceil(this.nodeCount / 64));
      integratePass.end();
    }

    this.device.queue.submit([commandEncoder.finish()]);
    await this.device.queue.onSubmittedWorkDone();
    
    // TODO: Octree rebuild disabled for testing
    // Rebuild octree for next frame
    // const currentPositions = await this.readPositions();
    // for (let i = 0; i < this.nodeCount; i++) {
    //   this.nodes[i].x = currentPositions[i].x;
    //   this.nodes[i].y = currentPositions[i].y;
    //   this.nodes[i].z = currentPositions[i].z;
    // }
    // this.rebuildOctree();
    // this.createBindGroup();
  }

  async readPositions() {
    const readBuffer = this.device.createBuffer({
      size: this.nodeCount * 16,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });

    const commandEncoder = this.device.createCommandEncoder();
    commandEncoder.copyBufferToBuffer(this.positionBuffer, 0, readBuffer, 0, this.nodeCount * 16);
    this.device.queue.submit([commandEncoder.finish()]);

    await readBuffer.mapAsync(GPUMapMode.READ);
    const data = new Float32Array(readBuffer.getMappedRange());
    
    const positions = [];
    for (let i = 0; i < this.nodeCount; i++) {
      positions.push({
        x: data[i * 4],
        y: data[i * 4 + 1],
        z: data[i * 4 + 2],
      });
    }

    readBuffer.unmap();
    readBuffer.destroy();
    return positions;
  }
}
