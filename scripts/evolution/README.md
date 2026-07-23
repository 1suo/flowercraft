# Primitive Evolution Analysis (CODE Level)

## Scope
This directory owns deterministic mesh interpretation used by `scripts/evaluate-topology.mjs`. It has no genotype mutation or biology logic: input is an embedded triangular graph, and output is integrity, connected parts, primitive fits, symmetry, quality, and an archive niche.

## Files
- `mesh-analysis.mjs`: Normalizes surface graphs; validates connectivity, edge incidence, vertex links, winding, Euler characteristic, area, edge percentiles, and nonlocal intersections; computes the developmental contour sweep and simple-loop neck evidence; materializes disjoint body/branch/terminal regions; and produces canonical face order/signatures.
- `primitive-library.mjs`: Generates closed parametric ellipsoid, cone/frustum, cylinder, capsule, petal-lens, and five Platonic reference meshes. It also provides deterministic area-weighted surface samples.
- `primitive-fit.mjs`: Computes PCA frames, robust symmetric surface distance, radial profiles, normal roughness/clusters, and centerline residuals for topology-separated regions. It topology-gates accepted fits, measures interfaces/repetition/symmetry/convergence, separates provisional selection pressure from canonical archive quality, and emits niche plus overlay data.
- `map-elites.mjs`: Owns one fully verified, archive-eligible elite per niche, parent sampling, lane proportions, deterministic configuration hashing, diverse export order, and atomic `.tmp` checkpoint I/O.

## Analysis Flow
1. Validate the relaxed graph as one root-connected orientable triangular sphere-like manifold. Full verification additionally rejects crossings whose endpoint/face graph distance is greater than two.
2. Preserve each cell's birth age and generation before relaxation. Root geodesic alone defines monotonic geometric shells; birth age, or generation as fallback, only breaks ties between equal-distance branch births. It never offsets a contour level or changes an edge loop.
3. Build the superlevel-set merge tree across at most `48` contour levels. At each merge the older/higher branch survives and the others receive persistence and support measurements. A structural tip must persist for `max(2 shells, 8% depth)` and support at least `max(12 faces, 1.5% of mesh faces)`; unsimplified maxima remain available as raw-tip diagnostics.
4. A cut candidate must be a connected Euler-`1` disk bounded by exactly one simple loop, contain exactly one structural tip, and have loop edge-length variation at most `0.60`. Reject candidates below `max(48 faces, 2.5% of mesh faces)` or leaving less than `max(the part minimum, 20% of faces)` at the root. Require immediate root-side perimeter or edge-loop expansion of at least `1.35` together with a `1.25` young-side bulge, or an abrupt root-side expansion of at least `1.70`.
5. Select only disjoint or strictly laminar cuts, then prune cuts until every residual body/branch/terminal region is large enough, connected, and genus zero with the expected boundary-loop count. Region bands remain fit descriptors; they do not create additional parts.
6. Fit all ten reference families. Residual weights are `0.35` profile, `0.35` symmetric surface distance, `0.15` normal behavior, and `0.15` centerline/cross-section, plus `0.01` per free parameter. `exp(-4 * residual)` is accepted only at `>=0.55` and a `>=0.03` runner-up margin. Platonic normal behavior compares connected facet-patch count/balance, crease distribution, normal clusters, and convexity against the reference; one missing attachment facet is allowed so an open connected lobe can still classify.
7. Canonicality is classified area times `0.7 * area-weighted fit + 0.3 * lower-quartile fit`. A separate branch-penalized nearest-fit potential supplies a nonzero provisional gradient but never contributes to archive quality. Interface, convergence, symmetry, and sibling repetition apply bounded multiplicative factors; topology failure forces both scores to zero.
8. Hard eligibility covers manifold and geometry checks. Promotion additionally requires an accepted family over at least `8%` of area. Archive admission requires full verification, at least `35%` classified area, and canonicality `>=0.20`.
9. The niche key is body family / modal terminal family / terminal count / symmetry class / aspect class. Only archive-eligible full-verification entries can enter `MapElitesArchive`.

## Overlay Contract
`overlay.facePartIds` follows lexicographically sorted canonical numeric face triples, not raw index-buffer order. Regions partition that face set without overlap; `parentId` records attachment ancestry rather than nested faces. `overlay.topologySignature` hashes node ids and that face set. `FlowerRenderer` must validate both length and signature before applying part colors; a mismatch is a normal replay outcome and disables the overlay.

## Verification
Run `npm run test:evolution-primitives` after changing any threshold, generator, residual, segmentation rule, niche key, or overlay ordering.
