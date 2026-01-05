// WebGPU Batch Chemistry Reactions
// Processes ACTUAL reactions for many cells in parallel

const MAX_CHEMICALS_PER_CELL = 32;
const MAX_ATOMS_PER_CHEMICAL = 20;
const MAX_BONDS_PER_CHEMICAL = 40;

export class ChemistryGPU {
  constructor() {
    this.device = null;
    this.pipeline = null;
    this.buffers = {
      cells: null,
      results: null,
      params: null,
    };
    this.maxCells = 0;
  }

  async init(device) {
    this.device = device;
    await this.createPipeline();
  }

  async createPipeline() {
    const shaderCode = `
      // Chemical structure with full graph data
      struct Chemical {
        atomTypes: array<u32, ${MAX_ATOMS_PER_CHEMICAL}>,  // 8-bit atom types packed into u32s
        bonds: array<u32, ${MAX_BONDS_PER_CHEMICAL}>,      // [i,j,type] packed: (i<<16)|(j<<8)|type
        atomCount: u32,
        bondCount: u32,
        amount: f32,
        padding: u32,
      };
      
      struct CellData {
        chemicals: array<Chemical, ${MAX_CHEMICALS_PER_CELL}>,
        chemicalCount: u32,
        reactivity: f32,
        temperature: f32,
        cellId: u32,
      };
      
      // Result includes NEW chemical structures
      struct ReactionResult {
        cellId: u32,
        hadReaction: u32,
        productCount: u32,
        padding: u32,
        // Two product chemicals (simplified - just merge/split)
        product1: Chemical,
        product2: Chemical,
      };
      
      @group(0) @binding(0) var<storage, read> cells: array<CellData>;
      @group(0) @binding(1) var<storage, read_write> results: array<ReactionResult>;
      @group(0) @binding(2) var<uniform> params: vec4<u32>; // [cellCount, seed, -, -]
      
      // Get atom valence from type (bits 0-1)
      fn getValence(atomType: u32) -> u32 {
        return ((atomType & 0x03u) + 1u);
      }
      
      // Get atom EN from type (bits 2-5)
      fn getEN(atomType: u32) -> f32 {
        let enBits = (atomType >> 2u) & 0x0Fu;
        return f32(enBits) * 0.25;
      }
      
      // Calculate degrees for all atoms
      fn calculateDegrees(chem: Chemical) -> array<u32, ${MAX_ATOMS_PER_CHEMICAL}> {
        var degrees: array<u32, ${MAX_ATOMS_PER_CHEMICAL}>;
        for (var i = 0u; i < chem.atomCount; i = i + 1u) {
          degrees[i] = 0u;
        }
        
        for (var k = 0u; k < chem.bondCount; k = k + 1u) {
          let bond = chem.bonds[k];
          let i = (bond >> 16u) & 0xFFu;
          let j = (bond >> 8u) & 0xFFu;
          degrees[i] = degrees[i] + 1u;
          degrees[j] = degrees[j] + 1u;
        }
        
        return degrees;
      }
      
      // Check if bond exists
      fn hasBond(chem: Chemical, a: u32, b: u32) -> bool {
        for (var k = 0u; k < chem.bondCount; k = k + 1u) {
          let bond = chem.bonds[k];
          let i = (bond >> 16u) & 0xFFu;
          let j = (bond >> 8u) & 0xFFu;
          if ((i == a && j == b) || (i == b && j == a)) {
            return true;
          }
        }
        return false;
      }
      
      // Calculate bond energy
      fn bondEnergy(i: u32, j: u32, atomTypes: array<u32, ${MAX_ATOMS_PER_CHEMICAL}>, degrees: array<u32, ${MAX_ATOMS_PER_CHEMICAL}>) -> f32 {
        let en1 = getEN(atomTypes[i]);
        let en2 = getEN(atomTypes[j]);
        let enDiff = abs(en1 - en2);
        
        let val1 = f32(getValence(atomTypes[i]));
        let val2 = f32(getValence(atomTypes[j]));
        let deg1 = f32(degrees[i]);
        let deg2 = f32(degrees[j]);
        
        let strain1 = (deg1 / val1) - 1.0;
        let strain2 = (deg2 / val2) - 1.0;
        let strain = (strain1 + strain2) * 0.5;
        
        // Base energy: 1.0 - enDiff*0.3 + strain*2.0
        return 1.0 - enDiff * 0.3 + strain * 2.0;
      }
      
      // Hash-based probability
      fn willTransition(energy: f32, temp: f32, seed: u32) -> bool {
        let kT = 0.001987 * temp;
        var prob = 1.0;
        if (energy >= 0.0) {
          prob = exp(-energy / kT);
        }
        
        var hash = seed;
        hash = (hash ^ 61u) ^ (hash >> 16u);
        hash = hash + (hash << 3u);
        hash = hash ^ (hash >> 4u);
        hash = hash * 0x27d4eb2du;
        hash = hash ^ (hash >> 15u);
        let random = f32(hash) / 4294967296.0;
        
        return random < prob;
      }
      
      // Find 2 max abundant
      fn find2Max(cellIdx: u32) -> vec2<u32> {
        let cell = cells[cellIdx];
        var max1 = 0u;
        var max2 = 0u;
        var amt1 = 0.0;
        var amt2 = 0.0;
        
        for (var i = 0u; i < cell.chemicalCount; i = i + 1u) {
          let amt = cell.chemicals[i].amount;
          if (amt > amt1) {
            max2 = max1;
            amt2 = amt1;
            max1 = i;
            amt1 = amt;
          } else if (amt > amt2) {
            max2 = i;
            amt2 = amt;
          }
        }
        
        return vec2<u32>(max1, max2);
      }
      
      // Try to break a bond in chem1 or chem2
      fn tryBreakBond(cell: CellData, chem1: Chemical, chem2: Chemical, seed: u32) -> bool {
        let degrees1 = calculateDegrees(chem1);
        
        // Try breaking first bond of chem1
        if (chem1.bondCount > 0u) {
          let bond = chem1.bonds[0];
          let i = (bond >> 16u) & 0xFFu;
          let j = (bond >> 8u) & 0xFFu;
          let energy = bondEnergy(i, j, chem1.atomTypes, degrees1);
          if (willTransition(energy, cell.temperature, seed)) {
            return true;
          }
        }
        
        return false;
      }
      
      // Merge two chemicals (simplified - just combine atoms)
      fn mergeChemicals(chem1: Chemical, chem2: Chemical) -> Chemical {
        var result: Chemical;
        
        // Copy atoms from chem1
        for (var i = 0u; i < chem1.atomCount && i < ${MAX_ATOMS_PER_CHEMICAL}u; i = i + 1u) {
          result.atomTypes[i] = chem1.atomTypes[i];
        }
        
        // Copy atoms from chem2
        var offset = chem1.atomCount;
        for (var i = 0u; i < chem2.atomCount && (offset + i) < ${MAX_ATOMS_PER_CHEMICAL}u; i = i + 1u) {
          result.atomTypes[offset + i] = chem2.atomTypes[i];
        }
        
        result.atomCount = min(chem1.atomCount + chem2.atomCount, ${MAX_ATOMS_PER_CHEMICAL}u);
        
        // Copy bonds from chem1
        for (var i = 0u; i < chem1.bondCount && i < ${MAX_BONDS_PER_CHEMICAL}u; i = i + 1u) {
          result.bonds[i] = chem1.bonds[i];
        }
        
        // Copy bonds from chem2 (offset indices)
        var bondOffset = chem1.bondCount;
        for (var i = 0u; i < chem2.bondCount && (bondOffset + i) < ${MAX_BONDS_PER_CHEMICAL}u; i = i + 1u) {
          let bond = chem2.bonds[i];
          let bi = (bond >> 16u) & 0xFFu;
          let bj = (bond >> 8u) & 0xFFu;
          let btype = bond & 0xFFu;
          // Offset indices by chem1.atomCount
          let newBond = ((bi + offset) << 16u) | ((bj + offset) << 8u) | btype;
          result.bonds[bondOffset + i] = newBond;
        }
        
        result.bondCount = min(chem1.bondCount + chem2.bondCount, ${MAX_BONDS_PER_CHEMICAL}u);
        result.amount = chem1.amount + chem2.amount;
        
        return result;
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
        
        // Find two most abundant
        let maxPair = find2Max(cellIdx);
        let chem1 = cell.chemicals[maxPair.x];
        let chem2 = cell.chemicals[maxPair.y];
        
        let seed = cell.cellId * 1000u + maxPair.x * 100u + maxPair.y;
        
        // Try breaking bonds or merging
        if (tryBreakBond(cell, chem1, chem2, seed)) {
          // Bond broken - would need to split chemical (complex, skip for now)
          results[cellIdx].hadReaction = 0u;
        } else {
          // Try merging (forming cross-molecule bond)
          let merged = mergeChemicals(chem1, chem2);
          results[cellIdx].hadReaction = 1u;
          results[cellIdx].cellId = cell.cellId;
          results[cellIdx].productCount = 1u;
          results[cellIdx].product1 = merged;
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
    // Encode full chemical structures with atoms and bonds
    // Chemical: atomTypes[20] + bonds[40] + metadata = 64 u32s = 256 bytes
    // CellData: 32 chemicals * 256 bytes + metadata = 8192 + 16 = 8208 bytes per cell
    
    const CHEMICAL_SIZE = 64; // u32s per chemical
    const CELL_HEADER_SIZE = 4;
    const CELL_SIZE = MAX_CHEMICALS_PER_CELL * CHEMICAL_SIZE + CELL_HEADER_SIZE;
    
    const data = new Uint32Array(CELL_SIZE);
    let offset = 0;

    const chemicals = Array.from(cell.chemicalContext.entries()).slice(0, MAX_CHEMICALS_PER_CELL);
    
    // Encode chemicals with full graph data
    for (let i = 0; i < MAX_CHEMICALS_PER_CELL; i++) {
      if (i < chemicals.length) {
        const [id, item] = chemicals[i];
        const chem = item.chemical;
        
        // Atom types (20 u32s) - pack 4 bytes per u32
        for (let j = 0; j < MAX_ATOMS_PER_CHEMICAL; j++) {
          data[offset++] = j < chem.nodes.length ? chem.nodes[j].type : 0;
        }
        
        // Bonds (40 u32s) - pack as (i<<16)|(j<<8)|type
        for (let j = 0; j < MAX_BONDS_PER_CHEMICAL; j++) {
          if (j < chem.edges.length) {
            const [ei, ej, etype] = chem.edges[j];
            data[offset++] = (ei << 16) | (ej << 8) | (etype || 0);
          } else {
            data[offset++] = 0;
          }
        }
        
        // Metadata
        data[offset++] = chem.nodes.length;  // atomCount
        data[offset++] = chem.edges.length;  // bondCount
        
        // amount as f32
        const floatView = new Float32Array(data.buffer, offset * 4, 1);
        floatView[0] = item.amount;
        offset++;
        
        data[offset++] = 0; // padding
      } else {
        // Empty chemical - skip all slots
        offset += CHEMICAL_SIZE;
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

    // Encode all cells - now with full chemical data
    const CHEMICAL_SIZE = 64; // u32s per chemical (20 atoms + 40 bonds + 4 metadata)
    const CELL_SIZE_U32 = MAX_CHEMICALS_PER_CELL * CHEMICAL_SIZE + 4; // 2052 u32s = 8208 bytes per cell
    
    const encodedData = new Uint32Array(reactiveCells.length * CELL_SIZE_U32);
    for (let i = 0; i < reactiveCells.length; i++) {
      const cellData = this.encodeCell(reactiveCells[i]);
      encodedData.set(cellData, i * CELL_SIZE_U32);
    }

    // Resize buffers if needed
    if (!this.buffers.cells || this.maxCells < reactiveCells.length) {
      this.destroyBuffers();
      
      this.buffers.cells = this.device.createBuffer({
        size: encodedData.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      
      // Result includes full product chemicals
      const RESULT_SIZE = (4 + 64 + 64) * 4; // metadata + 2 products = 512 bytes per result
      this.buffers.results = this.device.createBuffer({
        size: reactiveCells.length * RESULT_SIZE,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
      });
      
      this.buffers.params = this.device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      
      this.maxCells = reactiveCells.length;
    }
    
    this.device.queue.writeBuffer(this.buffers.cells, 0, encodedData);
    this.device.queue.writeBuffer(this.buffers.params, 0, new Uint32Array([
      reactiveCells.length,
      Date.now() & 0xFFFFFFFF,
      0, 0
    ]));

    // Create bind group (cache this in production)
    const bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.buffers.cells } },
        { binding: 1, resource: { buffer: this.buffers.results } },
        { binding: 2, resource: { buffer: this.buffers.params } },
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
      size: this.buffers.results.size,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    commandEncoder.copyBufferToBuffer(this.buffers.results, 0, stagingBuffer, 0, this.buffers.results.size);
    
    this.device.queue.submit([commandEncoder.finish()]);

    await stagingBuffer.mapAsync(GPUMapMode.READ);
    const results = new Uint32Array(stagingBuffer.getMappedRange());
    
    // Parse results and create new Chemical instances
    const reactions = [];
    const RESULT_U32S = 132; // 4 metadata + 64 + 64 for products
    
    for (let i = 0; i < reactiveCells.length; i++) {
      const offset = i * RESULT_U32S;
      const cellId = results[offset];
      const hadReaction = results[offset + 1];
      const productCount = results[offset + 2];
      
      if (hadReaction && productCount > 0) {
        // Decode product1 from GPU result
        const product1Offset = offset + 4;
        const { Chemical } = await import('./chemical.js');
        
        // Parse atoms
        const nodes = [];
        for (let j = 0; j < 20; j++) {
          const atomType = results[product1Offset + j];
          if (atomType > 0) {
            nodes.push({ type: atomType });
          }
        }
        
        // Parse bonds
        const edges = [];
        for (let j = 0; j < 40; j++) {
          const bond = results[product1Offset + 20 + j];
          if (bond > 0) {
            const i = (bond >> 16) & 0xFF;
            const j2 = (bond >> 8) & 0xFF;
            const type = bond & 0xFF;
            edges.push([i, j2, type]);
          }
        }
        
        const atomCount = results[product1Offset + 60];
        const bondCount = results[product1Offset + 61];
        
        if (atomCount > 0) {
          reactions.push({
            cellId,
            cell: reactiveCells[i],
            product: { nodes: nodes.slice(0, atomCount), edges: edges.slice(0, bondCount) }
          });
        }
      }
    }
    
    stagingBuffer.unmap();
    stagingBuffer.destroy();
    
    return reactions;
  }
  
  destroyBuffers() {
    if (this.buffers.cells) this.buffers.cells.destroy();
    if (this.buffers.results) this.buffers.results.destroy();
    if (this.buffers.params) this.buffers.params.destroy();
    this.buffers = { cells: null, results: null, params: null };
  }

  destroy() {
    this.destroyBuffers();
  }
}
