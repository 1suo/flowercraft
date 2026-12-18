# API Utilities (`api/_utils/`)

## Scope
Shared server-only authentication, Postgres document persistence, schema validation, WebP storage, and TON blockchain verification modules used by `api/*.ts`.

## Modules
- `auth.ts`: Constant-time HMAC-SHA256 verification of Telegram Mini App `initData`.
- `http.ts`: Normalized `ApiError`, method/parameter assertions, and bearer auth extraction.
- `database.ts`: Path-addressed Supabase Postgres JSONB document adapter (`public.edenica_documents`) with transactional retries and batched `db.getAll`.
- `users.ts`: Normalizes revisioned `UserRecord` documents (`amber`, `mintedLineages`, `walletAddress`, `stateRevision`) and emits `UserSnapshot` payloads.
- `lineage.ts`: Validates canonical `hg01` genotypes (`parseCanonicalGenotypeData`) and `hg-chem-1` Aqueduct Chemical Contexts (`validateContextSource`, `serializeContextSource`, `contextDataHash`, `parseCanonicalContextData`).
- `lineageWorkspace.ts`: User-scoped `lineageObjects` and `contextObjects` path builders and ownership projections.
- `mintPending.ts`: Pending TonConnect mint marker normalization and finality-margin expiry helpers.
- `previews.ts`: Byte-stream WebP header inspection (`256×256`, `<= 32 KiB`), private Supabase Storage upload, and deterministic public `sha256/<digest>.webp` publication.
- `tonProof.ts`: TonConnect `ton_proof` Ed25519 signature, domain, chain, state-init, and session-hash verification.
- `tonProtocol.ts`: Live DNA Store v5 protocol tuple probe.
- `tonRpc.ts`: Server `TonClient` factory wrapped in the shared anonymous 429 pacing gate.
- `tonCatalog.ts`: Singleflight DNA Store v5 on-chain catalog synchronizer (`CATALOG_VALIDATION_VERSION = 4`), projecting valid `hg01` + `hg-chem-1` compositions and quarantining incompatible/corrupt chain entries.
- `ipfs.ts`: Legacy CIDv1/raw/sha2-256 digest verification retained for historical chain entries.
- `readiness.ts`: Cached 30s operational readiness probe across `APP_URL`, Telegram env, Postgres, Supabase Storage, and live TON DNA Store v5.

## Related Components
- [`../README.md`](../README.md)
- [`../../src/contracts/README.md`](../../src/contracts/README.md)
