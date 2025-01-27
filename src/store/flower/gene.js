export class Gene {
  constructor(
    name,
    functionType,
    expressionPattern = { whorl: 1, active: true },
    mutationRate = 0.1,
    dominance = "dominant"
  ) {
    this.name = name;
    this.functionType = functionType; // 'A', 'B', 'C', 'E' for ABC model
    this.expressionPattern = expressionPattern; // e.g., { whorl: 1, active: true } for A-function in first whorl
    this.mutationRate = mutationRate; // Probability of mutation
    this.dominance = dominance; // 'dominant' or 'recessive' for gene interactions
  }

  isActive(vertexData) {
    return (
      this.expressionPattern.whorl === vertexData.whorl &&
      this.expressionPattern.active
    );
  }

  mutate() {
    // Logic to mutate gene
    // For example, randomly change expression pattern or function type.
    if (Math.random() < this.mutationRate) {
      this.expressionPattern.whorl = Math.floor(Math.random() * 4) + 1; // Change whorl
    } else {
      // Change function type with some probability
      const possibleTypes = ["A", "B", "C", "E"];
      this.functionType =
        possibleTypes[Math.floor(Math.random() * possibleTypes.length)];
    }
    return this; // Return mutated gene or a new instance
  }
}
