# MVP Contract & Engine Tests (`tests/mvp/`)

## Scope
Deterministic Vitest unit and contract suites covering **Edenica**'s first-principles biological engine, 3D WFC world & microclimates, 2-currency economy & 3-layer progression, and serverless/TON persistence boundaries:

- `structuralSelection.spec.ts` checks [structural selection](../../src/flower/README.md), contact scale invariance, archive rescoring, Studio diagnostics, mixed worker allocation, minimum-support super-level persistence peaks, conjunctive multi-clause scoring, and empirical probe preference calibration.
- `proceduralChemistryAndVm.spec.ts`: Weisfeiler-Lehman molecular graph canonicalization, universal 8-bit pseudo-atom (`256..511`) generation and legacy `< 256` read-only deserialization shim, valence-conserving reaction stoichiometry & energy accounting, world-seeded geological springs (`generateGeologicalSprings`, `describeSpringSignature`), unbiased `hg01` genotype mutation (`allowStructuralDrift`) & homologous crossover, basal-only substrate contact uptake vs distal edge transport, and `extractEmergentObservables` (`observables.js`).
- `manifoldAndPhysics.spec.ts`: Closed 2-manifold Euler characteristic ($\chi = 2$) preservation across `tip-extrude`, `ridge-split`, `vertex-split`, T1 `edge-flip`, and apoptotic `collapse` rewrites, `0.08` reference edge scaling, Neo-Hookean 2D membrane triangle area/shear restoration, circadian/phototropic contractile muscle actuation (`setEnvironmentStimulus`), hydrostatic turgor inflation, daughter live-displacement inheritance, architectural AABB collider deflection, WebGPU uniform/triangle packing & stale-result rejection, and deduplicated snapshot round-trips (`scripts/idle-gpu.html` exercises the browser WGSL shader directly).
- `babylonSelectionEcology.spec.ts`: Deterministic `7×7` seeded world generation across 256 seeds, continuous downhill multi-shrine confluence hydrology, `75%` `sluice` exudate carry, `Sun Pillar` (`+22%` light) & `Shade Pavilion` (`-18%` light, `+20%` moisture) microclimate modifiers, zero passive block currency yields, unified per-bed seasonal ecology (`★ Kept` perennials, `☆ Open` mortality + `+0.25` soil enrichment, irrigated Nursery Beds), Pollen/Stone action costs & `0✿` anti-softlock wild seed rescue, rank-gated block unlocks, 3-layer Act I + rotating Royal Commissions + `+12◆` Emergent Atlas discoveries, `Guest Stock` fair-play isolation, `edenica-modular-1` + `IndexedDB`/`QuotaExceededError` persistence, offline season catch-up, and 4-seedling (`age = 34`) diversity screening.
- `terraceAssembly.spec.ts`, `terraceInteraction.spec.ts`, `wfc3d.spec.ts`: 3D WFC directed prototype pair verification across all 64 face masks, actual Three.js parcel/water/spillway/cloud/shadow geometry & raycast checks, brush sampling, layout preview isolation, and 10-step Build Undo.
- `platformContracts.spec.ts`, `database.spec.ts`, `databaseAdapter.spec.ts`, `tonProof.spec.ts`, `mintPending.spec.ts`, `ipfs.spec.ts`, `readiness.spec.ts`: UUID-v4 <-> `uint128` TON node encoding, `hg01` & `hg-chem-1` validators, `UserSnapshot` & `SanctuaryState` normalization, Supabase JSONB transactions, `ton_proof` sessions, and `/api/readiness` gates.

## Execution
- `npm run test:mvp` runs the full suite.

## Related
- [`../e2e/README.md`](../e2e/README.md)
- [`../../src/world/README.md`](../../src/world/README.md)
- [`../../src/flower/README.md`](../../src/flower/README.md)
- [`../../src/contracts/README.md`](../../src/contracts/README.md)
