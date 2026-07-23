# Topology Evolution Analysis (CODE Level)

## Scope
This directory interprets a relaxed triangular surface for `scripts/evaluate-topology.mjs`. It owns surface validation, Reeb/merge-tree region extraction, topology-reference generation and fitting, archive niches, and live overlay payloads. Genotype mutation and biological growth remain outside this component.

## Files
- `mesh-analysis.mjs`: Builds indexed surface adjacency, validates manifold/winding/Euler contracts, extracts the root-geodesic contour merge tree, materializes disjoint hierarchical regions, maps attachment loops, and emits canonical face signatures.
- `primitive-library.mjs`: Generates geometric diagnostic families and recursive topology fixtures, performs density-only triangle subdivision, and builds clean triangle-first closed-shell, cap, tube, and integrated-junction references with shared boundary collars.
- `primitive-fit.mjs`: Fits topology contracts and combinatorial cleanliness, keeps geometric/symmetry/repetition measures diagnostic, creates compact reference payloads, and emits topology-only quality/niches.
- `map-elites.mjs`: Owns verified elites, topology niche keys, parent sampling, deterministic configuration hashes, and atomic checkpoints.

## Analysis Flow
1. Require one root-connected orientable closed triangular 2-manifold with Euler characteristic `2`. Full verification may additionally reject nonlocal intersections.
2. Use root geodesic as the scalar function. Birth age/generation only break equal-distance branch ties.
3. Sweep superlevel components across at most `48` contours. Persistence, face support, and area support remove shallow critical-point noise. At most `16` strongest features survive under the evaluator's `32`-part budget, and any feature lacking a supported singleton cut is removed before signatures are recomputed. At least the strongest global feature remains for a closed-shell fallback.
4. Detect structural merge attachments and optional two-sided narrow bands. Structural cuts are offset by at least three contour shells, require root-side contour expansion, and choose the strongest supported loop for each persistent-tip subset instead of the nearest arbitrary shell.
5. Select terminal cuts before nested ancestor cuts, then enforce laminar compatibility. Their set-containment relation becomes a rooted region tree; regions are the non-overlapping face differences between each cut and its children. Post-materialization pruning removes a cut if its exclusive region or the residual root falls below area support or the evaluator's density-relative `1.25%` face floor.
6. Map every tree edge to one stable boundary `loopKey` occurring exactly once on the parent outlet and once on the child inlet. A valid region has connected manifold links, coherent winding, genus `0`, Euler characteristic `2 - boundaryLoops`, and no unresolved persistent tips.
7. Classify by topology only: `closed-shell` (`0/0`), `root-junction` (`0/n`), `terminal-cap` (`1/0`), `tube-segment` (`1/1`), or `branched-tube` (`1/n`).
8. Score exact contract residual plus combinatorial defect dispersion. Negative valence defects may occupy a bounded number of singular vertices determined by the family/branch degree; additional distributed defects lower fit. Uniform triangle subdivision preserves this measure. Face count, physical scale, bending angles, geometric family, symmetry, repetition, convergence, and interface shape do not affect fitness.
9. Promotion requires accepted topology over `8%` of area. Archive admission requires `35%` accepted area and topology canonicality `>= 0.20`. Niches are body family / terminal family / terminal count / tree depth / maximum branch degree.

For the current globally genus-zero surface contract, the rooted merge tree is the tree-valued Reeb descriptor needed by the evaluator. A future surface contract allowing handles must replace it with a full cyclic Reeb graph; handles are currently rejected rather than encoded. See [Biasotti et al., *Reeb graphs for shape analysis and applications*](https://doi.org/10.1016/j.tcs.2007.10.018).

## Reference Payload
Each final region gets an independently connected clean remesh. A tetrahedral, octahedral, or icosahedral seed is refined toward the source triangle count by conforming longest-edge bisection: splitting an edge replaces both incident triangles, so the body has no UV-ring grid or logical quads. Removing mutually disjoint triangular vertex stars creates one boundary per tree attachment. Every boundary then receives one shared collar ring whose strip uses alternating triangle diagonals; the collar faces are included in the density budget. Tiny many-opening regions may exceed source density when fewer triangles cannot represent all collars cleanly.

The cut loops supply attachment roles, tree-edge mapping, and the region frame, while a graph-geodesically farthest vertex or root vertex `0` fixes the axial sign for terminal/root forms. Raw cut-loop radii and exact positions are intentionally not copied. Closed shells remain canonical; one-opening regions use a tapered cap, two-opening segments use an open tube, and multi-opening regions use an integrated junction. A local quality-monotone relaxation improves only vertices whose incident triangle minimum improves while preserving opening boundaries and canonical targets. The compact payload declares `triangle-first`, `longest-edge-bisection`, `staggered-triangle-collar`, `part-clean-remesh`, the anchor method, reference/source density, and every opening's role, tree edge id, loop key, and source loop count. Reference geometry is an inspector aid and does not enter topology fitness.

`overlay.facePartIds` follows lexicographically sorted canonical face triples. `overlay.treeEdges` maps parent/child part indexes through the shared loop's stable vertex ids. `FlowerRenderer` validates the face count and `overlay.topologySignature` before applying colors or drawing center-to-loop-to-center tree segments. Region ancestry never implies overlapping faces.

## Verification
Run `npm run test:evolution-primitives` after changing topology thresholds, critical-point simplification, tree mapping, reference generation, fit residuals, niche keys, or overlay ordering.
