export class Gene {
  static TYPES = {
    REGULATORY: 'regulatory',
    STRUCTURAL: 'structural',
    HORMONAL: 'hormonal'
  };

  constructor(type, parameters = {}) {
    this.id = crypto.randomUUID();
    this.type = type;
    this.parameters = {
      activationThreshold: 0.5,
      expressionStrength: 1.0,
      ...parameters
    };
  }

  mutate() {
    // Type-specific mutation logic
    const mutationStrength = 0.1;
    Object.keys(this.parameters).forEach(key => {
      if(typeof this.parameters[key] === 'number') {
        this.parameters[key] += (Math.random() - 0.5) * mutationStrength;
      }
    });
  }
}
