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
      // Simplified structures with proper alignment
      struct Chemical {
        atomCount: u32,
        edgeCount: u32,
        amount: f32,
        chemId: u32,  // Just store chemical registry ID
      };
      
      struct CellData {
        chemicals: array<Chemical, ${MAX_CHEMICALS_PER_CELL}>,
        chemicalCount: u32,
        reactivity: f32,
        temperature: f32,
        cellId: u32,
      };
      
      struct ReactionResult {
        cellId: u32,
        hadReaction: u32,
        chem1Idx: u32,
        chem2Idx: u32,
      };
      
      @group(0) @binding(0) var<storage, read> cells: array<CellData>;
      @group(0) @binding(1) var<storage, read_write> results: array<ReactionResult>;
      @group(0) @binding(2) var<uniform> params: vec4<u32>; // [cellCount, seed, -, -]
      
      // Find two most abundant chemicals
      fn find2Max(cellIdx: u32) -> vec2<u32> {
        let cell = cells[cellIdx];
        var max1: u32 = 0u;
        var max2: u32 = 0u;
        var max1Amount: f32 = 0.0;
        var max2Amount: f32 = 0.0;
        
        for (var i = 0u; i < cell.chemicalCount; i = i + 1u) {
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
        var prob = 1.0;
        if (energy >= 0.0) {
          prob = exp(-energy / kT);
        }
        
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
      
      // Simplified reaction check
      fn tryReaction(cellIdx: u32, idx1: u32, idx2: u32) -> bool {
        let cell = cells[cellIdx];
        let chem1 = cell.chemicals[idx1];
        let chem2 = cell.chemicals[idx2];
        
        // Check if either has edges that could react
        if (chem1.edgeCount > 0u || chem2.edgeCount > 0u) {
          // Simple energy estimate
          let energy = 2.0 - cell.reactivity * 4.0;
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
          results[cellIdx].chem1Idx = maxPair.x;
          results[cellIdx].chem2Idx = maxPair.y;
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
    // Simplified encoding: just store metadata per chemical
    // Chemical: [atomCount, edgeCount, amount, chemId] = 4 u32 = 16 bytes
    // CellData: [32 chemicals * 16 bytes] + [chemicalCount, reactivity, temp, cellId] = 528 bytes
    
    const CHEMICAL_SIZE = 4; // 4 u32s per chemical
    const CELL_HEADER_SIZE = 4; // 4 u32s for cell metadata
    const CELL_SIZE = MAX_CHEMICALS_PER_CELL * CHEMICAL_SIZE + CELL_HEADER_SIZE;
    
    const data = new Uint32Array(CELL_SIZE);
    let offset = 0;

    const chemicals = Array.from(cell.chemicalContext.entries()).slice(0, MAX_CHEMICALS_PER_CELL);
    
    // Encode chemicals
    for (let i = 0; i < MAX_CHEMICALS_PER_CELL; i++) {
      if (i < chemicals.length) {
        const [id, item] = chemicals[i];
        const chem = item.chemical;
        
        data[offset++] = chem.nodes.length;  // atomCount
        data[offset++] = chem.edges.length;  // edgeCount
        
        // amount as f32 (need to use Float32 view)
        const floatView = new Float32Array(data.buffer, offset * 4, 1);
        floatView[0] = item.amount;
        offset++;
        
        // chemId (use hash of chemical ID)
        let hash = 0;
        for (let j = 0; j < id.length; j++) {
          hash = ((hash << 5) - hash) + id.charCodeAt(j);
          hash |= 0;
        }
        data[offset++] = hash >>> 0;
      } else {
        // Empty chemical
        data[offset++] = 0; // atomCount
        data[offset++] = 0; // edgeCount
        offset++; // amount (skip, stays 0)
        data[offset++] = 0; // chemId
      }
    }
    
    // Cell metadata
    data[offset++] = chemicals.length; // chemicalCount
    
    // reactivity as f32
    const floatView1 = new Float32Array(data.buffer, offset * 4, 1);
    floatView1[0] = cell.getDescriptorByte(2) / 255;
    offset++;
    
    // temperature as f32
    const floatView2 = new Float32Array(data.buffer, offset * 4, 1);
    floatView2[0] = cell.environment.temperature || 298;
    offset++;
    
    data[offset++] = cell.id; // cellId
    
    return data;
  }

  async processReactions(cells) {
    if (!this.device || cells.length === 0) return [];

    // Filter to reactive cells only
    const reactiveCells = cells.filter(c => c.getDescriptorByte(2) > 0.1 * 255);
    if (reactiveCells.length === 0) return [];

    // Encode all cells - fixed size per cell
    const CELL_SIZE_U32 = MAX_CHEMICALS_PER_CELL * 4 + 4; // 132 u32s = 528 bytes per cell
    const totalSize = reactiveCells.length * CELL_SIZE_U32 * 4; // in bytes
    
    const encodedData = new Uint32Array(reactiveCells.length * CELL_SIZE_U32);
    for (let i = 0; i < reactiveCells.length; i++) {
      const cellData = this.encodeCell(reactiveCells[i]);
      encodedData.set(cellData, i * CELL_SIZE_U32);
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
