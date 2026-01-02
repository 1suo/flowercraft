import { octree } from 'd3-octree';

export class PhysicsGPUOctree {
  constructor(device) {
    this.device = device;
    this.nodeCount = 0;
    this.edgeCount = 0;
    this.alpha = 1.0;
    this.alphaDecay = 0.015;
    this.tickCount = 0;
    this.generation = 0;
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
      @group(0) @binding(7) var<storage, read> neighborOffsets: array<vec2u>; // [start, count]
      @group(0) @binding(8) var<storage, read> neighbors: array<u32>;
      @group(0) @binding(9) var<storage, read> velocitiesRead: array<vec4f>;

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
          else if (node.dataIndex != i32(i)) {
            if (l < params.chargeDistanceMax * params.chargeDistanceMax) {
              if (dx == 0.0) { dx = 0.000001; l += dx * dx; }
              if (dy == 0.0) { dy = 0.000001; l += dy * dy; }
              if (dz == 0.0) { dz = 0.000001; l += dz * dz; }
              
              if (l < params.distanceMin2) {
                l = sqrt(params.distanceMin2 * l);
              }
              
              let forceMag = params.chargeStrength * params.alpha / l;
              force += vec3f(dx * forceMag, dy * forceMag, dz * forceMag);
            }
          }
        }
        
        velocities[i] += vec4f(force, 0.0);
      }

      @compute @workgroup_size(64)
      fn applyNodeLinks(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }

        let myOffsets = neighborOffsets[i];
        let start = myOffsets.x;
        let count = myOffsets.y;
        
        let myPos = positions[i].xyz;
        // Read from snapshot buffer to avoid race condition
        let myVel = velocitiesRead[i].xyz;
        
        var forceAcc = vec3f(0.0);

        for (var k = 0u; k < count; k++) {
          let nIdx = neighbors[start + k];
          let otherPos = positions[nIdx].xyz;
          // Read from snapshot buffer
          let otherVel = velocitiesRead[nIdx].xyz;
          
          // Mimic d3-force: target = neighbor, source = me
          // delta = target + targetVel - source - sourceVel
          var delta = otherPos + otherVel - myPos - myVel;
          
          if (length(delta) < 0.0001) {
            delta.x += 0.00001;
          }
          
          let dist = length(delta);
          // General spring force
          let l = (dist - params.linkDistance) / dist * params.alpha * params.linkStrength;
          let force = delta * l;
          
          // Bias calculation:
          // In d3: source.vx += force * (1 - bias)
          // where bias = sourceDegree / (sourceDegree + targetDegree)
          // So weight for me = 1 - (myDegree / (myDegree + otherDegree))
          //                  = (myDegree + otherDegree - myDegree) / (...)
          //                  = otherDegree / (myDegree + otherDegree)
          
          let otherOffsets = neighborOffsets[nIdx];
          let otherCount = otherOffsets.y;
          
          let weight = f32(otherCount) / f32(count + otherCount);
          
          forceAcc += force * weight;
        }

        velocities[i] += vec4f(forceAcc, 0.0);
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
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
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
      compute: { module: shaderModule, entryPoint: 'applyNodeLinks' },
    });

    this.integratePipeline = this.device.createComputePipeline({
      layout: pipelineLayout,
      compute: { module: shaderModule, entryPoint: 'integrate' },
    });

    this.bindGroupLayout = bindGroupLayout;
  }

  init(nodes, links) {
    this.generation++;
    this.nodeCount = nodes.length;
    this.edgeCount = links.length;
    this.nodes = nodes.map((n, i) => ({...n, index: i}));

    const count = new Array(this.nodeCount).fill(0);
    // Build adjacency list
    const adjacency = new Array(this.nodeCount).fill(null).map(() => []);
    
    links.forEach(link => {
      count[link.source]++;
      count[link.target]++;
      adjacency[link.source].push(link.target);
      adjacency[link.target].push(link.source);
    });

    this.linkBias = links.map(link => 
      count[link.source] / (count[link.source] + count[link.target])
    );

    // Flatten adjacency for GPU
    const neighborOffsets = new Uint32Array(this.nodeCount * 2);
    const neighborsList = [];
    
    let currentOffset = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      neighborOffsets[i * 2] = currentOffset; // start
      neighborOffsets[i * 2 + 1] = adjacency[i].length; // count
      neighborsList.push(...adjacency[i]);
      currentOffset += adjacency[i].length;
    }
    
    const neighbors = new Uint32Array(neighborsList);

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
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
      mappedAtCreation: true,
    });
    new Float32Array(this.velocityBuffer.getMappedRange()).set(velocities);
    this.velocityBuffer.unmap();

    // Create velocitiesReadBuffer
    this.velocitiesReadBuffer = this.device.createBuffer({
      size: velocities.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });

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

    this.neighborOffsetsBuffer = this.device.createBuffer({
      size: neighborOffsets.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint32Array(this.neighborOffsetsBuffer.getMappedRange()).set(neighborOffsets);
    this.neighborOffsetsBuffer.unmap();

    this.neighborsBuffer = this.device.createBuffer({
      size: neighbors.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint32Array(this.neighborsBuffer.getMappedRange()).set(neighbors);
    this.neighborsBuffer.unmap();

    // Setup Params buffer with mixed types (u32/f32)
    // 12 elements (48 bytes)
    const paramsBuffer = new ArrayBuffer(48);
    const paramsU32 = new Uint32Array(paramsBuffer);
    const paramsF32 = new Float32Array(paramsBuffer);

    paramsU32[0] = this.nodeCount;
    paramsU32[1] = this.edgeCount;
    paramsF32[2] = this.alpha;
    paramsF32[3] = 0.6; // velocityDecay
    paramsF32[4] = 0.5; // linkStrength
    paramsF32[5] = 10;  // linkDistance
    paramsF32[6] = -10; // chargeStrength
    paramsF32[7] = 20;  // chargeDistanceMax
    paramsF32[8] = 0.81; // theta2
    paramsF32[9] = 1.0;  // distanceMin2
    // 10, 11 padding (0)

    this.paramsBuffer = this.device.createBuffer({
      size: paramsBuffer.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint8Array(this.paramsBuffer.getMappedRange()).set(new Uint8Array(paramsBuffer));
    this.paramsBuffer.unmap();

    this.paramsF32 = paramsF32; // Store for alpha updates
    this.createBindGroup();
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
        { binding: 7, resource: { buffer: this.neighborOffsetsBuffer } },
        { binding: 8, resource: { buffer: this.neighborsBuffer } },
        { binding: 9, resource: { buffer: this.velocitiesReadBuffer } },
      ],
    });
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
        
        // Sum values if multiple points in one leaf (linked list via node.next)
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

    // Handle empty tree case (e.g. initial state or NaN positions)
    if (flatTree.length === 0) {
      if (this.octreeBuffer) this.octreeBuffer.destroy();
      this.octreeBuffer = this.device.createBuffer({
        size: 96,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        mappedAtCreation: true,
      });
      
      const buffer = this.octreeBuffer.getMappedRange();
      new Uint8Array(buffer).fill(0);
      const u32 = new Uint32Array(buffer);
      u32[21] = 1; // isLeaf = 1 at correct offset (prevents infinite loop 0->0)
      
      this.octreeBuffer.unmap();
      return;
    }
    
    // Calculate center of mass for internal nodes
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
        
        node.value = totalValue;
        if (totalWeight > 0) {
          node.x = wx / totalWeight;
          node.y = wy / totalWeight;
          node.z = wz / totalWeight;
        }
      }
    }
    
    // Serialize to Mixed-Type Buffer (96 bytes per node with WGSL alignment)
    const buffer = new ArrayBuffer(flatTree.length * 96);
    const f32 = new Float32Array(buffer);
    const i32 = new Int32Array(buffer);
    const u32 = new Uint32Array(buffer);
    
    for (let i = 0; i < flatTree.length; i++) {
      const node = flatTree[i];
      const base = i * 24; // 24 words per node (96 bytes)
      
      f32[base + 0] = node.x;
      f32[base + 1] = node.y;
      f32[base + 2] = node.z;
      f32[base + 3] = node.value;
      f32[base + 4] = node.x0;
      f32[base + 5] = node.y0;
      f32[base + 6] = node.z0;
      f32[base + 7] = 0; // pad0
      f32[base + 8] = node.x1;
      f32[base + 9] = node.y1;
      f32[base + 10] = node.z1;
      f32[base + 11] = 0; // pad1
      
      for (let j = 0; j < 8; j++) {
        i32[base + 12 + j] = node.childIndices[j];
      }
      
      i32[base + 20] = node.dataIndex;
      u32[base + 21] = node.isLeaf;
      u32[base + 22] = 0; // pad2
      u32[base + 23] = 0; // pad3
    }
    
    if (this.octreeBuffer) this.octreeBuffer.destroy();
    this.octreeBuffer = this.device.createBuffer({
      size: Math.max(buffer.byteLength, 96),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      mappedAtCreation: true,
    });
    new Uint8Array(this.octreeBuffer.getMappedRange()).set(new Uint8Array(buffer));
    this.octreeBuffer.unmap();
  }

  async tick(iterations = 1) {
    const currentGen = this.generation;
    this.tickCount++;
    
    // 1. Sync Phase: Get latest positions from GPU to rebuild Octree
    const currentPositions = await this.readPositions();
    if (this.generation !== currentGen) return;

    for (let i = 0; i < this.nodeCount; i++) {
      if (currentPositions[i]) {
        this.nodes[i].x = currentPositions[i].x;
        this.nodes[i].y = currentPositions[i].y;
        this.nodes[i].z = currentPositions[i].z;
      }
    }

    // 2. Rebuild & Upload Octree
    this.rebuildOctree(); 
    this.createBindGroup(); 

    // 3. Update Params (Alpha Decay)
    this.alpha += (0 - this.alpha) * this.alphaDecay;
    this.paramsF32[2] = this.alpha;
    this.device.queue.writeBuffer(this.paramsBuffer, 8, this.paramsF32.subarray(2, 3));
    
    // 4. Compute Phase
    const commandEncoder = this.device.createCommandEncoder();

    for (let i = 0; i < iterations; i++) {
      const chargePass = commandEncoder.beginComputePass();
      chargePass.setPipeline(this.applyChargePipeline);
      chargePass.setBindGroup(0, this.bindGroup);
      chargePass.dispatchWorkgroups(Math.ceil(this.nodeCount / 64));
      chargePass.end();

      commandEncoder.copyBufferToBuffer(
        this.velocityBuffer, 0,
        this.velocitiesReadBuffer, 0,
        this.nodeCount * 16
      );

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
  }

  async readPositions() {
    if (this.nodeCount === 0) return [];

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
