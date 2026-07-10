export const guideTitle = 'Field Guide'

export const guideHighlights = [
  {
    label: 'Chemistry',
    value: 'Molecules are graph-shaped media that feed growth, color, transfer, reactions, pollen, and seeds.'
  },
  {
    label: 'Ontogenesis',
    value: 'Flowers unfold from DNA plus environment through local cell decisions, not fixed templates.'
  },
  {
    label: 'Evolution',
    value: 'Mutation and background search explore genotype/context pairs, then users decide what enters a lineage.'
  }
]

export const guideSections = [
  {
    id: 'application',
    title: 'Application Map',
    summary: 'What each tab is for and how a serious user moves through the app.',
    tags: ['app', 'workflow'],
    blocks: [
      {
        type: 'p',
        text: 'Flowercraft is a lab for cultivating digital organisms. The main object is not just a pretty mesh: it is a living run of DNA inside a chemical environment. A useful session usually loops through observe, change environment, regrow, mutate, compare, keep, and optionally mint.'
      },
      {
        type: 'steps',
        items: [
          ['Lab', 'Grow and compare flowers. This is where lineages are made: regrow the current DNA, mutate into a draft, keep strong drafts, discard weak ones, and mint the active generation.'],
          ['Chemistry', 'Design or save molecule graphs. These become environmental contexts that can make the same DNA express different bodies, colors, and reproductive behavior.'],
          ['Evolution', 'Watch the background search. It tests genotype/context pairs and ranks candidates, but it does not automatically overwrite your Lab lineage.'],
          ['Guide', 'Read the model behind what you are seeing, with a focus on user-facing mechanics rather than source code.'],
          ['Market and Social', 'Use DNA persistence, leaderboard, referral, and economy surfaces around the simulation. These systems do not change the biological rules themselves.']
        ]
      },
      {
        type: 'note',
        text: 'Telegram Mini App constraint: the guide is designed as a one-column phone surface first. The standalone hosted version uses the same content, but it should still feel natural on a narrow viewport.'
      }
    ]
  },
  {
    id: 'chemical-model',
    title: 'Chemical Model',
    summary: 'Chemicals are graph molecules with behavioral axes, not named potions or flat stats.',
    tags: ['chemistry', 'molecules', 'environment'],
    blocks: [
      {
        type: 'p',
        text: 'Every molecule is a small topology: atoms as nodes, bonds as edges, and derived properties from that structure. The simulation cares about shape, mass, connectivity, polarity, reactivity, stiffness, and stability. A molecule can be a solvent-like carrier, an inert structural filler, a volatile fuel, a reactive catalyst, or something stranger depending on those axes.'
      },
      {
        type: 'p',
        text: 'The outer environment is a molecule pool around the flower. Cells absorb from it, store bounded internal chemistry, react internally, transfer selected molecules to neighbors, and emit some material as pollen. The environment is therefore not a cosmetic color palette. It is the medium that determines what the DNA can afford to do.'
      },
      {
        type: 'steps',
        items: [
          ['Reactivity', 'How strongly the molecule tends to participate in reactions. High reactivity can drive transformation, energy-like behavior, or instability.'],
          ['Stiffness', 'How structure-like the molecule is. Stiffer chemistry tends to support mass, materiality, opacity, and tissue-building potential.'],
          ['Polarity', 'How field-like or solvent-like the molecule is. Polarity influences transport, permeability, and whether chemistry can move through the organism.'],
          ['Mass and topology', 'Large or connected molecules can become material resources, carriers, or blockers depending on the rest of their descriptor.']
        ]
      },
      {
        type: 'table',
        columns: ['Class', 'How to read it'],
        rows: [
          ['VAYU', 'Inert, light, low-field chemistry. Good mental model: gas-like filler or passive medium.'],
          ['AMBU', 'Solvent-like chemistry. Often useful when you want transport and absorption rather than hard structure.'],
          ['KATIN', 'Inert structural chemistry. Think passive material mass, stiffness, and low reaction pressure.'],
          ['KACHA', 'Crystal-like structure with field strength. Useful mental model: ordered material or rigid carrier.'],
          ['DAHAN', 'Reactive, mobile fuel. Can energize change but may be hard to stabilize.'],
          ['RASA', 'Reactive polar reagent. Good mental model: catalyst, enzyme, acid/base-like driver.'],
          ['VAJRA', 'High-energy rigid chemistry. Powerful but unstable; can push dramatic state changes.'],
          ['LAVANA', 'Reactive polar solid/salt. Dense, active, field-heavy chemistry that can shape transport and reaction roles.']
        ]
      },
      {
        type: 'note',
        text: 'When two flowers with the same DNA look different, first suspect the environment. Context changes the descriptor states that select genes and gate growth.'
      }
    ]
  },
  {
    id: 'ontogenesis-model',
    title: 'Ontogenesis Model',
    summary: 'A flower develops through local cell state, gene expression, chemistry, and tissue rewrites.',
    tags: ['ontogenesis', 'growth', 'cells'],
    blocks: [
      {
        type: 'p',
        text: 'Ontogenesis is the unfolding process from seed-like initial state to grown organism. Flowercraft does not map gene 1 to petal 1. Instead, each cell projects a local chemical field and tissue neighborhood, matches that field against gene promoters, runs the best-matching gene, catalyzes chemistry, and may request a structural rewrite.'
      },
      {
        type: 'steps',
        items: [
          ['1. Environment maintenance', 'The outer pool is refilled, held endless, or allowed to deplete depending on context mode.'],
          ['2. Absorption', 'Cells take in molecules from the outer pool according to permeability, capacity, and available material.'],
          ['3. Expression', 'Each gene has a promoter compiled from its own sequence. The closest promoter to the local chemistry, topology, and generation field is expressed.'],
          ['4. Metabolism', 'GC senses one of four gene-specific chemical receptor lobes, while GA uses a lobe and VM registers to bias one conserved local reaction. Products feed back into expression.'],
          ['5. Tissue rewrite', 'GG requests a local topology change. If tissue rules accept it, actual molecular stock is converted into structural mass to pay for growth.'],
          ['6. Projection', 'The current state projects color, opacity, bloom, pollen potential, seed potential, and render geometry.']
        ]
      },
      {
        type: 'p',
        text: 'The tissue is a constrained surface. Growth can add, connect, subdivide, stitch, split, flip, or guardedly collapse local patches, but invalid neighborhoods are rejected. That is why a mutation can execute genes yet still fail to grow a large or coherent body: expression is only the request; viable tissue is the accepted result.'
      },
      {
        type: 'note',
        text: 'The most useful user interpretation is: DNA proposes, chemistry enables, local topology constrains, and the renderer shows the current organism.'
      }
    ]
  },
  {
    id: 'dna-expression',
    title: 'DNA and Expression',
    summary: 'DNA is executable developmental material. It is not a fixed visual recipe.',
    tags: ['dna', 'genes', 'expression'],
    blocks: [
      {
        type: 'p',
        text: 'A genotype is a set of genes made from two-letter opcodes. The portable DNA string uses a self-describing fc01 format, so saved or minted DNA can be decoded with each gene length intact. New random lineages use the current gene-count and gene-length settings.'
      },
      {
        type: 'steps',
        items: [
          ['Expression is chemical', 'Cells do not cycle through every gene. Sequence-derived promoters compete against the local chemistry/topology field, so the same DNA can express differently in another molecular ecology.'],
          ['Genes carry receptors', 'Every gene compiles four receptor lobes. GC reads affinity without exposing arbitrary global state; setting F makes GC read one local topology byte instead.'],
          ['Metabolism is catalytic', 'GA cannot create a named molecule. It requests one bounded bond-forming, bond-breaking, exchange, fragmentation, or charge-transfer reaction among molecules already present.'],
          ['Unexpressed genes matter later', 'A gene that never fires in one environment may become reachable under different chemistry or topology.'],
          ['Mutation has locality', 'The mutation range selects a span in flattened DNA, so you can bias edits toward a region instead of scrambling the whole genome.'],
          ['Rates mean different things', 'Gene rate controls how many genes are touched; opcode rate controls how many symbols change inside touched genes.']
        ]
      },
      {
        type: 'note',
        text: 'If mutation produces no visible improvement, it may have changed unreachable genes, created growth requests that chemistry cannot pay for, or produced topology requests that tissue constraints reject.'
      }
    ]
  },
  {
    id: 'evolution-model',
    title: 'Evolution Model',
    summary: 'Evolution exists at two levels: interactive lineage mutation and automated candidate search.',
    tags: ['evolution', 'mutation', 'selection'],
    blocks: [
      {
        type: 'p',
        text: 'In the Lab, evolution is deliberate. You mutate the active generation into a draft, compare it to the parent, and choose whether it becomes the next lineage node. This keeps authorship with the user: a draft is not real lineage until Keep.'
      },
      {
        type: 'p',
        text: 'The Evolution tab is a separate background search. It evaluates genotype/context pairs, grows them headlessly, scores them, and writes checkpoint files. Its winners can inspire the default champion data, but selecting a row in the Evolution tab is preview-only.'
      },
      {
        type: 'steps',
        items: [
          ['Candidate', 'A tested pair of DNA plus chemical context. A weak context can hide strong DNA, and strong context can rescue surprising DNA.'],
          ['Champion', 'The best current candidate under the evaluator scoring model. It is a search result, not automatically your plant.'],
          ['Children', 'Mutated candidates around the champion, archive parents, or fresh random starts. The search mixes local refinement with broader jumps.'],
          ['Fitness', 'A staged score that checks connected closed growth, broad lobed body plans, pattern organization, useful chemistry uptake, controlled reaction/transport, ecology, and robustness proxies.']
        ]
      },
      {
        type: 'note',
        text: 'User selection and automated scoring are intentionally different. The evaluator optimizes measurable proxies; the Lab lets you keep organisms for aesthetic, experimental, or strategic reasons.'
      }
    ]
  },
  {
    id: 'reproduction',
    title: 'Pollen, Seeds, and Inheritance',
    summary: 'Reproduction emerges from cell phase, chemistry, and local expression context.',
    tags: ['pollen', 'seeds', 'inheritance'],
    blocks: [
      {
        type: 'p',
        text: 'Cells project bloom strength, pollen potential, receptivity, and reproductive potential from the same state that drives growth. Pollen is not just a particle effect: it is chemical mass leaving cells as bounded packets. Seeds are flower-level artifacts containing mutated DNA plus condensed chemistry.'
      },
      {
        type: 'steps',
        items: [
          ['Pollen', 'A mobile chemical packet selected from internal chemistry by carrier-like suitability, size, mobility, signal, and reactivity band.'],
          ['Seed', 'A condensed artifact with parent/source identity, creation age, mutated genotype hex, producer descriptor, bloom score, and chemical condensate.'],
          ['Inheritance driver', 'Variation is tied to flower identity, producing cell state, phase projection, and local chemical descriptors rather than pure UI slider randomness.']
        ]
      },
      {
        type: 'note',
        text: 'Minting DNA to TON and biological seed formation are separate systems. Minting persists selected DNA; seeds model organism reproduction.'
      }
    ]
  },
  {
    id: 'reading-flower',
    title: 'How to Read a Flower',
    summary: 'Practical interpretation guide for what you see on screen.',
    tags: ['reading', 'lab', 'strategy'],
    blocks: [
      {
        type: 'steps',
        items: [
          ['Shape', 'Large coherent closed surfaces suggest growth requests are being accepted and physics can relax the tissue. Thin branches or debris suggest constrained or fragmented topology.'],
          ['Color', 'Color is metabolic projection. Red leans toward reactivity/activity, green toward transfer, and blue toward permeability/fluidity.'],
          ['Opacity', 'More visible material usually means more mass, stability, stiffness, maturity, or chemical saturation. Transparent regions can be immature or low-material tissue.'],
          ['Expression coverage', 'Coverage tells you how many genes actually ran. Low coverage does not mean the DNA is short; it means the current organism only reaches part of it.'],
          ['Context response', 'Regrow the same DNA under a new environment to test whether the genome is flexible or context-starved.']
        ]
      },
      {
        type: 'note',
        text: 'A good experiment changes one axis at a time: same DNA with new chemistry, or same chemistry with mutated DNA. Changing both makes causality harder to read.'
      }
    ]
  },
  {
    id: 'controls',
    title: 'Controls and Decisions',
    summary: 'What the main actions mean in terms of the model.',
    tags: ['controls', 'lab', 'decisions'],
    blocks: [
      {
        type: 'steps',
        items: [
          ['Grow', 'Advance the current biological simulation. It continues from the current state.'],
          ['Regrow', 'Restart the same DNA under the active environment source, useful for testing ontogenesis from step zero.'],
          ['Random chemistry', 'Replace the environmental source, then recreate the visible flower so context affects the entire run.'],
          ['Save context', 'Store useful molecule environments for later comparison or injection.'],
          ['Mutate', 'Create a draft genotype and preview its grown body without committing it.'],
          ['Keep', 'Commit the draft into the lineage.'],
          ['Discard', 'Throw away the draft and return to the parent.'],
          ['Mint', 'Serialize active DNA and submit it through the connected TON wallet.']
        ]
      }
    ]
  },
  {
    id: 'glossary',
    title: 'Glossary',
    summary: 'Compact terms for reading the app and guide.',
    tags: ['reference'],
    blocks: [
      {
        type: 'table',
        columns: ['Term', 'Meaning'],
        rows: [
          ['Context', 'The external molecule source that feeds growth.'],
          ['Descriptor', 'Eight-byte cell state summary: stiffness, fluidity, reactivity, energy, transfer, permeability, visual/stability, and mass.'],
          ['GeneVM', 'The small execution model that interprets gene opcodes in a cell state.'],
          ['Ontogenesis', 'The developmental unfolding of a flower from DNA and environment over grow steps.'],
          ['Hypergraph', 'The tissue topology that stores cells, relationships, and surface patches.'],
          ['Draft', 'A mutated preview that has not been committed into lineage.'],
          ['Champion', 'The current best evaluator candidate, separate from the Lab lineage.'],
          ['Debris', 'Detached topology components outside the root-connected organism.'],
          ['fc01', 'Current self-describing DNA hex format.']
        ]
      }
    ]
  }
]
