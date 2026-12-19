# End-to-End Lifecycle Tests (`tests/e2e/`)

## Scope
Exercises real serverless API handlers (`api/sync.ts`, `api/lineages.ts`, `api/tonconnect-proof.ts`) over the deterministic in-memory document store (`memoryDatabase.ts`).

- `sanctuaryLifecycleJourney.spec.ts`: Verifies HMAC-signed Telegram Mini App session bootstrap, `7×7` `edenica-modular-1` sanctuary persistence (`resources`, `cjmProgress`, `tiles`, `specimens`) and Amber progression accounting, immutable `hg01` + `hg-chem-1` Lineage creation and listing, TonConnect proof challenge issuance, and clean workspace lineage deletion.

## Execution
- `npm run test:e2e`

## Related
- [`../mvp/README.md`](../mvp/README.md)
- [`../../api/README.md`](../../api/README.md)
