export const wikiHighlights = [
  {
    label: 'Core loop',
    value: 'Grow, inspect, mutate, compare, keep, and mint DNA.'
  },
  {
    label: 'Simulation unit',
    value: 'A flower is genotype plus chemical context plus deterministic growth state.'
  },
  {
    label: 'User depth',
    value: 'Mechanics-first reference for players who want to reason about the system.'
  }
]

export const wikiSections = [
  {
    id: 'model',
    title: 'Flowercraft Model',
    summary: 'The application is a digital-native plant lab where DNA, chemistry, and topology co-produce each flower.',
    tags: ['overview', 'core'],
    blocks: [
      {
        type: 'p',
        text: 'Flowercraft treats a flower as an emergent organism rather than a fixed asset. A genotype supplies executable DNA, an environment supplies molecule graphs, and the growth engine repeatedly lets cells absorb, react, express genes, and rewrite local tissue.'
      },
      {
        type: 'list',
        items: [
          'Genotype defines the possible developmental program.',
          'Chemical context changes what the same genotype can express during growth.',
          'Cell descriptors summarize local metabolic and structural state.',
          'The hypergraph is the living tissue scaffold that becomes the rendered flower mesh.'
        ]
      },
      {
        type: 'note',
        text: 'The important mental model is genotype plus context. A DNA string can behave differently when grown in a different molecular environment.'
      }
    ]
  },
  {
    id: 'lab',
    title: 'Lab Workflow',
    summary: 'The Lab is the primary interactive surface for growing, regrowing, mutating, comparing, and minting flowers.',
    tags: ['lab', 'workflow', 'controls'],
    blocks: [
      {
        type: 'p',
        text: 'The Lab centers the active 3D flower and overlays compact controls. Short canvas taps grow one biological step. The golden Grow 10 action advances a larger chunk. Regrow restarts the current genotype from step zero under the active chemistry context.'
      },
      {
        type: 'list',
        items: [
          'Mutate creates a draft flower without replacing the committed lineage.',
          'Preview-parent temporarily compares the draft against the committed parent.',
          'Keep promotes the draft into the lineage; Discard returns to the committed flower.',
          'The lineage row restores ancestors, creates random new lineages, opens DNA tools, and exposes minting.'
        ]
      },
      {
        type: 'p',
        text: 'Chemistry shortcuts in the top controls change the environment source and then recreate the visible flower from the same DNA. This makes context changes affect ontogenesis from the first growth step instead of only injecting material into an already-grown body.'
      }
    ]
  },
  {
    id: 'dna',
    title: 'DNA and Genotypes',
    summary: 'DNA is a self-describing set of genes made from two-letter opcodes that can be mutated, crossed, saved, and minted.',
    tags: ['dna', 'genotype', 'mutation'],
    blocks: [
      {
        type: 'p',
        text: 'A genotype is an array of genes. New random lineages currently default to 96 genes with 64 nucleotides each, while lab controls can shape future random lineage dimensions.'
      },
      {
        type: 'list',
        items: [
          'The current DNA hex format starts with fc01 and stores per-gene lengths.',
          'Legacy fixed 32 x 34 DNA payloads can still be decoded.',
          'Mutation can target the whole flattened genome or a selected range.',
          'Gene rate controls how often genes are touched; opcode rate controls how densely touched genes change.'
        ]
      },
      {
        type: 'note',
        text: 'DNA is not a direct blueprint. It is executable material that cells address differently as their descriptors and local topology change.'
      }
    ]
  },
  {
    id: 'genevm',
    title: 'GeneVM and Expression',
    summary: 'Cells execute addressed genes through a small virtual machine driven by descriptor bytes and topology context.',
    tags: ['genevm', 'cells', 'expression'],
    blocks: [
      {
        type: 'p',
        text: 'Each cell computes an expression address from its descriptor, local topology bytes, developmental cursor, division phase, and generation. The selected gene runs normally; there is no guaranteed full-genome scan.'
      },
      {
        type: 'list',
        items: [
          'Descriptor bytes expose stiffness, fluidity, reactivity, energy, transfer, permeability, visual stability, and mass.',
          'Topology bytes expose neighborhood pressure such as neighbors, open pairs, closed pairs, and boundary balance.',
          'Expression coverage is telemetry: it reports what actually ran, not what should have run.',
          'GG-style topology actions still need enough cell growth potential and a valid tissue rewrite.'
        ]
      }
    ]
  },
  {
    id: 'chemistry',
    title: 'Chemistry',
    summary: 'Molecules are graph objects that influence descriptors, color, transfer, reactions, growth, pollen, and seeds.',
    tags: ['chemistry', 'molecules', 'context'],
    blocks: [
      {
        type: 'p',
        text: 'The Chemistry surface lets users design, inspect, save, and inject molecule graphs. Saved molecules keep graph data for simulation use; notation is mainly a readable signature.'
      },
      {
        type: 'list',
        items: [
          'Autoinject refills the outer pool toward the selected source every grow step.',
          'Endless treats the source as a non-depleting reservoir.',
          'Manual lets the environment deplete naturally.',
          'Cells absorb from the outer pool and transfer bounded amounts through tissue neighbors.'
        ]
      },
      {
        type: 'table',
        columns: ['Archetype', 'Meaning'],
        rows: [
          ['VAYU', 'Low reactivity, low stiffness, low polarity: inert gas-like behavior.'],
          ['AMBU', 'Low reactivity, low stiffness, high polarity: solvent-like behavior.'],
          ['KATIN', 'Low reactivity, high stiffness, low polarity: inert solid-like behavior.'],
          ['KACHA', 'Low reactivity, high stiffness, high polarity: crystal-like behavior.'],
          ['DAHAN', 'High reactivity, low stiffness, low polarity: volatile fuel-like behavior.'],
          ['RASA', 'High reactivity, low stiffness, high polarity: reagent-like behavior.'],
          ['VAJRA', 'High reactivity, high stiffness, low polarity: explosive lattice-like behavior.'],
          ['LAVANA', 'High reactivity, high stiffness, high polarity: reactive salt-like behavior.']
        ]
      }
    ]
  },
  {
    id: 'growth',
    title: 'Growth and Tissue',
    summary: 'Growth is local, gated, and topology-aware. Cells can request tissue changes, but constraints decide whether they survive.',
    tags: ['growth', 'topology', 'hypergraph'],
    blocks: [
      {
        type: 'p',
        text: 'During each grow step, cells absorb chemistry, execute one addressed gene, react internally, update descriptors, and may request a hypergraph rewrite. Accepted rewrites become tissue; rejected ones leave telemetry but do not change the structure.'
      },
      {
        type: 'list',
        items: [
          'Growth potential depends on materiality, energy, permeability, reactivity, stability, and boundary state.',
          'Closed-surface mode interprets raw action bits as patch intent: add, connect, subdivide, stitch, flip, split, or guarded collapse.',
          'The validator rejects rewrites that would break local tissue constraints or the closed surface requirement.',
          'Detached debris can exist visually, but camera focus and lab stats prioritize the root-connected component.'
        ]
      }
    ]
  },
  {
    id: 'rendering',
    title: 'Rendering and Physics',
    summary: 'The renderer projects living tissue into a 3D mesh and relaxes it with XPBD or graph physics.',
    tags: ['rendering', 'physics', 'xpbd'],
    blocks: [
      {
        type: 'p',
        text: 'The active renderer path uses GPU XPBD when available. It receives graph nodes, links, and triangle indices from the biological worker, preserves existing positions where possible, places new vertices near local tissue, and relaxes the mesh without changing biology.'
      },
      {
        type: 'list',
        items: [
          'GPU XPBD Worker means WebGPU physics is running inside a worker.',
          'GPU XPBD Main means the same WebGPU solver is running on the window thread.',
          'GPU XPBD unavailable means the configured GPU path could not start.',
          'CPU XPBD and graph CPU/GPU modes are diagnostic or alternate configured paths.'
        ]
      },
      {
        type: 'note',
        text: 'Physics affects the rendered shape, not the DNA. Regrowth under the same genotype and context still follows the biological simulation path.'
      }
    ]
  },
  {
    id: 'reproduction',
    title: 'Pollen and Seeds',
    summary: 'Reproductive projections are simulation artifacts derived from descriptors, topology, VM phase, and chemistry.',
    tags: ['seeds', 'pollen', 'breeding'],
    blocks: [
      {
        type: 'p',
        text: 'Cells project bloom strength, reproductive potential, pollen emission, and receptivity from their current state. Pollen is emitted as chemical mass leaving cells. Seeds are flower-level artifacts that store mutated genotype hex plus condensed chemistry.'
      },
      {
        type: 'list',
        items: [
          'Pollen particles are visible render layers with simulation-owned payloads.',
          'Seed variation uses deterministic drivers from flower identity, producing cell state, phase projection, and chemical descriptors.',
          'Seed and pollen systems are separate from marketplace minting; they model biological reproduction inside the simulation.'
        ]
      }
    ]
  },
  {
    id: 'evolution',
    title: 'Evolution Monitor',
    summary: 'The Evolution tab monitors background candidate search and previews generated champions without changing the lab lineage.',
    tags: ['evolution', 'evaluator', 'champions'],
    blocks: [
      {
        type: 'p',
        text: 'The evaluator grows genotype and chemistry-context pairs headlessly, scores them, and checkpoints status plus best candidates into static JSON files. The tab can monitor these files on static hosting.'
      },
      {
        type: 'list',
        items: [
          'Run, Pause, and Stop controls work only in local Vite development where the middleware is available.',
          'Current is the selected champion; Evaluating is the transient child currently being tested.',
          'Candidate identity includes genotype and evolved context, so previews stay stable across unrelated status updates.',
          'Selecting a row changes only the read-only Evolution preview, not the active lab genotype.'
        ]
      }
    ]
  },
  {
    id: 'market-social',
    title: 'Market, TON, and Social',
    summary: 'Flowercraft connects DNA persistence, leaderboard data, referrals, and marketplace surfaces around the simulation.',
    tags: ['market', 'ton', 'social'],
    blocks: [
      {
        type: 'p',
        text: 'Minting serializes the active genotype into DNA hex and sends it through TonConnect to the configured TON DNA storage contract. The marketplace and social tabs expose the surrounding economy and progression surfaces.'
      },
      {
        type: 'list',
        items: [
          'Telegram initData is used by backend sync when available.',
          'Leaderboard data is fetched from the backend with static/dev fallbacks.',
          'Referral and progress stats live outside the biological simulation.',
          'Contract readiness and wallet failures are surfaced in the UI instead of silently failing.'
        ]
      }
    ]
  },
  {
    id: 'diagnostics',
    title: 'Diagnostics',
    summary: 'The project includes command-line diagnostics for core invariants, projection audits, chemistry profiling, and evaluator runs.',
    tags: ['diagnostics', 'testing', 'advanced'],
    blocks: [
      {
        type: 'list',
        items: [
          'npm run test:core checks deterministic simulation contracts and XPBD source guards.',
          'npm run evaluate:topology runs the open-ended background evolution search.',
          'npm run profile:chemistry measures chemistry and growth hot paths.',
          'npm run audit:projections checks chemistry, descriptors, GeneVM effects, topology, and renderer projection interfaces.'
        ]
      },
      {
        type: 'note',
        text: 'Diagnostics are mainly for advanced users and maintainers. They help explain why a flower behaves the way it does, but normal play happens through the tabs.'
      }
    ]
  },
  {
    id: 'glossary',
    title: 'Glossary',
    summary: 'Short definitions for common Flowercraft terms.',
    tags: ['glossary', 'reference'],
    blocks: [
      {
        type: 'table',
        columns: ['Term', 'Meaning'],
        rows: [
          ['Cell descriptor', 'Eight-byte summary of a cell structural, metabolic, transport, visual, and mass state.'],
          ['Context source', 'Serialized molecule field used to maintain the outer chemical environment.'],
          ['Expression address', 'Deterministic address that selects which gene a cell executes for a tick.'],
          ['Genotype hex', 'Portable encoded DNA payload, currently using the fc01 self-describing format.'],
          ['Hypergraph', 'Topology structure that stores tissue vertices and surface relationships.'],
          ['Root frame', 'Initial seed frame used to anchor and orient closed-surface growth.'],
          ['Staged fitness', 'Evaluator score family that combines viability, body plan, pattern, and chemistry goals.'],
          ['Topology debris', 'Detached rendered graph components not connected to the root component.']
        ]
      }
    ]
  }
]
