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
    console.log("run", this.sequence);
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
        cell.chemicals.pigment =
          (cell.chemicals.pigment || 0) + this.register * 0.2;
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
	cell.activeGeneIndex += 1;
        break;
      case "TA": // Differentiate cell into a specific organ type
        if (this.flag) {
          cell.metrics.organ = "petal"; // Example: specialization
        }
        break;

      // ─── HYPERGRAPH MODIFICATIONS ─────────────────────
      case "GG":
        cell.modifyGraph({
          type: "extendVertex",
          id: cell.id,
        });
        break;
      case "GC":
        cell.modifyGraph({
          type: "growVertexFromOpenEdge",
          id: cell.id,
        });
        break;
      case "GT":
        cell.modifyGraph({
          type: "extendVertexToTriangle",
          id: cell.id,
        });
        break;
      case "GA":
        cell.modifyGraph({
          type: "removeVertex",
          id: cell.id,
        });
        break;

      // ─── CONTROL FLOW ─────────────────────────────────
      case "CC": // Update epigenetic marker (methylation, etc.)
        cell.epigenetics.methylation = this.register;
        break;
      case "CA": // Jump to a specific gene sequence position
        // this.pointer = this.register;
        break;
      case "CT": // Activate another gene from the genotype
        // cell.activateGene(this.register);
        break;
      case "CG": // Random mutation event
        if (Math.random() < 0.01) {
          // cell.mutateGene();
        }
        break;
      case "CD": // Deactivate the current gene
        this.pointer = this.sequence.length;
        break;
      case "DC": // Loop back to the start of the gene
        // this.pointer = 0;
        break;

      default:
        console.warn("Unknown opcode:", opcode);
        break;
    }
  }
}
