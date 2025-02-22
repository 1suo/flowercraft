// --- Gene Virtual Machine ---
// This class acts as a mini interpreter.
// It reads a gene’s nucleotide sequence as opcodes to modify the cell.
export class GeneVM {
  constructor(sequence) {
    this.sequence = sequence; // The gene's nucleotide "program"
    this.pointer = 0;
    this.register = null; // For temporary values read from the cell
    this.flag = false; // Used for conditional execution
  }

  // Run the gene program on the given cell.
  run(cell) {
    // Simple loop: interpret 2-letter opcodes until the end of the sequence.
    while (this.pointer < this.sequence.length) {
      let opcode = this.sequence.substr(this.pointer, 2);
      this.pointer += 2;
      if (opcode.length === 2) {
        this.executeOpcode(opcode, cell);
      } else {
        console.warn("Invalid opcode:", opcode);
      }
    }
    this.pointer = 0;
    this.register = null;
    this.flag = false;
  }

  executeOpcode(opcode, cell) {
    switch (opcode) {
      // ─── CHEMICAL INTERACTIONS ────────────────────────
      case "AA": // Read chemical level (auxin, growth, pigment, etc.)
        this.register = cell.chemicals.auxin || 0;
        break;
      case "AT": // Modify chemical level (increase/decrease)
        cell.chemicals.auxin = Math.min(
          1.0,
          (cell.chemicals.auxin || 0) + 0.05
        );
        break;
      case "AG": // Sense external factor (e.g., light intensity)
        this.register = cell.environment.light || 0;
        break;
      case "AC": // Produce pigment based on gene expression
        this.chemical = Object.keys(cell.chemicals)[
          this.register * Object.keys(cell.chemicals).length
        ];
        cell.chemicals[this.chemical] =
          (cell.chemicals[this.chemical] || 0) + this.register * 0.2;
        break;

      // ─── CELL GROWTH & MORPHOLOGY ─────────────────────
      case "TT": // Compare the register to a threshold (default 0.5)
        this.flag = this.register > 0.5;
        break;
      case "TG": // If flag is true, increase cell size
        if (this.flag) {
          cell.metrics.size *= 1.2;
        }
        break;
      case "TC": // If flag is true, increase cell activeGeneIndex
        cell.activeGeneIndex += this.register;
        break;
      case "TA": // Differentiate cell into a specific organ type
        if (this.flag) {
          cell.metrics.organ = "petal"; // Example: specialization
        }
        break;

      // ─── HYPERGRAPH MODIFICATIONS ─────────────────────
      case "GG":
        cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: cell.id,
            match: "0404",
            action: "1110",
          },
        });
        break;
      case "GC":
        cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: cell.id,
            match: "0404",
            action: "0100",
          },
        });
        break;
      case "GT":
        cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: cell.id,
            match: "0404",
            action: "1100",
          },
        });
        break;
      case "GA": // temporary disabled "removeVertex"
        cell.modifyGraph({
          type: "applyProceduralRule",
          args: {
            id: cell.id,
            match: "5900",
            action: "0111",
          },
        });
        // this.pointer = this.sequence.length;
        break;

      // ─── CONTROL FLOW ─────────────────────────────────
      case "CC": // Update epigenetic marker (methylation, etc.)
        this.register += 1;
        break;
      case "CA": // Jump to a specific gene sequence position
	if (this.flag) {
          this.pointer = this.register % this.sequence.length;
	}
	this.flag = false;
        break;
      case "CT": // Activate another gene from the genotype
        cell.activeGeneIndex = this.register % cell.genotype.genes.length;
        break;
      case "CG": // Shift active gene index
	cell.activeGeneIndex += this.register;
        break;
      case "CD": // Deactivate the current gene
        this.pointer = this.sequence.length;
        break;
      case "DC": // Loop back to the start of the gene
	if (this.flag) {
	  this.pointer = 0;
	}
	this.flag = false;
        break;

      default:
        console.warn("Unknown opcode:", opcode);
        break;
    }
  }
}
