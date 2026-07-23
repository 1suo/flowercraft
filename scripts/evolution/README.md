# Topology Evolution Analysis (CODE Level)

## Scope
This directory interprets a relaxed triangular surface for `scripts/evaluate-topology.mjs`. It owns surface validation, Reeb/merge-tree region extraction, topology-reference generation and fitting, archive niches, and live overlay payloads. Genotype mutation and biological growth remain outside this component.

## Files
- `mesh-analysis.mjs`: Builds indexed surface adjacency, validates manifold/winding/Euler contracts, extracts the root-geodesic contour merge tree, materializes disjoint supported regions, maps attachment loops, and emits canonical face signatures.
- `primitive-library.mjs`: Generates geometric diagnostics and recursive fixtures, builds exact-opening triangle references, and fits their independent parametric geometry.
- `primitive-fit.mjs`: Compares opening rings, canonical key vertices, graph paths, and persistent branch contracts; geometry/symmetry/repetition remain diagnostic.
- `topology-objective.mjs`: Validates, normalizes, and freezes segmentation, matching, and aggregate-fitness parameters used by the evaluator and CLI.
- `map-elites.mjs`: Owns verified elites, topology niche keys, parent sampling, deterministic configuration hashes, and atomic checkpoints.

## Analysis Flow
1. Require one root-connected orientable closed triangular 2-manifold with Euler characteristic `2`. Full verification may additionally reject nonlocal intersections.
2. Use root geodesic as the scalar function. Birth age/generation only break equal-distance branch ties.
3. Sweep superlevel components across at most `48` contours. Persistence plus face/area support removes shallow critical-point noise. The default `24`-part budget retains at most `12` strongest features; a feature lacking a supported singleton cut is removed before subtree signatures are recomputed.
4. Detect merge attachments and optional two-sided necks. A cut needs a simple loop, structural expansion or neck evidence, and normalized confidence `>= 0.30`.
5. Select terminal cuts before compatible nested ancestor cuts. Their containment relation becomes a rooted tree; regions are non-overlapping face differences. Post-materialization pruning removes cuts that leave a region below `40` faces, `2.5%` of mesh faces, `1.5%` of area, or `2.25` faces per mapped boundary edge. The last condition prevents mostly-boundary high-degree junctions from receiving misleading references.
6. Map every tree edge to one stable boundary `loopKey` occurring exactly once on the parent outlet and once on the child inlet. A valid region has connected manifold links, coherent winding, genus `0`, Euler characteristic `2 - boundaryLoops`, and no unresolved persistent tips.
7. Classify by topology only: `closed-shell` (`0/0`), `root-junction` (`0/n`), `terminal-cap` (`1/0`), `tube-segment` (`1/1`), or `branched-tube` (`1/n`).
8. Hard-reject contract failures, then compare the part with a canonical reference descriptor: exact tree-edge/role/opening-ring correspondence, excess absolute valence charge over the Euler-required charge, normalized boundary/depth/core graph paths with a `1.25x` micro-detour tolerance, and persistent branch count. Raw shallow tips are reported but ignored. Default normalized weights are `0.20/0.35/0.25/0.20`; accepted fit is `>= 0.58`.
9. Smooth selection fitness is `50%` area-weighted all-part similarity, `20%` area-weighted lower-quartile robustness, `20%` accepted area coverage, and `10%` tree mapping. Promotion requires `10%` accepted area. Archive admission requires `30%` accepted area and canonicality `>= 0.18`. Face density, scale, bending, fitted geometry, symmetry, repetition, convergence, and interface shape do not affect selection.

For the current globally genus-zero surface contract, the rooted merge tree is the tree-valued Reeb descriptor needed by the evaluator. A future surface contract allowing handles must replace it with a full cyclic Reeb graph; handles are currently rejected rather than encoded. See [Biasotti et al., *Reeb graphs for shape analysis and applications*](https://doi.org/10.1016/j.tcs.2007.10.018).

## Reference Payload
Each final region gets an independently connected display reference and a geometry-independent canonical evaluation graph. Tree role limits display shapes: tube profiles compare cylinder/frustum forms; terminals and one-opening roots compare cone/capsule/ellipsoid/petal forms; multi-opening parts use an integrated junction. Closed regions can use every smooth family. Platonic display choices require accepted facet/convexity evidence, but their smooth canonical evaluation graph prevents geometric classification from changing selection.

Closed and multiway references start from geodesic triangular shells. Connected triangle-disk removal yields exactly the source cycle count for every opening and backtracking assigns disjoint disks largest-first. Terminal caps use native concentric triangular disks; tube segments use native annuli whose stitched cycles support unequal exact end-ring counts. Interior ring allocation balances axial and circumferential density. Canonical valence/quality edge flips preserve every boundary cycle and may never increase absolute combinatorial charge; parameter-space redistribution may move only non-opening samples and may never lower incident triangle quality. Extreme many-opening requests may use extra triangles, while the detector normally prunes regions without enough interior support.

The display mesh is aligned and parametrically fitted to the part, but topology scoring uses deterministic canonical opening directions and pre-fit connectivity. The compact payload records source/reference triangles, exact opening counts, display and evaluation quality, connectivity flips, fit evidence, and mapped tree ids. It never copies source connectivity, dirty loop radii, collars, attached stubs, UV rings, or logical quads.

`overlay.facePartIds` follows lexicographically sorted canonical face triples. `overlay.treeEdges` maps parent/child part indexes through the shared loop's stable vertex ids. `FlowerRenderer` validates the face count and `overlay.topologySignature` before applying colors or drawing center-to-loop-to-center tree segments. Region ancestry never implies overlapping faces.

## Verification
Run `npm run test:evolution-primitives` after changing topology thresholds, critical-point simplification, tree mapping, reference generation, fit residuals, niche keys, or overlay ordering.
