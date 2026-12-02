export const guideTitle = 'Field Guide'

export const guideHighlights = [
  {
    label: 'Chemistry',
    value: 'Conserved 64-atom mass-action pools (`fc-context-3`) feed growth, Beer-Lambert chromophore optics, reactions, pollen, and seeds.'
  },
  {
    label: 'Ontogenesis',
    value: 'Cis-regulatory promoters, epigenetic cell memory, and anisotropic/curvature XPBD physics unfold each flower from DNA and environment.'
  },
  {
    label: 'Breeding & Garden',
    value: '2-parent cross-pollination, stride/trait-locked diversity screening, non-destructive Vault pauses, and pre-mint banked pollen shape your lineage.'
  }
]

export const guideSections = [
  {
    id: 'application',
    title: 'Application Map',
    summary: 'How each surface fits together from Lab experimentation to Garden yield and TON minting.',
    tags: ['app', 'workflow'],
    blocks: [
      {
        type: 'p',
        text: 'Edenica is a living morphogenesis lab. Every flower is an execution of self-describing DNA (`fc01`) inside a conserved molecular medium (`fc-context-3`). You grow specimens in the Lab, breed or cross-pollinate new generations, cultivate them passively in the Garden, and mint chosen compositions to TON.'
      },
      {
        type: 'steps',
        items: [
          ['Lab', 'Grow the active specimen, inspect its Lineage Vault tree, edit or switch chemical contexts, cross-pollinate with a partner, and pick offspring from the 8-candidate diversity tray.'],
          ['Garden', 'Place grown flowers in hanging cells for passive minute-by-minute growth, harvest seeds and pollen, pause specimens back to the Vault without losing progress, or mint to unlock banked pollen.'],
          ['Chain & Market', 'Browse on-chain DNA lineages, list or buy TON DNA ownership, and bid on app-coin lineage access auctions.'],
          ['Hive', 'Track Pollen League rankings, complete Daily Botanical Quests (resetting 00:00 UTC) and Launch Milestones, share invites, read notifications, and open this Field Guide.']
        ]
      },
      {
        type: 'note',
        text: 'Custom Periodic Table & Sandbox chemistry editing requires an active Edenica License (1,000 Telegram Stars or qualified referrals). Offspring environment mutation remains open to every grower.'
      }
    ]
  },
  {
    id: 'chemical-model',
    title: 'Conserved 64-Atom Chemistry',
    summary: 'Contexts are conserved atom-counted molecular pools (`fc-context-3`), not arbitrary stat sliders.',
    tags: ['chemistry', 'mass-action', 'fc-context-3'],
    blocks: [
      {
        type: 'p',
        text: 'Every molecule is a real graph of atoms (valence, electronegativity, radius, formal charge) connected by single, double, or triple bonds. Under `fc-context-3` (`atom-count-v1`), an environment pot holds at most 64 total atom-units across its species. When variants mutate or edit chemistry, quantities and feedstock species rebalance within that 64-atom conservation cap.'
      },
      {
        type: 'p',
        text: 'Cells absorb molecules from their local exterior reservoir, run mass-conserving transitions internally, exchange selected carriers with neighbor cells, convert molecular stock into structural mass when tissue grows, and emit mobile carrier packets as pollen.'
      },
      {
        type: 'steps',
        items: [
          ['Conserved Reactions', 'Enzymatic GeneVM actions bias real graph transitions among molecules already present: bond formation, bond breaking, synthesis, exchange, fragmentation, and charge transfer.'],
          ['Structural & Carrier Axes', 'Bond density, molecular mass, ring/branch motifs, charge separation, and polarity determine whether a species acts as rigid tissue stock, mobile solvent carrier, energetic reagent, or chromophore pigment.'],
          ['Motif & Ecology Fingerprints', 'Cells summarize their chemical state into formal motif spectra and an 8-byte biological descriptor (stiffness, fluidity, reactivity, energy, transfer, permeability, stability, mass).']
        ]
      },
      {
        type: 'note',
        text: 'If identical DNA produces a completely different silhouette or palette in two lineages, compare their chemical contexts: chemistry gates both gene expression and available building stock.'
      }
    ]
  },
  {
    id: 'ontogenesis-model',
    title: 'Cis-Regulatory Ontogenesis & XPBD',
    summary: 'Tissue unfolds through promoter competition, epigenetic cell memory, and anisotropic/curvature XPBD physics.',
    tags: ['ontogenesis', 'epigenetics', 'xpbd'],
    blocks: [
      {
        type: 'p',
        text: 'Edenica does not hardcode organs. Every cell maintains an internal molecular pool and epigenetic memory across divisions. At each step, genes compete via sequence-compiled cis-regulatory promoters and inhibitors against the cell’s current chemical, topological, and developmental state.'
      },
      {
        type: 'steps',
        items: [
          ['1. Absorption & Maintenance', 'The outer `fc-context-3` pool replenishes or fluxes according to context mode (`autoinject`, `endless`, `manual`), and cells sample their local boundary reservoir.'],
          ['2. Cis-Regulatory Selection', 'Each gene compiles a 12-dimensional promoter target, an inhibitor target, and four 8-dimensional receptor lobes. The winning gene matches the cell’s local field and epigenetic memory.'],
          ['3. GeneVM & Epigenetic Memory', 'The expressed gene runs its two-letter opcode program using receptor sensing (`GC`), conserved catalytic bias (`GA`), and growth triggers (`GG`), updating the cell’s persistent regulatory state.'],
          ['4. Tissue Rewrite', 'Valid `GG` requests rewrite the surface hypergraph (seeding, extruding, splitting, stitching, or flipping local patches) only when local topology rules and molecular mass can pay for the new tissue.'],
          ['5. Anisotropic & Curvature XPBD', 'Position-Based Dynamics relaxes edge lengths, triangle areas, anisotropic directional stretch, and dihedral curvature hinges while preserving enclosed volume and avoiding self-collision.']
        ]
      },
      {
        type: 'note',
        text: 'DNA proposes, conserved chemistry pays the mass bill, hypergraph rules validate local neighborhoods, and XPBD shapes the 3D tissue.'
      }
    ]
  },
  {
    id: 'chromophore-optics',
    title: 'Beer-Lambert Chromophore Optics',
    summary: 'Flower color and translucency emerge from 31-band visible-spectrum reflectance, not fixed RGB channels.',
    tags: ['color', 'optics', 'spectrum'],
    blocks: [
      {
        type: 'p',
        text: 'Cell coloration is computed physically from the molecules inside each cell rather than mapping fixed stats to red, green, or blue. Molecular graph conjugated/electronic features project absorption and scattering coefficients across 31 visible wavelengths (400–700 nm).'
      },
      {
        type: 'steps',
        items: [
          ['Beer-Lambert Optical Depth', 'Internal chemical concentration and tissue thickness modulate optical absorption depth—denser, chromophore-rich cells deepen into saturated hues while thin, low-stock tissue remains pale or translucent.'],
          ['CIE D65 Spectral Conversion', 'Reflected spectral curves are integrated against CIE 1931 color-matching functions under D65 daylight illumination and converted to linear RGB for the WebGL surface shader.'],
          ['Structural Materiality', 'High-stiffness, high-mass tissue writes depth and occludes behind-tissue facets cleanly, while sparse open tissue stays delicately translucent.']
        ]
      }
    ]
  },
  {
    id: 'breeding-selection',
    title: 'Cross-Pollination & Diversity Screening',
    summary: 'Combine two parents, control mutation stride, lock traits, and choose from 8 screened offspring.',
    tags: ['breeding', 'cross-pollination', 'selection'],
    blocks: [
      {
        type: 'p',
        text: 'Evolution in the Lab pairs human aesthetic choice with automated diversity screening. Before opening the 3×3 selection tray (parent in the center, 8 offspring around it), you can tune how far the search jumps and which traits stay anchored.'
      },
      {
        type: 'steps',
        items: [
          ['2-Parent Cross-Pollination (×)', 'Pick a Parent B from your Lineage Vault before or during selection. Offspring recombine genes from Parent A and Parent B via homologous `Genotype.crossover` before mutation, recording both parents in lineage ancestry.'],
          ['Stride (Refine · Explore · Wild)', '`Refine` makes subtle local tweaks around the parent, `Explore` balances novelty and viability, and `Wild` pushes larger structural/regulatory jumps.'],
          ['Trait Pins (Lock Shape · Lock Color)', 'Pin Shape to bias diversity screening toward candidates preserving the parent silhouette, or pin Color to explore new forms within a similar Beer-Lambert palette.'],
          ['Mutate Environment', 'When enabled, each of the 8 offspring tests a deterministic `fc-context-3` variant strictly bounded to <= 64 atoms; only the candidate you tap commits its new context.']
        ]
      },
      {
        type: 'note',
        text: 'Each accepted tile consumes one daily seed and immediately becomes the new parent for the next batch while seeds remain.'
      }
    ]
  },
  {
    id: 'garden-economy',
    title: 'Garden Pause, Banked Pollen & Quests',
    summary: 'Passive growth, non-destructive slot pausing, pre-mint pollen banking, and daily quests.',
    tags: ['garden', 'pollen', 'quests', 'ton'],
    blocks: [
      {
        type: 'steps',
        items: [
          ['Pause / Store in Vault', 'Pausing a placed Garden flower clears its slot without resetting its grown age or pending seeds—your specimen stays safe in the Vault for later re-placement. Reset / Prune, by contrast, resets Garden growth and uncollected output back to age 0.'],
          ['Pre-Mint Banked Pollen (/ 250)', 'Unminted flowers in the Garden accrue 50% of their generated pollen into your Banked Pollen reserve (up to 250). Minting or attaching that composition on TON unlocks banked yield into Spendable Pollen for Pollen League rankings.'],
          ['Daily Botanical Quests', 'Three recurring botanical quests (growth cells cultivated, generations bred, Garden harvests) reset daily at 00:00 UTC in Hive → Tasks alongside the one-time Launch Milestones.'],
          ['Biological Seeds', 'Garden seeds restore spent daily mutation seeds up to your daily cap, with excess kept safely on the flower for later harvest.']
        ]
      }
    ]
  },
  {
    id: 'glossary',
    title: 'Glossary',
    summary: 'Compact reference for Edenica V2 terms.',
    tags: ['reference'],
    blocks: [
      {
        type: 'table',
        columns: ['Term', 'Meaning'],
        rows: [
          ['fc01', 'Self-describing variable-length DNA hex encoding stored locally and on TON (<= 16,000 bytes).'],
          ['fc-context-3', 'Conserved chemical context contract enforcing atom-count conservation (<= 64 total atom-units).'],
          ['Cis-Regulatory Promoter', 'Sequence-derived 12D target + 4 receptor lobes that compete for gene expression inside each cell.'],
          ['XPBD', 'Extended Position-Based Dynamics solver relaxing edges, areas, anisotropy, and curvature hinges.'],
          ['Cross-Pollinate (×)', 'Homologous gene crossover between Parent A and a chosen Parent B from the Lineage Vault.'],
          ['Banked Pollen', '50% yield accrued by unminted Garden flowers (cap 250), unlocked to Spendable Pollen upon TON Mint / Attach.'],
          ['Debris', 'Detached cell components not connected to root cell 0.']
        ]
      }
    ]
  }
]
