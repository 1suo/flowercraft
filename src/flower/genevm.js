import { config } from '../config.js';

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

    this.getMatch = () =>
      [
        Math.floor(this.reg.R * 10) % 5, // 0-4 from R
        Math.floor(this.reg.R * 100) % 5, // 0-4 from R
        this.reg.X % 5, // 0-4 from X
        Math.floor(this.reg.X / 2) % 5, // 0-4 (e.g., 0-1→0, 2-3→1, 4-5→2, 6-7→3, 8-10→4)
      ].join("");

    this.getAction = () =>
      [
        this.reg.F ? "0" : "1", // A: 1 (add vertices), 0 (none)
        this.reg.R > 0.5 ? "0" : "1", // B: 1 (connect to open edges), 0 (none)
        this.reg.X % 2 ? "1" : "0", // C: 1 (connect children), 0 (none)
        this.reg.X > 4 ? "1" : "0", // D: 1 (remove original), 0 (keep)
	this.reg.L % 3 && this.reg.R > 0.5 ? "1" : "0", // E: 1 (subdiv connected HEs) (odd L), 0 (even L)
        String(2 - this.reg.L % 3), // F: 0, 1, or 2 (L mod 3) (stich neighbors)
      ].join("");

    this.getCellAction = () => {
      return [
        this.reg.F ? "1" : "0",
        Math.floor(this.reg.R * 10) % 6, // 0-5
        Math.floor(this.reg.R * 100) % 3, // 0-5
      ].join("");
    };
  }

  // Run the gene program on the given cell.
  run(gene) {
    // Simple loop: interpret 2-letter opcodes until the end of the sequence.
    this.sequence = gene.sequence;

    while (this.reg.P < this.sequence.length) {
      let opcode = this.sequence.substr(this.reg.P, 2);
      this.reg.P += 2;
      if (opcode.length === 2) {
        this.executeOpcode(opcode);
      } else {
        console.warn("Invalid opcode:", opcode);
      }
    }
    this.reg = {
      R: 0.0,
      X: 0,
      F: false,
      P: 0,
      L: 0,
    };
  }
  executeOpcode(opcode) {
    // console.log("opcode", opcode, { ...this.reg });
    switch (opcode) {
      case "AA": // Move X to R (scaled to 0-1)
        this.reg.R = Math.abs(this.reg.X % 10) / 10.0; // Scale X to 0-0.9
        break;
      case "AT": // Move R to X (cast double to int)
        this.reg.X = Math.floor(this.reg.R); // Still 0 or 1
        break;
      case "AG": // Add scaled X to R (clamped)
        this.reg.R = Math.min(
          1.0,
          this.reg.R + Math.abs(this.reg.X % 10) / 10.0
        );
        break;
      case "AC": // Subtract scaled X from R (clamped)
        this.reg.R = Math.max(
          0.0,
          this.reg.R - Math.abs(this.reg.X % 10) / 10.0
        );
        break;
      case "TT": // Compare R to X, set flag
        this.reg.F = this.reg.R < this.reg.X;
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
          this.reg.P = (this.reg.P + this.reg.X * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        break;
      case "CA": // Conditional jump forward if F
        if (this.reg.F && this.reg.L < this.maxL) {
          this.reg.P = (this.reg.P + this.reg.X * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        this.reg.F = false; // Reset flag after use
        break;
      case "CT": // Jump backward by X opcodes
        if (this.reg.L < this.maxL) {
          this.reg.P =
            (this.reg.P - this.reg.X * 2 + this.sequence.length) %
            this.sequence.length;
          this.reg.L += 1;
        }
        break;
      case "CG": // Set P to X (direct jump)
        if (this.reg.L < this.maxL) {
          this.reg.P = (this.reg.X * 2) % this.sequence.length;
          this.reg.L += 1;
        }
        break;

      case "GT": // Zero R and X
        this.reg.R = 0.0;
        this.reg.X = 0;
        break;

      // ─── EXTERNAL INTERACTIONS ──────────────────────
      case "GC": { // SENSING: Read Descriptor Byte by index
        const arg = this.sequence.substr(this.reg.P, 2);
        this.reg.P += 2;
        if (arg.length === 2) {
          // Map 2-char DNA arg to 0-7 index
          const map = { "AA": 0, "AT": 1, "AG": 2, "AC": 3, "TA": 4, "TC": 5, "TG": 6, "TT": 7 };
          const index = map[arg] ?? (arg.charCodeAt(0) % 8);
          this.reg.R = this.cell.getDescriptorByte(index) / 255;
        }
        break;
      }
      case "GG": // Modify hypergraph
        this.cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: this.cell.id,
            match: "0909",
            action: this.getAction(),
          },
        });
        break;
      case "GA": { // METABOLISM: Chemistry Action
        const arg = this.sequence.substr(this.reg.P, 2);
        this.reg.P += 2;
        if (arg.length === 2) {
          // Proper arg: use DNA pair to determine action
          // AA-AC: Bond, TA-TC: Break, GA-GC: Synthesize, TT: Random reaction
          const first = arg[0];
          if (first === "A") this.cell.executeChemistryAction("bond");
          else if (first === "T") this.cell.executeChemistryAction("break");
          else if (first === "G") this.cell.executeChemistryAction("synthesize");
          else if (first === "C") this.cell.executeChemistryAction("react");
        }
        break;
      }

      default:
        console.warn("Unknown opcode:", opcode);
        break;
    }
  }
}
