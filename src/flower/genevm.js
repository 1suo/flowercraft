import { config } from '../config.js';

const VM_CONTEXT_SIZE = 16;

function registerUnit(value) {
  return Math.abs(Math.floor(value)) % VM_CONTEXT_SIZE / (VM_CONTEXT_SIZE - 1);
}

function encodeCountBound(value) {
  const count = Math.max(0, Math.floor(value));
  return count >= 35 ? "z" : Math.min(35, count).toString(36);
}

function encodeTopologyWindow(center, radius) {
  const low = Math.max(0, Math.min(35, Math.floor(center - radius)));
  const high = Math.max(low, Math.floor(center + radius));
  return `${low}${encodeCountBound(high)}`;
}

function encodeBand(value, max = 7) {
  return Math.max(0, Math.min(max, Math.floor(Math.abs(value)))).toString(36);
}

function cellByte(cell, index) {
  return cell?.getDescriptorByte ? cell.getDescriptorByte(index) : 0;
}

function topologyCount(cell, index, unit) {
  if (!cell?.getTopologyByte) return null;
  return Math.max(0, Math.round(cell.getTopologyByte(index) / unit));
}

export class GeneVM {
  constructor(cell) {
    this.reg = {
      R: 0.0,
      X: 0,
      F: false,
      P: 0,
      L: 0,
    };
    this.maxL = config.vm.maxLoops;

    this.cell = cell;
    this.sequence = "";
    this.lastRun = null;
    this.currentContract = null;

    this.getRegisterMatch = () =>
      `R4M00000000`;

    this.getMatch = () => {
      const neighborCount = topologyCount(this.cell, 0, 24);
      const incidentFaceCount = topologyCount(this.cell, 2, 32);
      if (neighborCount === null || incidentFaceCount === null) {
        return this.getRegisterMatch();
      }

      const neighborRadius = Math.abs(Math.floor(this.reg.X + this.reg.L)) % 2;
      const faceRadius = this.reg.F ? 0 : Math.floor(Math.max(0, Math.min(1, this.reg.R)) * 2);
      const localPairs = topologyCount(this.cell, 4, 24);
      const closedCount = topologyCount(this.cell, 2, 32);
      const boundary = Math.round((this.cell.getTopologyByte?.(7) || 0) / 64);
      return [
        'R4M',
        encodeBand(neighborRadius + faceRadius, 35),
        encodeBand((this.reg.X + this.reg.L) % 4, 35),
        encodeBand(neighborCount, 35),
        encodeBand(incidentFaceCount, 35),
        encodeBand(localPairs, 35),
        encodeBand(closedCount, 35),
        encodeBand(boundary, 35),
        encodeBand(this.reg.F ? 1 : 0, 35),
      ].join("");
    };

    this.getRewriteDescriptor = () => {
      const topologyMix = this.cell?.getTopologyByte
        ? Math.round(this.cell.getTopologyByte(0) / 24)
          + Math.round(this.cell.getTopologyByte(2) / 32)
          + Math.round(this.cell.getTopologyByte(4) / 24)
        : 0;
      const cellMix = Math.abs(Math.floor(this.cell?.id || 0));
      const registerDrive = Math.floor(this.reg.R * 35);
      const mass = Math.round(cellByte(this.cell, 7) / 32);
      const energy = Math.round(cellByte(this.cell, 3) / 32);
      const stability = Math.round(cellByte(this.cell, 6) / 32);
      const reactivity = Math.round(cellByte(this.cell, 2) / 32);
      const transfer = Math.round(cellByte(this.cell, 4) / 32);
      const permeability = Math.round(cellByte(this.cell, 5) / 32);
      return [
        this.reg.X + this.reg.L * 3 + cellMix + transfer,
        this.reg.X + this.reg.L * 5 + registerDrive + topologyMix + cellMix + permeability,
        this.reg.X * 5 + topologyMix + (this.reg.F ? 13 : 0) + stability,
        this.reg.L + registerDrive + cellMix + mass + energy,
        this.reg.X + registerDrive + topologyMix + reactivity,
        this.reg.L * 7 + this.reg.X + cellMix + stability,
        registerDrive + topologyMix + (this.reg.F ? 17 : 0) + transfer + permeability,
        this.reg.X * 11 + this.reg.L * 5 + registerDrive + topologyMix + cellMix + mass + energy,
      ].map((value) => encodeBand(value, 35));
    };

    this.getAction = () => {
      const bytes = this.getRewriteDescriptor();
      return `R4R${bytes.join("")}`;
    };

    this.getRewriteContext = () => ({
      descriptorBytes: Array.from({ length: 8 }, (_, index) => cellByte(this.cell, index)),
      topologyBytes: Array.from({ length: 8 }, (_, index) => this.cell?.getTopologyByte ? this.cell.getTopologyByte(index) : 0),
    });

    this.getCellAction = () => {
      return [
        this.reg.F ? "1" : "0",
        Math.floor(this.reg.R * 10) % 6, // 0-5
        Math.floor(this.reg.R * 100) % 3, // 0-5
      ].join("");
    };
  }

  resetRegisters() {
    this.reg = {
      R: 0.0,
      X: 0,
      F: false,
      P: 0,
      L: 0,
    };
  }

  // Run the gene program on the given cell.
  run(gene, contract = null) {
    // Simple loop: interpret 2-letter opcodes until the end of the sequence.
    this.resetRegisters();
    this.sequence = gene.sequence;
    this.currentContract = contract;
    this.lastRun = {
      opcodes: 0,
      contextReads: 0,
      externalActions: 0,
      chemistryRequests: 0,
    };

    while (this.reg.P < this.sequence.length) {
      let opcode = this.sequence.substr(this.reg.P, 2);
      this.reg.P += 2;
      if (opcode.length === 2) {
        this.executeOpcode(opcode);
      } else {
        console.warn("Invalid opcode:", opcode);
      }
    }
    const result = {
      ...this.lastRun,
      flag: this.reg.F,
      registerR: this.reg.R,
      registerX: this.reg.X,
      loops: this.reg.L,
    };
    this.resetRegisters();
    this.lastRun = null;
    this.currentContract = null;
    return result;
  }

  executeOpcode(opcode) {
    if (this.lastRun) this.lastRun.opcodes++;
    // console.log("opcode", opcode, { ...this.reg });
    switch (opcode) {
      case "AA": // Move X to R (scaled to 0-1)
        this.reg.R = registerUnit(this.reg.X);
        break;
      case "AT": // Move R to X (cast double to int)
        this.reg.X = Math.floor(Math.max(0, Math.min(1, this.reg.R)) * (VM_CONTEXT_SIZE - 1));
        break;
      case "AG": // Add scaled X to R (clamped)
        this.reg.R = Math.min(
          1.0,
          this.reg.R + registerUnit(this.reg.X)
        );
        break;
      case "AC": // Subtract scaled X from R (clamped)
        this.reg.R = Math.max(
          0.0,
          this.reg.R - registerUnit(this.reg.X)
        );
        break;
      case "TT": // Compare R to X, set flag
        this.reg.F = this.reg.R < registerUnit(this.reg.X);
        break;
      case "TG": // Increment X
        this.reg.X += 1;
        break;
      case "TC": // Increment R (bounded)
        this.reg.R = Math.min(1.0, this.reg.R + 0.1);
        break;
      case "TA": // Decrement R
        this.reg.R = Math.max(0.0, this.reg.R - 0.1);
        break;

      // ─── CONTROL FLOW ───────────────────────────────
      case "CC": // Jump forward by X opcodes
        if (this.reg.L < this.maxL) {
          this.reg.P = (this.reg.P + Math.floor(this.reg.X) * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        break;
      case "CA": // Conditional jump forward if F
        if (this.reg.F && this.reg.L < this.maxL) {
          this.reg.P = (this.reg.P + Math.floor(this.reg.X) * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        this.reg.F = false; // Reset flag after use
        break;
      case "CT": // Jump backward by X opcodes
        if (this.reg.L < this.maxL) {
          const offset = Math.floor(this.reg.X) * 2;
          this.reg.P = (this.reg.P - offset + this.sequence.length * 100) % this.sequence.length;
          this.reg.L += 1;
        }
        break;
      case "CG": // Set P to X (direct jump)
        if (this.reg.L < this.maxL) {
          this.reg.P = (Math.floor(this.reg.X) * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        break;

      case "GT": // Zero R and X
        this.reg.R = 0.0;
        this.reg.X = 0;
        break;

      // ─── EXTERNAL INTERACTIONS ──────────────────────
      case "GC": { // SENSING: receptor affinity, or direct topology when F is set
        if (this.lastRun) this.lastRun.contextReads++;
        if (this.reg.F) {
          const index = Math.floor(Math.abs(this.reg.X)) % 8;
          this.reg.R = (this.cell.getTopologyByte?.(index) || 0) / 255;
          this.reg.F = false;
        } else {
          this.reg.R = this.cell.evaluateChemicalReceptor?.(this.currentContract, this.reg.X) || 0;
        }
        break;
      }
      case "GG": // Modify hypergraph
        if (this.lastRun) this.lastRun.externalActions++;
        this.cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: this.cell.id,
            match: this.getMatch(),
            action: this.getAction(),
            context: this.getRewriteContext(),
          },
        });
        break;
      case "GA": { // METABOLISM: request bounded catalysis from local chemistry
        if (this.lastRun) this.lastRun.externalActions++;
        if (this.lastRun?.chemistryRequests >= 1) break;
        if (this.lastRun) this.lastRun.chemistryRequests++;
        this.cell.requestReaction?.({
          contract: this.currentContract,
          lobeIndex: Math.floor(Math.abs(this.reg.X)) % 4,
          catalyticDrive: Math.max(0, Math.min(1, this.reg.R)),
          bondDeltaBias: this.reg.F ? 1 : -1,
          specificity: Math.max(0, Math.min(1, (this.currentContract?.specificity || 0.5) + this.reg.L / Math.max(1, this.maxL) * 0.2)),
          bondOrderPreference: 1 + Math.min(2, Math.floor(Math.max(0, Math.min(1, this.reg.R)) * 3)),
        });
        break;
      }

      default:
        console.warn("Unknown opcode:", opcode);
        break;
    }
  }
}
