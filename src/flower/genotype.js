export class Genotype {
  constructor() {
    this.genes = this.generateInitialGenes(8, 8);
    this.genes.push(...this.generateRandomGenes());
    console.log("genes", this.genes);
  }

  generateRandomGenes() {
    const numGenes = 100 + Math.floor(Math.random() * 400); // 100 to 500 genes
    const genes = [];
    for (let i = 0; i < numGenes; i++) {
      const sequence = this.randomDNASequence(
	// ensure even
        6 + Math.floor(Math.random() * 4) * 2
	, ""
      );
      genes.push(new Gene(sequence));
    }
    return genes;
  }

  randomDNASequence(length, base = "") {
    const bases = ["A", "T", "G", "C"];

    // Ensure generated length is non-negative
    const generatedLength = Math.max(0, length - base.length) ;

    const generatedPart = Array.from(
      { length: generatedLength },
      () => bases[Math.floor(Math.random() * 4)]
    ).join("");

    return base + generatedPart;
  }

  generateInitialGenes(bands, meridians) {
    let initialGenes = [];

    // First gene: Splits initial cell into a vertical line
    let zygoteGene = new Gene("CCCGGG");
    initialGenes.push(zygoteGene);

    for (let i = 0; i < bands; i++) {
      initialGenes.push(new Gene("CCCGGG"));
      // let geneSeq = "CCCGGG";
      // initialGenes.push(new Gene(this.randomDNASequence(16, geneSeq)));
    }

    for (let i = 0; i < meridians; i++) {
      let geneSeq = "AA";
      initialGenes.push(new Gene(this.randomDNASequence(16, geneSeq)));
    }

    return initialGenes;
  }
}

class Gene {
  constructor(sequence) {
    this.sequence = sequence;
  }
}
