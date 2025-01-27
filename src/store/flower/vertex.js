export class Vertex {
  constructor(position, genes) {
    this.position = position; // Vector3
    this.genes = genes; // Array of pointers to Gene objects
    this.whorl = 0; // Whorl number for gene expression context
  }

  updateGeneExpression() {
    // Update which genes are active based on current state
    this.genes.forEach(genePointer => {
      const gene = genePointer.gene;
      if (gene.isActive(this)) {
        // Apply gene effect to vertex, e.g., color change, growth direction
        this.applyGeneEffect(gene);
      }
    });
  }

  // Method to simulate cell division by duplicating vertex with slight variation
  divide() {
    const newPos = this.position.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5));
    // New vertex inherits genes but might have different expression due to position change
    return new Vertex(newPos, this.genes.map(g => ({ gene: g.gene, expression: g.expression })));
  }

  applyGeneEffect(gene) {
    // Effects could include changing position, color, or size of the vertex
    // Example: 
    if(gene.functionType === 'A') {
      this.position.y += 0.01; // Growth in Y direction
    }
  }
}
