import { Chemical, ChemicalRegistry } from '../src/flower/chemical.js';
import {
  CHEMICAL_MOTIF_FINGERPRINT_VERSION,
  buildChemicalMotifFingerprint,
  chemicalMotifFingerprintDistance,
  explainChemicalMotifDifference,
} from '../src/flower/chemicalMotifFingerprint.js';

const ATOM = Object.freeze({
  backbone: Chemical.composeAtomType({ valence: 4, enByte: 118, radiusByte: 122 }),
  compact: Chemical.composeAtomType({ valence: 4, enByte: 150, radiusByte: 82 }),
  donor: Chemical.composeAtomType({ valence: 4, enByte: 188, radiusByte: 104 }),
  acceptor: Chemical.composeAtomType({ valence: 4, enByte: 226, radiusByte: 88 }),
  softBridge: Chemical.composeAtomType({ valence: 4, enByte: 132, radiusByte: 178 }),
  terminal: Chemical.composeAtomType({ valence: 1, enByte: 242, radiusByte: 142 }),
});

function atom(type, charge = 0, chirality = 0) {
  return { type, charge, chirality };
}

export function makePreviewChemical({ id, atoms, edges }) {
  const chemical = new Chemical(id);
  chemical.nodes = atoms.map((entry, index) => ({
    id: index,
    atomId: `${id}-${index}`,
    type: entry.type,
    charge: entry.charge || 0,
    chirality: entry.chirality || 0,
  }));
  chemical.edges = [];
  chemical.topology = [];
  for (const [left, right, orderIncrement = 0] of edges) {
    if (!chemical.addEdgeIncremental(left, right, orderIncrement)) {
      throw new Error(`Invalid preview molecule ${id}: rejected edge ${left}-${right} orderIncrement ${orderIncrement}`);
    }
  }
  return chemical;
}

export function previewMoleculeDefinitions() {
  return [
    {
      id: 'preview-charged-bridged-macrocycle',
      name: 'charged bridged macrocycle',
      amount: 9,
      atoms: [
        atom(ATOM.backbone, 1), atom(ATOM.donor), atom(ATOM.backbone), atom(ATOM.acceptor, -1),
        atom(ATOM.compact), atom(ATOM.softBridge), atom(ATOM.backbone), atom(ATOM.donor, 1),
        atom(ATOM.acceptor, -1), atom(ATOM.compact), atom(ATOM.backbone), atom(ATOM.softBridge, -1),
        atom(ATOM.donor), atom(ATOM.backbone, 1),
      ],
      edges: [
        [0, 1, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7],
        [7, 8, 1], [8, 9], [9, 10], [10, 11, 1], [11, 12], [12, 13], [13, 0],
        [2, 7], [5, 12],
      ],
    },
    {
      id: 'preview-labile-branched-polyion',
      name: 'labile branched polyion',
      amount: 7,
      atoms: [
        atom(ATOM.backbone, 1), atom(ATOM.donor), atom(ATOM.donor), atom(ATOM.softBridge), atom(ATOM.compact),
        atom(ATOM.acceptor, -1), atom(ATOM.terminal, -1), atom(ATOM.acceptor, -1), atom(ATOM.terminal),
        atom(ATOM.softBridge, 1), atom(ATOM.acceptor), atom(ATOM.terminal, -1), atom(ATOM.donor, 1),
        atom(ATOM.acceptor), atom(ATOM.terminal, -1),
      ],
      edges: [
        [0, 1], [0, 2], [0, 3], [0, 4],
        [1, 5], [5, 6],
        [2, 7], [7, 8],
        [3, 9], [9, 10], [10, 11],
        [4, 12], [12, 13], [13, 14],
      ],
    },
    {
      id: 'preview-fused-amphiphile',
      name: 'fused ring amphiphile',
      amount: 6,
      atoms: [
        atom(ATOM.compact), atom(ATOM.backbone), atom(ATOM.donor, 1), atom(ATOM.backbone), atom(ATOM.backbone),
        atom(ATOM.acceptor, -1), atom(ATOM.softBridge), atom(ATOM.compact), atom(ATOM.donor),
        atom(ATOM.softBridge), atom(ATOM.backbone), atom(ATOM.backbone), atom(ATOM.acceptor, -1),
        atom(ATOM.donor, 1), atom(ATOM.acceptor), atom(ATOM.terminal, -1),
      ],
      edges: [
        [0, 1, 1], [1, 2], [2, 3], [3, 4, 1], [4, 5], [5, 0],
        [3, 6], [6, 7], [7, 8, 1], [8, 4],
        [8, 9], [9, 10], [10, 11, 1], [11, 12], [12, 13], [13, 14], [14, 15],
      ],
    },
    {
      id: 'preview-cage-repeated-arms',
      name: 'cage with repeated polar arms',
      amount: 8,
      atoms: [
        atom(ATOM.backbone), atom(ATOM.backbone), atom(ATOM.backbone), atom(ATOM.softBridge),
        atom(ATOM.softBridge), atom(ATOM.softBridge), atom(ATOM.donor, 1), atom(ATOM.acceptor, -1),
        atom(ATOM.donor, 1), atom(ATOM.acceptor, -1), atom(ATOM.donor, 1), atom(ATOM.acceptor, -1),
        atom(ATOM.donor), atom(ATOM.terminal, -1), atom(ATOM.donor), atom(ATOM.terminal, -1),
        atom(ATOM.donor), atom(ATOM.terminal, -1),
      ],
      edges: [
        [0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3],
        [0, 3], [1, 4], [2, 5],
        [0, 6], [6, 7], [1, 8], [8, 9], [2, 10], [10, 11],
        [3, 12], [12, 13], [4, 14], [14, 15], [5, 16], [16, 17],
      ],
    },
  ];
}

function countByKind(features) {
  const counts = new Map();
  for (const feature of features) counts.set(feature.kind, (counts.get(feature.kind) || 0) + 1);
  return Object.fromEntries([...counts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])));
}

function shortFeature(feature) {
  return {
    kind: feature.kind,
    weight: +feature.weight.toFixed(5),
    description: feature.description,
  };
}

function highlightsFor(fingerprint) {
  const wanted = new Set([
    'molecule.topology',
    'molecule.field',
    'topology.block',
    'topology.ringSystem',
    'topology.fieldCorrelation',
    'topology.pathState',
    'topology.fragment',
    'topology.repeat',
    'stereo.candidate',
    'opportunity.unary',
    'opportunity.pair.same',
    'opportunity.pair.distinct',
  ]);
  return fingerprint.features
    .filter((feature) => wanted.has(feature.kind))
    .slice(0, 12)
    .map(shortFeature);
}

export function buildMotifPreviewExamples({ resetRegistry = true } = {}) {
  if (resetRegistry) ChemicalRegistry.clear();
  return previewMoleculeDefinitions().map((definition) => {
    const chemical = makePreviewChemical(definition);
    const fingerprint = buildChemicalMotifFingerprint([{ chemical, amount: definition.amount }]);
    return {
      id: definition.id,
      name: definition.name,
      amount: definition.amount,
      chemical,
      atoms: chemical.nodes.length,
      bonds: chemical.edges.length,
      fingerprint,
      featureCount: fingerprint.features.length,
      kindCounts: countByKind(fingerprint.features),
      topFeatures: fingerprint.features.slice(0, 10).map(shortFeature),
      highlights: highlightsFor(fingerprint),
    };
  });
}

export function buildMotifPreviewReport(options = {}) {
  const examples = buildMotifPreviewExamples(options);

  const distances = [];
  for (let leftIndex = 0; leftIndex < examples.length; leftIndex++) {
    for (let rightIndex = leftIndex + 1; rightIndex < examples.length; rightIndex++) {
      const left = examples[leftIndex];
      const right = examples[rightIndex];
      distances.push({
        left: left.name,
        right: right.name,
        distance: +chemicalMotifFingerprintDistance(left.fingerprint, right.fingerprint).toFixed(4),
      });
    }
  }

  const contrastPairs = [
    [0, 1],
    [0, 2],
    [1, 3],
  ];
  const contrasts = contrastPairs.map(([leftIndex, rightIndex]) => {
    const left = examples[leftIndex];
    const right = examples[rightIndex];
    return {
      left: left.name,
      right: right.name,
      distance: +chemicalMotifFingerprintDistance(left.fingerprint, right.fingerprint).toFixed(4),
      explanation: explainChemicalMotifDifference(left.fingerprint, right.fingerprint, { limit: 10 })
        .map((item) => ({
          kind: item.kind,
          direction: item.direction,
          magnitude: +item.magnitude.toFixed(5),
          description: item.description,
        })),
    };
  });

  return {
    version: CHEMICAL_MOTIF_FINGERPRINT_VERSION,
    note: 'Computed on demand from concrete molecule graphs; no categories or stored meaning are assigned.',
    examples: examples.map(({ chemical, fingerprint, ...example }) => example),
    distances,
    contrasts,
  };
}

export function formatMotifPreviewReport(report = buildMotifPreviewReport()) {
  const lines = [
    '# Chemical motif fingerprint development preview',
    '',
    `Version: ${report.version}`,
    report.note,
    '',
    '## Concrete molecule examples',
  ];

  for (const example of report.examples) {
    lines.push(
      '',
      `### ${example.name}`,
      `atoms=${example.atoms} bonds=${example.bonds} amount=${example.amount} sparseFeatures=${example.featureCount}`,
      `featureKinds=${Object.entries(example.kindCounts).slice(0, 10).map(([kind, count]) => `${kind}:${count}`).join(', ')}`,
      'Top motif signals:',
      ...example.highlights.slice(0, 8).map((feature) => `- ${feature.kind} ${feature.weight}: ${feature.description}`),
    );
  }

  lines.push('', '## Pairwise sparse distances');
  for (const item of report.distances) {
    lines.push(`- ${item.left} ↔ ${item.right}: ${item.distance}`);
  }

  lines.push('', '## Explanation slices');
  for (const contrast of report.contrasts) {
    lines.push('', `### ${contrast.left} → ${contrast.right} (${contrast.distance})`);
    for (const item of contrast.explanation) {
      lines.push(`- ${item.kind} ${item.direction} Δ${item.magnitude}: ${item.description}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

const nodeArgv = typeof process !== 'undefined' && Array.isArray(process.argv) ? process.argv : null;

if (nodeArgv?.[1] && decodeURIComponent(new URL(import.meta.url).pathname) === nodeArgv[1]) {
  process.stdout.write(formatMotifPreviewReport());
}
