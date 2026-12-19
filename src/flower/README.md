# Biological Simulation Engine (`src/flower/`)

## Tissue pressure and idle computation

Turgor is the sum of quantity times mobility divided by that sum plus structural mass. Empty cells have zero pressure. Uptake, reactions, transport and division change the inventory. Older saves can still load because the obsolete moisture field is ignored.

The 30,000 vertex ceiling fits the 16-bit index buffers. CPU growth and idle relaxation scan pairs directly up to 96 vertices. Larger specimens keep a Verlet contact list of non-adjacent pairs within 1.5× the separation radius, built with a spatial hash and rebuilt only after topology changes or once any vertex moves half the skin. This does not detect every triangle intersection. Before vertex and edge-span collision, `_cullEnvironmentBoxes()` keeps only architectural boxes overlapping the live tissue bounds (plus 0.3 margin) in their original order, and skips collision entirely when every vertex is inside the safe crown cylinder.

`PhysicsXPBD.relax(dt, accelerator, { maxSteps = 2, sleepSpeed = 5e-5·L })` never catches up a backlog: slow frames run at most `maxSteps` 60 Hz steps. Separation runs on alternate idle steps at double strength. When the peak per-step vertex speed stays below `sleepSpeed` for 45 steps, the solver sleeps (`sleeping`, `relax` returns false) until the reference pose (growth), `solveVersion` (sync, feeding, colliders) or imported coordinates change; `wake()` forces it. The GPU path reports per-step speed through `_trackMotion`. The weeping load blends its arching (inside) and trailing (outside) forms across `RIM_BAND` (0.06) around the rim, mirrored in `idleWorker.js`; a hard switch there made rim vertices chatter forever and prevented settling.

Care and Lab pass idleCompute.js to PhysicsXPBD.relax. At 512 vertices the view starts idleWorker.js and continues CPU steps while compiling. Hardware WebGPU performs prediction, grid insertion and Jacobi projection. The worker keeps buffers between updates, returning one pose at a time. Growth or feeding changes solveVersion, invalidating pending results. Device failure falls back to CPU. The terrace overview stays on CPU. See the [browser comparison](../../scripts/idle-gpu.html).

Flower.offerCompound offers a finite copy of one context compound through normal membrane uptake with the complete competitor set. It returns the accepted amount without advancing age or changing the spring.

## From genome to visible tissue

1. `genotype.js` serializes nucleotide sequences as hg01. Founder labels do not select organ templates. `genevm.js` evaluates regulated programs against local signals.
2. `contextChemistry.js` samples a seeded inventory and connects compatible sites within valence limits. In `chemical.js`, codes 256–511 encode valence, affinity and radius in 2/4/2 bits. Lower legacy codes remain readable. Graph signatures group equivalent products and bond neighborhoods determine optical absorption.
3. `cell.js` uses the previous primary gene to bias uptake. Local substrates participate in reactions and pigment amounts determine cell appearance. `flower.js` coordinates transport and division.
4. `hypergraph.js` stores cells as vertices and tissue as oriented triangles with incremental integer half-edge and neighbor updates and revision-cached root hop distances. When all three cells of an eligible tip face divide, extendPatch adds three vertices, nine edges and six faces. Other divisions can still edit individual sites.
5. `physicsXPBD.js` positions daughters and relaxes the surface with directional edge targets, CSR vertex adjacency, and triangle constraints. Flower.toRenderBuffers emits these faces from per-vertex solved positions and cached cell colors, while `toSnapshot` deduplicates cell chemicals into a specimen molecule table (and `fromSnapshot` accepts both indexed and legacy inline cell records). Inspect a face in Lab to trace the nearest vertex back to its inventory.

## Local chemistry and division

Repressed cells run no gene program. Before expression the membrane has no promoter preference. Reaction energy is the change in total binding strength across all reactants and products, using bond order, site affinity and radius. Saturated molecules can exchange terminal sites without changing valence.

The solver uses a 0.08 reference edge. `Flower.grow()` preserves quadratic apical dominance (`0.18 + apexSignal ** 2`) so meristematic shoot tips extrude distinct branches, stems, and vines, while `seedNewVertex` extrudes along the oriented local face normal (`outY += tropismBias * normalLength * 0.65`) clamped against architectural colliders. Flower.tickIdlePhysics integrates damped vertex motion at 60 Hz with edge, hinge, non-neighbor separation, planter rim and `setEnvironmentColliders` architectural AABB constraints. Both CPU (`physicsXPBD.js`, 2-pass edge projection with `iter % 2` branch separation and age-lignified `invMass` during `step()`, barycentric `(1-t, t)` edge-span AABB pushout, anchor-aware anti-tunneling `_clampPointToEnvironment`, and `relax()` tropism creep `* 13` with `.12` projection strength (`.085` Jacobi on WebGPU), `.46/.72/1.45` restoring spring, `.16` overdamped velocity carry, realizable dihedral targets (`0.08 + curve * 0.28`), and clamped `_bendHinges` kicks) and WebGPU (`idleCompute.js` / `idleWorker.js`, uniform `Env` box buffer, `packTissue` bounded to `edgeCount`/`hingeCount`) apply continuous downward gravity + cantilever overhang load (`grav = 0.09 + 0.14 * (1 - turg) + 0.11 * r`) smoothly blended across `trop = 0` against upright hydraulic phototropic lift (`(0.42 + max(0, trop) * 0.96) * (0.40 + 0.60 * turg)`) plus gentle radial crown spreading so stems stay steady on growth steps, relax visibly between divisions, and drape over stone edges without flattening or slicing across corners (`needsEnvironmentSettle()` detects legacy saves that require post-hydration collision settling). During idle motion the restoring force increases with squared strain to limit deflection. Existing vertex slots carry their live displacement into the next growth step and newly divided daughter slots inherit adjacent parent displacement immediately (including sub-60 Hz display ticks) so budding never snaps back. Saves and subsequent growth use the reference pose to keep development independent of frame rate. Growth solves gently anchor vertices that existed before the step (`step(..., { anchorCount })`, `GROWTH_ANCHOR` 0.14 decaying linearly to 0 by the final iterations), so divisions settle smoothly without locking up relaxation. `snapshotPreviousPositions()` starts the next unfolding from the pose the view last drew (`displayProgress`), and each idle step shifts `prevPx` by the live motion (`_carryUnfoldStart`), so live relaxation shows at full speed and only the growth change is interpolated. Snapshots store the reference as `coordinates` plus the relaxed live pose as `pose` and `settled`; `fromSnapshot` resumes that pose via `restoreLivePose` (asleep if settled), and hydration discards it (`discardLivePose`) before re-settling legacy saves that penetrate colliders.


A compiled promoter and a registered molecule share a cached binding score. Each cell projects its concentration-weighted binding profile into four channels. GeneVM compares these with promoter and repressor fields before selecting the two active programs. Rigidity is weighted by local quantity.

Uptake and membrane transfer debit only accepted amounts. Imports reserve two species slots for reactions. Reaction batches check product capacity before withdrawal, including repeated products and direct export to a bounded exudate buffer. Light contributes through photosynthesis. Division pays once per source cell and splits remaining energy and structural mass across daughters. Trace chemicals below the split threshold stay with the parent. Lateral competition uses post-transport neighbor energies.

## Selection and verification

`phenotypeSelection.js` evaluates offspring for viability and diversity. Run `npm run test:core` for invariants and `npm run test:mvp` for chemistry, mesh and snapshot regressions.

## Related Components
- [`../world/README.md`](../world/README.md)
- [`../data/README.md`](../data/README.md)
- [`../store/README.md`](../store/README.md)
- [`../components/README.md`](../components/README.md)
