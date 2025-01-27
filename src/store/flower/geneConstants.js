export const GeneType = {
  A: "A",
  B: "B",
  C: "C",
  E: "E",
};

export const createRandomExpressionPattern = () => {
  const whorl = Math.floor(Math.random() * 4) + 1;
  const tissueType = ["meristem", "sepal", "petal", "stamen", "carpel"][
    Math.floor(Math.random() * 5)
  ];
  const stage = Math.floor(Math.random() * 4);
  const developmentalPhase = ["early", "mid", "late"][
    Math.floor(Math.random() * 3)
  ];
  const hormoneDependency = {
    auxin: Math.random() < 0.5,
    gibberellin: Math.random() < 0.5,
  };
  const environmentalCues = {
    light: { required: Math.random() < 0.5 },
    temperature: {
      min: Math.floor(Math.random() * 10) + 15,
      max: Math.floor(Math.random() * 10) + 25,
    },
  };
  const promoter = ["weak", "strong"][Math.floor(Math.random() * 2)];
  const enhancer = [];
  for (let i = 0; i < Math.floor(Math.random() * 3); i++) {
    enhancer.push(["weak", "strong"][Math.floor(Math.random() * 2)]);
  }
  const active = Math.random() < 0.5;
  return {
    whorl,
    tissueType,
    stage,
    developmentalPhase,
    hormoneDependency,
    environmentalCues,
    promoter,
    enhancer,
    active,
  };
};

export const ExpressionPatternTemplates = {
  [GeneType.A]: {
    whorl: [1],
    tissueType: ["meristem"],
    stage: [0, 1],
    developmentalPhase: "early",
    hormoneDependency: { auxin: true, gibberellin: false },
    environmentalCues: {
      light: { required: false },
      temperature: { min: 15, max: 30 },
    },
    promoter: "weak",
    enhancer: [],
    active: false,
  },
  [GeneType.B]: {
    whorl: [2, 3],
    tissueType: ["sepal", "petal"],
    stage: [1, 2],
    developmentalPhase: "mid",
    hormoneDependency: { auxin: false, gibberellin: true },
    environmentalCues: {
      light: { required: true },
      temperature: { min: 20, max: 25 },
    },
    promoter: "strong",
    enhancer: ["weak"],
    active: false,
  },
};

export const CustomPatterns = {
  APETALA1: {
    whorl: [1],
    tissueType: ["meristem"],
    stage: [0, 1],
    developmentalPhase: "early",
    hormoneDependency: { auxin: true, gibberellin: false },
    environmentalCues: {
      light: { required: false },
      temperature: { min: 15, max: 30 },
    },
    promoter: "weak",
    enhancer: [],
    active: false,
  },
};
