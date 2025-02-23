// --- Gene Virtual Machine ---
// This class acts as a mini interpreter.
// It reads a gene’s nucleotide sequence as opcodes to modify the cell.
export class GeneVM {
  constructor(cell) {
    this.R = 0.0;
    this.X = 0;
    this.F = false;
    this.P = 0;

    this.cell = cell;
    this.sequence = "";
  }

  // Run the gene program on the given cell.
  run(gene) {
    // Simple loop: interpret 2-letter opcodes until the end of the sequence.
    this.sequence = gene.sequence;

    while (this.P < this.sequence.length) {
      let opcode = this.sequence.substr(this.P, 2);
      this.P += 2;
      if (opcode.length === 2) {
        this.executeOpcode(opcode);
      } else {
        console.warn("Invalid opcode:", opcode);
      }
    }
    this.R = 0.0;
    this.X = 0;
    this.F = false;
    this.P = 0;
  }

  executeOpcode(opcode) {
    switch (opcode) {
      // ─── CHEMICAL INTERACTIONS ────────────────────────
      case "AA":
        this.R = this.cell.chemicals.auxin || 0;
        break;
      case "AT":
        this.cell.chemicals.auxin = Math.min(
          1.0,
          (this.cell.chemicals.auxin || 0) + 0.05
        );
        break;
      case "AG":
        this.R = this.cell.environment.light || 0;
        break;
      case "AC": // Produce pigment based on gene expression
        this.chemical = Object.keys(this.cell.chemicals)[
          this.R * Object.keys(this.cell.chemicals).length
        ];
        this.cell.chemicals[this.chemical] =
          (this.cell.chemicals[this.chemical] || 0) + this.R * 0.2;
        break;

      // ─── CELL GROWTH & MORPHOLOGY ─────────────────────
      case "TT": // Compare the register to a threshold (default 0.5)
        this.F = this.R > 0.5;
        break;
      case "TG": // If flag is true, increase cell size
        if (this.F) {
          this.cell.metrics.size *= 1.2;
        }
        break;
      case "TC": // If flag is true, increase cell activeGeneIndex
        this.cell.activeGeneIndex -= 1;
        break;
      case "TA": // Differentiate cell into a specific organ type
        if (this.F) {
          this.cell.metrics.organ = "petal"; // Example: specialization
        }
        break;

      // ─── HYPERGRAPH MODIFICATIONS ─────────────────────
      case "GG":
        this.cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: this.cell.id,
            match: "0404",
            action: "1110",
          },
        });
        break;
      case "GC":
        this.cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: this.cell.id,
            match: "0404",
            action: "0100",
          },
        });
        break;
      case "GT":
        this.cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: this.cell.id,
            match: "0404",
            action: "1100",
          },
        });
        break;
      case "GA": // temporary disabled "removeVertex"
        this.cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: this.cell.id,
            match: "5900",
            action: "0111",
          },
        });
        // this.pointer = this.sequence.length;
        break;

      // ─── CONTROL FLOW ─────────────────────────────────
      case "CC": // Update epigenetic marker (methylation, etc.)
        this.R += 1;
        break;
      case "CA": // Jump to a specific gene sequence position
        if (this.F) {
          // this.P = this.R % this.sequence.length;
        }
        this.F = false;
        break;
      case "CT": // Activate another gene from the genotype
        this.cell.activeGeneIndex = this.R % this.cell.genotype.genes.length;
        break;
      case "CG": // Shift active gene index
        this.cell.activeGeneIndex += this.R;
        break;
      case "CD": // Deactivate the current gene
        this.P = this.sequence.length;
        break;
      case "DC": // Loop back to the start of the gene
        if (this.F) {
          //this.P = 0;
        }
        this.F = false;
        break;

      default:
        console.warn("Unknown opcode:", opcode);
        break;
    }
  }
}
