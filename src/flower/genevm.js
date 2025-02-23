// --- Gene Virtual Machine ---
// This class acts as a mini interpreter.
// It reads a gene’s nucleotide sequence as opcodes to modify the cell.
export class GeneVM {
  constructor(cell) {
    this.reg = {
      R: 0.0,
      X: 0,
      F: false,
      P: 0,
    };

    this.cell = cell;
    this.sequence = "";

    this.getMatch = () =>
      [
        Math.min(4, Math.floor(this.reg.R * 10) % 5),
        Math.min(4, Math.floor(this.reg.R * 100) % 5),
        Math.min(4, this.reg.X % 5),
        Math.min(4, Math.floor(this.reg.X / 10) % 5),
      ].join("");

    this.getAction = () =>
      [
        this.reg.F ? "1" : "0",
        this.reg.R > 0.5 ? "1" : "0",
        this.reg.X % 2 ? "1" : "0",
        this.reg.X > 10 ? "1" : "0",
      ].join("");

    this.getEncodedCellAction = () => {
      return [
        this.reg.F ? "1" : "0",
        Math.min(3, Math.floor(this.reg.R * 4)), // Encodes chemical type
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
    };
  }

  executeOpcode(opcode) {
    console.log("opcode", opcode);
    switch (opcode) {
      // ─── REGISTER OPERATIONS ─────────────────────────
      case "AA": // Move X to R
        this.reg.R = this.reg.X;
        break;
      case "AT": // Move R to X
        this.reg.X = this.reg.R;
        break;
      case "AG": // Add X to R (bounded)
        this.reg.R = Math.min(1.0, this.reg.R + this.reg.X);
        break;
      case "AC": // Subtract X from R (bounded)
        this.reg.R = Math.max(0.0, this.reg.R - this.reg.X);
        break;

      case "TT": // Compare R to 0.5, set flag
        this.reg.F = this.reg.R > 0.5;
        break;
      case "TG": // Bitwise shift right (scale down)
        this.reg.R = this.reg.R / 2;
        break;
      case "TC": // Bitwise shift left (scale up)
        this.reg.X = this.reg.X * 2;
        break;
      case "TA": // Bitwise NOT (flip binary structure)
        this.reg.X = ~this.reg.X;
        break;

      // ─── ENCAPSULATED ACTIONS ────────────────────────
      case "GG": // Modify hypergraph based on encoded match/action
        this.cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: this.cell.id,
            match: "0404",
            action: "1110",
          },
        });
	console.log("match",this.getMatch());
	console.log("Action",this.getAction());
        break;
      case "GC": // 
        //this.reg.R = this.readGraphProperties();
        break;
      case "GT": // Modify cell chemicals/structure based on encoding
        // this.modifyCell(this.getEncodedCellAction());
        break;
      case "GA": // Modify epigenetics
        this.cell.activeGeneIndex += 1;
        break;

      // ─── CONTROL FLOW & EXECUTION MANAGEMENT ────────
      case "CC": // Increment R (simple counter)
        this.reg.R = (this.reg.R + 1) % 1.0;
        break;
      case "CA": // Conditional Jump (P = R if F is true)
        if (this.reg.F) {
          this.pointer = this.reg.R % this.sequence.length;
        }
        this.reg.F = false; // Reset flag after jump
        break;
      case "CT": // Move forward in sequence by R (bounded)
        this.pointer = (this.pointer + this.reg.R) % this.sequence.length;
        break;
      case "CG": // Swap R and X if F is true
        if (this.reg.F) {
          [this.reg.R, this.reg.X] = [this.reg.X, this.reg.R];
        }
        break;

      default:
        console.warn("Unknown opcode:", opcode);
        break;
    }
  }
}
