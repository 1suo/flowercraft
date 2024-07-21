class Gene {
  static SCHEMES = {
    split: {
      parameters: {
        number: [2, 8],
        angle: [15, 165],
        length: [1, 10],
        angleVariance: [0, 1],
        lengthVariance: [0, 1],
        pattern: new Array(),
        childBranches: new Array(),
      },
      isFinalGene: false,
    },
    trunk: {
      parameters: {
	form: {
	  length: [5, 10],
	    width: [0.3, 0.3],
	},
        color: {},
      },
    },
    pistil: {
      parameters: {
        number: [1, 16],
        form: {
          length: [1, 10],
          pointsX: [3, 16],
          width: 1,
        },
        color: {},
      },
      volume: 1,
      isFinalGene: true,
    },
    petals: {
      parameters: {
        number: [1, 16],
        color: {},
        form: {
          maxWidth: [1, 5],
          maxHeight: [1, 5],
          points: [3, 16],
          easeStart: [0, 0.5],
          easeEnd: [0, 0.5],
        },
      },
    },
    stamen: {
      parameters: {
        form: {
          length: [1, 10],
        },
        number: [1, 16],
        color: {},
      },
      isFinalGene: true,
    },
    fruit: {
      parameters: {
        number: [1, 16],
        form: {
          length: [1, 10],
          width: [1, 5],
          pointsX: [3, 16],
          pointsZ: [3, 16],
        },
        color: {},
      },
      isFinalGene: true,
    },
  };
  static colorScheme = {
    isVertexColor: Boolean,
    isGradient: Boolean,
    hueMin: [0, 1],
    hueMax: [0, 1],
    colors: [1, 8],
  };
  static randomType() {
    const randomIndex = Math.floor(
      Math.random() * Object.keys(Gene.SCHEMES).length
    );
    return Object.keys(Gene.SCHEMES)[randomIndex];
  }

  constructor(type = {}) {
    this.type = type || Gene.randomType();
    this.parameters = this.randomParameters(Gene.SCHEMES[this.type].parameters);

    this.isFinalGene = Gene.SCHEMES[this.type].isFinalGene || false;
  }

  randomParameters(pScheme) {
    let parameters = {};
    for (let key in pScheme) {
      const param = pScheme[key];
      if (typeof param === "function") {
        parameters[key] = param();
      }
      if (Array.isArray(param) && param.length > 0) {
        // If param is an array, select a random element or range.
        parameters[key] = param[Math.floor(Math.random() * param.length)];
      } else if (
        typeof param === "object" &&
        param !== null &&
        !(param instanceof Boolean)
      ) {
        // Ensure param is an object suitable for recursion (not a Boolean, etc.)
        parameters[key] = {};
        for (let subKey in param) {
          const subParam = param[subKey];
          if (Array.isArray(subParam)) {
            // If subParam is an array, it's a range. Select a random value within this range.
            parameters[key][subKey] =
              Math.floor(Math.random() * (subParam[1] - subParam[0] + 1)) +
              subParam[0];
          } else if (typeof subParam === "object" && subParam !== null) {
            // Recurse only if subParam is an object that can have nested parameters.
            // This check prevents recursion on simple values or non-nested objects.
            parameters[key][subKey] = this.randomParameters(subParam); // Adjusted recursion
          } else {
            // For simple values, assign directly without recursion.
            parameters[key][subKey] = subParam;
          }
        }
      } else {
        // For non-object and non-array types, assign the value directly.
        parameters[key] = param;
      }
    }

    return parameters;
  }

  mutate() {
    const scheme = Gene.SCHEMES[this.type];
    for (let key in scheme) {
      const param = scheme[key];
      if (Array.isArray(param)) {
        this.parameters[key] = param[Math.floor(Math.random() * param.length)];
      } else if (
        typeof param === "object" &&
        this.parameters.hasOwnProperty(key)
      ) {
        for (let subKey in param) {
          const subParam = param[subKey];
          if (Array.isArray(subParam)) {
            this.parameters[key][subKey] =
              Math.floor(Math.random() * (subParam[1] - subParam[0] + 1)) +
              subParam[0];
          }
        }
      }
    }
  }
}

class Branch {
  constructor() {
    this.genes = [];
  }

  addGene(gene) {
    this.genes.push(gene);
  }
}

class Genotype {
  constructor() {
    this.rootBranch = new Branch();
  }

  generate(maxLength) {
    this._populateBranch(
      this.rootBranch,
      Object.keys(Gene.SCHEMES),
      [0],
      0,
      maxLength
    );
  }

  _generatePattern(numBranches) {
    const pattern = [];
    const seqLength = Math.floor(Math.random() * numBranches) + 1; // Ensure seqLength is at least 1 and at most numGenes.

    let baseSequence = [];
    for (let i = 0; i < seqLength; i++) {
      baseSequence.push(i); // This ensures the sequence is within the range of available genes.
    }

    while (pattern.length < numBranches) {
      pattern.push(
        ...baseSequence.slice(
          0,
          Math.min(seqLength, numBranches - pattern.length)
        )
      );
    }

    return pattern;
  }

  _populateBranch(branch, availableGenes, pattern, currentLength, maxLength) {
    branch.addGene(new Gene("trunk"));

    for (let i = 0; i < maxLength; i++) {
      if (currentLength >= maxLength) return;
      currentLength++;

      const geneIndex = Math.floor(Math.random() * availableGenes.length);
      const geneType = i === 0 ? "split" : availableGenes[geneIndex];

      const gene = new Gene(geneType);
      branch.addGene(gene);

      if (gene.isFinalGene) break;

      if (gene.type === "petals") {
        availableGenes = availableGenes.filter(
          (gene) => gene === "fruit" || gene === "stamen" || gene === "pistil"
        );
      }

      if (gene.type === "split") {
        const numBranches = gene.parameters.number;
        const branchLength =
          Math.floor((maxLength - currentLength) / gene.parameters.number) || 1;
        console.log("numBranches, branchLength", numBranches, branchLength);
        gene.parameters.pattern = this._generatePattern(numBranches);
        console.log("gene.parameters.pattern", gene.parameters.pattern);

        const branchTypesNum = Math.max(...gene.parameters.pattern) + 1;
        for (let i = 0; i < branchTypesNum; i++) {
          console.log("i", i);
          const newBranch = new Branch();
          gene.parameters.childBranches[i] = newBranch;
          this._populateBranch(
            newBranch,
            availableGenes,
            pattern,
            currentLength,
            branchLength
          );
        }
      }
    }
  }
}

export default Genotype;
