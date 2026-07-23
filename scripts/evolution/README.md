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
2. Preserve each cell's birth age and generation before relaxation. Root geodesic supplies monotonic shells; birth age, or generation as fallback, orders cells only within a shell so noisy creation order cannot reverse the rootward sweep.
3. Sweep connected young-side face components toward the root across at most `48` contour levels. A cut candidate must be a connected Euler-`1` disk bounded by exactly one simple loop whose edge-length variation is at most `0.60`.
4. Reject candidates below `max(48 faces, 6% of mesh faces)`, candidates leaving less than `max(the part minimum, 20% of faces)` at the root, and patches containing more than one structural geodesic tip. Require immediate root-side perimeter or edge-loop expansion of at least `1.35` together with a `1.25` young-side bulge, or an abrupt root-side expansion of at least `1.70`.
5. Select only disjoint or strictly laminar cuts, then prune cuts until every residual body/branch/terminal region is large enough, connected, and genus zero with the expected boundary-loop count. Region bands remain fit descriptors; they do not create additional parts.
6. Fit all ten reference families. Residual weights are `0.35` profile, `0.35` symmetric surface distance, `0.15` normal behavior, and `0.15` centerline/cross-section, plus `0.01` per free parameter. `exp(-4 * residual)` is accepted only at `>=0.55` and a `>=0.03` runner-up margin. Platonic acceptance also depends on matching normal clusters and visible crease roughness, preventing smooth blobs from winning a Platonic label.
7. Canonicality is classified area times `0.7 * area-weighted fit + 0.3 * lower-quartile fit`. A separate branch-penalized nearest-fit potential supplies a nonzero provisional gradient but never contributes to archive quality. Interface, convergence, symmetry, and sibling repetition apply bounded multiplicative factors; topology failure forces both scores to zero.
8. Hard eligibility covers manifold and geometry checks. Promotion additionally requires an accepted family over at least `8%` of area. Archive admission requires full verification, at least `35%` classified area, and canonicality `>=0.20`.
9. The niche key is body family / modal terminal family / terminal count / symmetry class / aspect class. Only archive-eligible full-verification entries can enter `MapElitesArchive`.

## Overlay Contract
`overlay.facePartIds` follows lexicographically sorted canonical numeric face triples, not raw index-buffer order. Regions partition that face set without overlap; `parentId` records attachment ancestry rather than nested faces. `overlay.topologySignature` hashes node ids and that face set. `FlowerRenderer` must validate both length and signature before applying part colors; a mismatch is a normal replay outcome and disables the overlay.

## Verification
Run `npm run test:evolution-primitives` after changing any threshold, generator, residual, segmentation rule, niche key, or overlay ordering.
