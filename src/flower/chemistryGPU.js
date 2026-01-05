// WebGPU Batch Chemistry Reactions
// Processes reactions for many cells in parallel

const MAX_CHEMICALS_PER_CELL = 32;
const MAX_ATOMS_PER_CHEMICAL = 20;
const MAX_EDGES_PER_CHEMICAL = 40;

export class ChemistryGPU {
  constructor() {
    this.device = null;
    this.pipeline = null;
    this.buffers = {
      cells: null,
      results: null,
      params: null,
    };
  }

  async init(device) {
    this.device = device;
    await this.createPipeline();
  }

  async createPipeline() {
    const shaderCode = `
      struct Chemical {
        atomTypes: array<u32, ${MAX_ATOMS_PER_CHEMICAL}>,  // Node types (8-bit each)
        edgeList: array<u32, ${MAX_EDGES_PER_CHEMICAL}>,   // Edges as [i,j,type] packed
        atomCount: u32,
        edgeCount: u32,
        amount: f32,
        padding: f32,
      };
      
      struct CellChemistry {
        chemicals: array<Chemical, ${MAX_CHEMICALS_PER_CELL}>,
        chemicalCount: u32,
        reactivity: f32,
        temperature: f32,
        cellId: u32,
      };
      
      struct ReactionResult {
        cellId: u32,
        hadReaction: u32,
        product1Start: u32,
        product2Start: u32,
      };
      
      @group(0) @binding(0) var<storage, read> cells: array<CellChemistry>;
      @group(0) @binding(1) var<storage, read_write> results: array<ReactionResult>;
      @group(0) @binding(2) var<uniform> params: vec4<u32>; // [cellCount, seed, -, -]
      
      // Find two most abundant chemicals
      fn find2Max(cellIdx: u32) -> vec2<u32> {
        let cell = cells[cellIdx];
        var max1: u32 = 0u;
        var max2: u32 = 0u;
        var max1Amount: f32 = 0.0;
        var max2Amount: f32 = 0.0;
        
        for (var i = 0u; i < cell.chemicalCount; i++) {
          let amount = cell.chemicals[i].amount;
          if (amount > max1Amount) {
            max2 = max1;
            max2Amount = max1Amount;
            max1 = i;
            max1Amount = amount;
          } else if (amount > max2Amount) {
            max2 = i;
            max2Amount = amount;
          }
        }
        
        return vec2<u32>(max1, max2);
      }
      
      // Simple hash-based transition check (deterministic)
      fn willTransition(energy: f32, temp: f32, hashSeed: u32) -> bool {
        let kT = 0.001987 * temp;
        let prob = select(exp(-energy / kT), 1.0, energy < 0.0);
        
        // Hash to [0,1]
        var hash = hashSeed;
        hash = (hash ^ 61u) ^ (hash >> 16u);
        hash = hash + (hash << 3u);
        hash = hash ^ (hash >> 4u);
        hash = hash * 0x27d4eb2du;
        hash = hash ^ (hash >> 15u);
        let random = f32(hash) / 4294967296.0;
        
        return random < prob;
      }
      
      // Simplified reaction: just check if bonds can break
      fn tryReaction(cellIdx: u32, idx1: u32, idx2: u32) -> bool {
        let cell = cells[cellIdx];
        let chem1 = cell.chemicals[idx1];
        let chem2 = cell.chemicals[idx2];
        
        // Check if either has edges that could break
        if (chem1.edgeCount > 0u || chem2.edgeCount > 0u) {
          // Simple energy estimate (just use reactivity as proxy)
          let energy = 2.0 - cell.reactivity * 4.0; // Lower reactivity = higher barrier
          let hashSeed = cell.cellId * 1000u + idx1 * 100u + idx2;
          return willTransition(energy, cell.temperature, hashSeed);
        }
        
        return false;
      }
      
      @compute @workgroup_size(64)
      fn main(@builtin(global_invocation_id) global_id: vec3<u32>) {
        let cellIdx = global_id.x;
        let cellCount = params.x;
        
        if (cellIdx >= cellCount) {
          return;
        }
        
        let cell = cells[cellIdx];
        
        // Skip if low reactivity or < 2 chemicals
        if (cell.reactivity < 0.1 || cell.chemicalCount < 2u) {
          results[cellIdx].hadReaction = 0u;
          return;
        }
        
        // Find two most abundant chemicals
        let maxPair = find2Max(cellIdx);
        
        // Try reaction
        if (tryReaction(cellIdx, maxPair.x, maxPair.y)) {
          results[cellIdx].cellId = cell.cellId;
          results[cellIdx].hadReaction = 1u;
          results[cellIdx].product1Start = maxPair.x;
          results[cellIdx].product2Start = maxPair.y;
        } else {
          results[cellIdx].hadReaction = 0u;
        }
      }
    `;

    const shaderModule = this.device.createShaderModule({ code: shaderCode });

    this.pipeline = this.device.createComputePipeline({
      layout: 'auto',
      compute: {
        module: shaderModule,
        entryPoint: 'main',
      },
    });
  }

  encodeCell(cell) {
    // Encode cell chemistry to fixed-size GPU format
    const data = new Float32Array(MAX_CHEMICALS_PER_CELL * 100); // Rough size estimate
    let offset = 0;

    const chemicals = Array.from(cell.chemicalContext.values()).slice(0, MAX_CHEMICALS_PER_CELL);
    
    for (let i = 0; i < MAX_CHEMICALS_PER_CELL; i++) {
      if (i < chemicals.length) {
        const item = chemicals[i];
        const chem = item.chemical;
        
        // Atom types (20 slots)
        for (let j = 0; j < MAX_ATOMS_PER_CHEMICAL; j++) {
          data[offset++] = j < chem.nodes.length ? chem.nodes[j].type : 0;
        }
        
        // Edge list (40 slots, packed as [i,j,type])
        for (let j = 0; j < MAX_EDGES_PER_CHEMICAL; j++) {
          if (j < chem.edges.length) {
            const [i, j2, type] = chem.edges[j];
            data[offset++] = (i << 16) | (j2 << 8) | type;
          } else {
            data[offset++] = 0;
          }
        }
        
        data[offset++] = chem.nodes.length;  // atomCount
        data[offset++] = chem.edges.length;  // edgeCount
        data[offset++] = item.amount;         // amount
        data[offset++] = 0;                   // padding
      } else {
        // Empty chemical slot
        offset += MAX_ATOMS_PER_CHEMICAL + MAX_EDGES_PER_CHEMICAL + 4;
      }
    }
    
    // Cell metadata
    data[offset++] = chemicals.length;
    data[offset++] = cell.getDescriptorByte(2) / 255; // reactivity
    data[offset++] = cell.environment.temperature || 298;
    data[offset++] = cell.id;
    
    return data;
  }

  async processReactions(cells) {
    if (!this.device || cells.length === 0) return [];

    // Filter to reactive cells only
    const reactiveCells = cells.filter(c => c.getDescriptorByte(2) > 0.1 * 255);
    if (reactiveCells.length === 0) return [];

    // Encode all cells
    const encodedData = new Float32Array(reactiveCells.length * 10000); // Rough estimate
    for (let i = 0; i < reactiveCells.length; i++) {
      const cellData = this.encodeCell(reactiveCells[i]);
      encodedData.set(cellData, i * cellData.length);
    }

    // Create buffers
    const cellBuffer = this.device.createBuffer({
      size: encodedData.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(cellBuffer, 0, encodedData);

    const resultBuffer = this.device.createBuffer({
      size: reactiveCells.length * 16, // 4 u32s per result
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });

    const paramsBuffer = this.device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(paramsBuffer, 0, new Uint32Array([
      reactiveCells.length,
      Date.now() & 0xFFFFFFFF, // seed
      0, 0
    ]));

    // Create bind group
    const bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: cellBuffer } },
        { binding: 1, resource: { buffer: resultBuffer } },
        { binding: 2, resource: { buffer: paramsBuffer } },
      ],
    });

    // Dispatch
    const commandEncoder = this.device.createCommandEncoder();
    const passEncoder = commandEncoder.beginComputePass();
    passEncoder.setPipeline(this.pipeline);
    passEncoder.setBindGroup(0, bindGroup);
    passEncoder.dispatchWorkgroups(Math.ceil(reactiveCells.length / 64));
    passEncoder.end();

    // Readback
    const stagingBuffer = this.device.createBuffer({
      size: resultBuffer.size,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    commandEncoder.copyBufferToBuffer(resultBuffer, 0, stagingBuffer, 0, resultBuffer.size);
    
    this.device.queue.submit([commandEncoder.finish()]);

    await stagingBuffer.mapAsync(GPUMapMode.READ);
    const results = new Uint32Array(stagingBuffer.getMappedRange());
    
    // Parse results
    const reactions = [];
    for (let i = 0; i < reactiveCells.length; i++) {
      const cellId = results[i * 4];
      const hadReaction = results[i * 4 + 1];
      if (hadReaction) {
        reactions.push({
          cellId,
          cell: reactiveCells[i],
          chem1Idx: results[i * 4 + 2],
          chem2Idx: results[i * 4 + 3],
        });
      }
    }
    
    stagingBuffer.unmap();
    
    // Cleanup
    cellBuffer.destroy();
    resultBuffer.destroy();
    paramsBuffer.destroy();
    stagingBuffer.destroy();
    
    return reactions;
  }

  destroy() {
    if (this.buffers.cells) this.buffers.cells.destroy();
    if (this.buffers.results) this.buffers.results.destroy();
    if (this.buffers.params) this.buffers.params.destroy();
  }
}
