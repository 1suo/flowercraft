# Biological Simulation Engine (`src/flower/`)

## From genome to visible tissue

1. `genotype.js` serializes nucleotide sequences as `hg01`. Founder labels do not select organ templates. `genevm.js` compiles cis-regulatory promoter/repressor arrays, four 4D molecular receptor lobes, and register-machine bytecode (`AA..GG`) with bounded conditional jumps and feedback loops (`MAX_VM_LOOPS = 8`) without `cellAge` or `cell.id` oscillators.
2. `contextChemistry.js` samples a conserved 32-site inventory and connects compatible sites within valence limits (`BABYLON_AQUEDUCT_PRESETS`: `Highland Spring`, `Limestone Well`, `Sunlit Cistern`, `Deep Conduit`). In `chemical.js`, codes `256–511` encode valence, affinity, and covalent radius in `2/4/2` bits with disjoint 2-letter symbols (`Aa`-style `PSEUDO_HEADS × PSEUDO_TAILS`); lower legacy codes remain readable.
3. Each molecule computes an intrinsic graph potential energy $E(G)$ from bond spans, electronegativity contrast, bond-order storage, open radicals, and ring strain, so every reaction pathway (`condense`, `cyclize`, `chelate`/metathesis exchange, `cleave`/ring-opening) conserves exact state-function thermodynamics $\Delta E = \sum E_{\text{reactants}} - \sum E_{\text{products}}$ alongside atom counts, formal charge, and valence limits. Optical traits (`rgb`, `chromophore`, `photosynthetic`, `luminescence`) derive from a symmetric tight-binding frontier-orbital Hamiltonian integrated through Kubelka-Munk reflectance under CIE 1931 D65.
4. `cell.js` weights uptake and substrate catalysis against the active gene's compiled receptor pockets, maintains a rotated 3D tangent-plane polarity vector across divisions, and projects intracellular chromophores via log-scaled optical depth. `flower.js` senses strictly local acropetal morphogen decay, 1-hop neighbor lateral contrast, and outward surface normals (no global `maxHop` oracle), shares reservoir uptake proportionally across root-coupled cells, and coordinates vascular transport and lateral-inhibited division.
5. `hypergraph.js` stores cells as vertices and tissue as outward-oriented triangles ($\chi = V - E + F = 2$), supporting `tip-extrude`, `ridge-split`, `petal-fan`, and three-cell `extendPatch` elongation.
6. `physicsXPBD.js` relaxes coordinates to zero-jitter static equilibrium using polarity-aligned directional edge rest lengths, frustration-free hinge spans, continuous phototropism vs tissue weight, and parcel cliff/wall boundaries (`tileHalf`, `openDropMask`, `wallMask`).

## Selection and verification

`phenotypeSelection.js` evaluates offspring for viability and farthest-point phenotypic diversity (`screenDiverseMutationBatch`). Run `npm run test:core` for invariants and `npm run test:mvp` for chemistry, thermodynamics, manifold, and snapshot regressions.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../data/README.md`](../data/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
