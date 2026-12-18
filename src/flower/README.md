# Biological Simulation Engine (`src/flower/`)

## From genome to visible tissue

1. `genotype.js` serializes nucleotide sequences as hg01. Founder labels do not select organ templates. `genevm.js` evaluates regulated programs against local signals.
2. `contextChemistry.js` samples a seeded inventory and connects compatible sites within valence limits. In `chemical.js`, codes 256–511 encode valence, affinity and radius in 2/4/2 bits. Lower legacy codes remain readable. Graph signatures group equivalent products and bond neighborhoods determine optical absorption.
3. `cell.js` uses the previous primary gene to bias uptake. Local substrates participate in reactions and pigment amounts determine cell appearance. `flower.js` coordinates transport and division.
4. `hypergraph.js` stores cells as vertices and tissue as oriented triangles. When all three cells of an eligible tip face divide, extendPatch adds three vertices, nine edges and six faces. Other divisions can still edit individual sites.
5. `physicsXPBD.js` positions daughters and relaxes the surface with directional edge targets and triangle constraints. Flower.toRenderBuffers emits these faces with solved positions and cell colors. Inspect a face in Lab to trace the nearest vertex back to its inventory.

## Selection and verification

`phenotypeSelection.js` evaluates offspring for viability and diversity. Run `npm run test:core` for invariants and `npm run test:mvp` for chemistry, mesh and snapshot regressions.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../data/README.md`](../data/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
