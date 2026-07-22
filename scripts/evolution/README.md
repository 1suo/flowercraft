# Primitive Evolution Analysis (CODE Level)

## Scope
This directory owns deterministic mesh interpretation used by `scripts/evaluate-topology.mjs`. It has no genotype mutation or biology logic: input is an embedded triangular graph, and output is integrity, connected parts, primitive fits, symmetry, quality, and an archive niche.

## Files
- `mesh-analysis.mjs`: Normalizes surface graphs; validates connectivity, edge incidence, vertex links, winding, Euler characteristic, area, edge percentiles, and nonlocal intersections; computes root geodesics; separates persistent terminal basins/body regions; and produces canonical face order/signatures.
- `primitive-library.mjs`: Generates closed parametric ellipsoid, cone/frustum, cylinder, capsule, petal-lens, and five Platonic reference meshes. It also provides deterministic area-weighted surface samples.
- `primitive-fit.mjs`: Computes PCA frames, robust symmetric surface distance, radial profiles, normal roughness/clusters, and centerline residuals. It dynamic-programs sequential band segments, classifies accepted parts, measures interfaces/repetition/symmetry/convergence, calculates quality, and emits niche plus overlay data.
- `map-elites.mjs`: Owns one fully verified elite per niche, parent sampling, lane proportions, deterministic configuration hashing, diverse export order, and atomic `.tmp` checkpoint I/O.

## Analysis Flow
1. Validate the relaxed graph as one root-connected orientable triangular sphere-like manifold. Full verification additionally rejects crossings whose endpoint/face graph distance is greater than two.
2. Build root-distance plateaus and terminal basins. Prune persistence below `max(4 shells, 8% depth)` and regions below `48` faces.
3. Divide each surviving arc into `6..24` bands, merge bands below `12` faces, and dynamic-program one to four segments with three-band minimum, `0.08` extra-segment cost, and `0.60` unknown residual.
4. Fit all ten reference families. Residual weights are `0.35` profile, `0.35` symmetric surface distance, `0.15` normal behavior, and `0.15` centerline/cross-section, plus `0.01` per free parameter. `exp(-4 * residual)` is accepted only at `>=0.55` and a `>=0.03` runner-up margin.
5. Canonicality is classified area times `0.7 * area-weighted fit + 0.3 * lower-quartile fit`. Interface, convergence, symmetry, and sibling repetition apply bounded multiplicative factors; topology failure forces quality to zero.
6. The niche key is body family / modal terminal family / terminal count / symmetry class / aspect class. Only full-verification entries with hard integrity can enter `MapElitesArchive`.

## Overlay Contract
`overlay.facePartIds` follows lexicographically sorted canonical numeric face triples, not raw index-buffer order. `overlay.topologySignature` hashes node ids and that face set. `FlowerRenderer` must validate both length and signature before applying part colors; a mismatch is a normal replay outcome and disables the overlay.

## Verification
Run `npm run test:evolution-primitives` after changing any threshold, generator, residual, segmentation rule, niche key, or overlay ordering.
