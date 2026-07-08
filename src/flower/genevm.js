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

    this.getRegisterMatch = () =>
      `R2M0z0z00`;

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
      return [
        'R2M',
        encodeTopologyWindow(neighborCount, neighborRadius),
        encodeTopologyWindow(incidentFaceCount, faceRadius),
        encodeBand(localPairs),
        encodeBand(closedCount),
      ].join("");
    };

    this.getAction = () => {
      const op = Math.abs(Math.floor(this.reg.X + this.reg.L * 3 + (this.reg.F ? 5 : 0))) % 8;
      const selector = Math.abs(Math.floor(this.reg.X * 3 + this.reg.R * 17 + this.reg.L)) % 16;
      const pairSelector = Math.abs(Math.floor(this.reg.X + this.reg.R * 23)) % 3;
      if (op === 1 || op === 5) return `R2H${selector.toString(36)}E${pairSelector}N0Q0`;
      if (op === 2) return `R2H${selector.toString(36)}N0C${pairSelector}`;
      if (op === 3) return `R2H${selector.toString(36)}E${pairSelector}M0`;
      return `R2H${selector.toString(36)}N0D0T0T1T2`;
    };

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
  run(gene) {
    // Simple loop: interpret 2-letter opcodes until the end of the sequence.
    this.resetRegisters();
    this.sequence = gene.sequence;
    this.lastRun = {
      opcodes: 0,
      contextReads: 0,
      externalActions: 0,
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
      case "GC": { // SENSING: Read cell context byte by index (chemical first, topology second)
        if (this.lastRun) this.lastRun.contextReads++;
        const contextSize = this.cell.getContextByteCount?.() || 8;
        const index = Math.floor(Math.abs(this.reg.X)) % contextSize;
        const value = this.cell.getContextByte
          ? this.cell.getContextByte(index)
          : this.cell.getDescriptorByte(index % 8);
        this.reg.R = value / 255;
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
          },
        });
        break;
      case "GA": { // METABOLISM: Chemistry Action based on X
        if (this.lastRun) this.lastRun.externalActions++;
        const actionIdx = Math.floor(Math.abs(this.reg.X)) % 4;
        const actions = ["bond", "break", "synthesize", "react"];
        this.cell.executeChemistryAction(actions[actionIdx]);
        break;
      }

      default:
        console.warn("Unknown opcode:", opcode);
        break;
    }
  }
}
