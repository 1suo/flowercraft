# Lifecycle End-to-End Tests

## Scope

This suite exercises documented customer journeys across public application or API entrypoints and persisted state. It complements `../mvp` contract tests, which deliberately isolate individual modules and wiring.

Covered journeys:

- Create immutable local context and genotype originals, branch with inherited chemistry, relink chemistry, and retain explicit workspace ownership.
- Reject cross-account workspace access and immutable-identity replay.
- Save an exact composition to Garden, place it, initialize age-zero growth, checkpoint, reload, and remove it without deleting the retained lineage or Lab target.
- Repair legacy Garden identity rows, discard server-side geometry caches, and distinguish composition changes from optimistic growth-revision conflicts.
- Preserve an app original after mint linkage and materialize an acquired app copy that can branch and enter Garden.

## Harness

`memoryDatabase.ts` implements the document/query/transaction surface used by API handlers. API journey tests call the real handler and mock only Telegram identity plus external TON/IPFS boundaries. Development-session journeys cover the same chain/app-copy lifecycle without network or wallet prompts.

## Execution

- `npm run test:e2e` runs this suite.
- Tests are deterministic and do not contact staging, TON, IPFS, or Supabase.

## Related

- `../../src/contracts/SPEC.md`
- `../../api/README.md`
- `../mvp/README.md`
