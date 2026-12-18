# MVP Contract & Engine Tests (`tests/mvp/`)

## Scope
Deterministic Vitest unit and contract suites covering the three core simulation pillars, the Hanging Gardens selection ecosystem, and serverless/TON persistence boundaries:

- `proceduralChemistryAndVm.spec.ts`: Weisfeiler-Lehman molecular graph canonicalization, atom/charge reaction stoichiometry conservation, graph-orbital chromophore RGB separation, `hg-chem-1` context serialization/drift, `hg01` genotype mutation/locks/homologous crossover, and `GeneVM` execution.
- `manifoldAndPhysics.spec.ts`: Closed 2-manifold Euler characteristic ($\chi = 2$) preservation across `tip-extrude`, `ridge-split`, and `petal-fan` rewrites, XPBD overhang relaxation, and snapshot round-trips.
- `babylonSelectionEcology.spec.ts`: 14-basin 3-tier Ziggurat hydrology (`Crown Aqueduct -> Hanging Arcade -> Sanctuary Canal`), Royal Keeper turnover protection, autonomous cross-pollination dispersal, and 2-parent k-medoids `screenDiverseMutationBatch`.
- `platformContracts.spec.ts`: Reversible UUID-v4 <-> `uint128` TON node encoding, `hg01` & `hg-chem-1` chain validators, `UserSnapshot` & `SanctuaryState` normalization, TON RPC getter pacing, and WebP header checks.
- `database.spec.ts` & `databaseAdapter.spec.ts`: Supabase Postgres JSONB adapter queries, ordering, and transactions.
- `tonProof.spec.ts`, `mintPending.spec.ts`, `ipfs.spec.ts`, `readiness.spec.ts`: Cryptographic wallet proofs, mint markers, legacy CID digest checks, and `/api/readiness` health gates.

## Execution
- `npm run test:mvp` runs all 10 files (50 tests).

## Related
- [`../e2e/README.md`](../e2e/README.md)
- [`../../src/flower/README.md`](../../src/flower/README.md)
- [`../../src/contracts/README.md`](../../src/contracts/README.md)
