# Topology Evolution Analysis (CODE Level)

## Scope
This directory interprets a relaxed triangular surface for `scripts/evaluate-topology.mjs`. It owns surface validation, Reeb/merge-tree region extraction, topology-reference generation and fitting, archive niches, and live overlay payloads. Genotype mutation and biological growth remain outside this component.

## Files
- `mesh-analysis.mjs`: Builds indexed surface adjacency, validates manifold/winding/Euler contracts, extracts the root-geodesic contour merge tree, materializes disjoint hierarchical regions, maps attachment loops, and emits canonical face signatures.
- `primitive-library.mjs`: Generates geometric diagnostic families and recursive topology fixtures, performs density-only triangle subdivision, and builds clean triangle-first density-matched cap, tube, closed-shell, and punctured-junction references.
- `primitive-fit.mjs`: Fits topology contracts and combinatorial cleanliness, keeps geometric/symmetry/repetition measures diagnostic, creates compact reference payloads, and emits topology-only quality/niches.
- `map-elites.mjs`: Owns verified elites, topology niche keys, parent sampling, deterministic configuration hashes, and atomic checkpoints.

## Analysis Flow
1. Require one root-connected orientable closed triangular 2-manifold with Euler characteristic `2`. Full verification may additionally reject nonlocal intersections.
2. Use root geodesic as the scalar function. Birth age/generation only break equal-distance branch ties.
3. Sweep superlevel components across at most `48` contours. Persistence, face support, and area support remove shallow critical-point noise.
4. Detect structural merge attachments and optional two-sided narrow bands. Structural cuts are offset by at least three contour shells so sibling loops do not share critical vertices.
5. Select compatible laminar cuts. Their set-containment relation becomes a rooted region tree; regions are the non-overlapping face differences between each cut and its children.
6. Map every tree edge to one stable boundary `loopKey` occurring exactly once on the parent outlet and once on the child inlet. A valid region has connected manifold links, coherent winding, genus `0`, Euler characteristic `2 - boundaryLoops`, and no unresolved persistent tips.
7. Classify by topology only: `closed-shell` (`0/0`), `root-junction` (`0/n`), `terminal-cap` (`1/0`), `tube-segment` (`1/1`), or `branched-tube` (`1/n`).
8. Score exact contract residual plus combinatorial defect dispersion. Negative valence defects may occupy a bounded number of singular vertices determined by the family/branch degree; additional distributed defects lower fit. Uniform triangle subdivision preserves this measure. Face count, physical scale, bending angles, geometric family, symmetry, repetition, convergence, and interface shape do not affect fitness.
9. Promotion requires accepted topology over `8%` of area. Archive admission requires `35%` accepted area and topology canonicality `>= 0.20`. Niches are body family / terminal family / terminal count / tree depth / maximum branch degree.

For the current globally genus-zero surface contract, the rooted merge tree is the tree-valued Reeb descriptor needed by the evaluator. A future surface contract allowing handles must replace it with a full cyclic Reeb graph; handles are currently rejected rather than encoded. See [Biasotti et al., *Reeb graphs for shape analysis and applications*](https://doi.org/10.1016/j.tcs.2007.10.018).

## Reference Payload
Each final region gets an independently triangulated canonical reference. A tetrahedral, octahedral, or icosahedral seed is refined to the target triangle density by conforming longest-edge bisection: splitting an edge replaces both incident triangles, so no UV rings or logical quads exist. Removing mutually disjoint triangular vertex stars creates one boundary per tree attachment; two-boundary references are stretched into tube form without changing connectivity. Sampling follows the detected part's triangle count and source boundary-loop counts; references are not made by attaching collars to a low-poly shell or by re-embedding the candidate's dirty connectivity. The compact payload declares `triangle-first` / `longest-edge-bisection`, reports reference/source density, and retains each opening's role, tree edge id, loop key, source loop count, and canonical direction.

`overlay.facePartIds` follows lexicographically sorted canonical face triples. `overlay.treeEdges` maps parent/child part indexes through the shared loop's stable vertex ids. `FlowerRenderer` validates the face count and `overlay.topologySignature` before applying colors or drawing center-to-loop-to-center tree segments. Region ancestry never implies overlapping faces.

## Verification
Run `npm run test:evolution-primitives` after changing topology thresholds, critical-point simplification, tree mapping, reference generation, fit residuals, niche keys, or overlay ordering.
