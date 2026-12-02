# MVP Contract Tests

## Scope
This Vitest component suite covers shared application contracts, API/store wiring, persistence boundaries, chemistry invariants, Garden target/current reconciliation, referral/session metadata, task progression, TON payload/recovery behavior, and authenticated user-state handling.

## Conventions
- Pure behavior tests import executable modules directly.
- Wiring tests import source files with Vite's `?raw` query when the boundary depends on framework or server integration that is not available in the test process.
- Persistence regressions must assert the authority record being used; creator, Garden, Market, and browser metadata are not ownership substitutes.
- Keep focused fixtures deterministic and avoid network, wallet, Supabase, or browser dependencies.
- Deployment-readiness unit tests inject database and TON probes; live environment verification belongs to `npm run test:staging-readiness -- <origin>`.

## Execution
- `npx vitest run tests/mvp/<file>.spec.ts` runs a focused contract.
- `npm run test:mvp` runs the complete 50-file / 332-test MVP suite, including `v2SecurityAndMorphogenesis.spec.ts` (ID-invariant GeneVM/expression, k-medoids diversity + crossover, morphogenetic XPBD tensors, `/api/bot` webhook secret checks, `AUCTION_COPY` scarcity, `commitGrowth` clamping, `bankedPollen` promotion, and `claimDailyQuest`).

## Related
- `../e2e/README.md`
- `../../src/contracts/README.md`
- `../../src/store/README.md`
- `../../api/README.md`
