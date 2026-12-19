# Backend Serverless Container (`api/`)

## Purpose
Node.js 24 TypeScript Vercel serverless functions (`fra1`) providing the authenticated persistence boundary for Telegram Mini App identity, Hanging Gardens sanctuary snapshots, Royal Lineage & Aqueduct Context records, content-addressed 256×256 WebP previews, TonConnect `ton_proof` wallet sessions, and TON DNA Store v5 chain projections.

## Endpoints (7 Top-Level Functions)
- **`GET /api/tonconnect-manifest`** (`api/tonconnect-manifest.ts`): Serves the public TonConnect manifest and handles the `/api/readiness` operational health rewrite (`collectRuntimeReadiness`).
- **`POST /api/tonconnect-proof`** (`api/tonconnect-proof.ts`): Issues one-time challenges, verifies Ed25519 `ton_proof` signatures against `APP_URL` and configured chain, and manages hashed 24-hour wallet sessions (`x-edenica-wallet-session`).
- **`POST /api/sync`** (`api/sync.ts`): Verifies Telegram `initData`, creates or updates the revisioned `UserRecord`, performs one-time idempotent referral binding (`startParam` `ref_<telegramId>`, crediting `+50` Stone to inviter and `+25` Stone to invitee via `purchasedStone`), and returns `{ user, sanctuary, botUsername }`.
- **`GET|POST /api/lineages`** (`api/lineages.ts`):
  - `GET`: Lists the user's saved `hg01` Royal Lineages, `hg-chem-1` contexts, and signed/public preview URLs via batched `db.getAll` lookups.
  - `POST`: Executes `saveSanctuary` (persists 49-tile `edenica-modular-1` state including validated per-shrine `shrines` contexts and updates bounded Royal Amber balance), `saveLineage` (persists immutable UUID-v4 node + SHA-256 `hg-chem-1` context), `deleteLineage`, `prepareMint` (publishes public SHA-256 WebP digest & locks pending marker), `attachTon` (verifies on-chain `(uint128Node, contextHash)` composition & proved wallet owner), and `acquireTonDna`.
- **`GET /api/market`** (`api/market.ts`): Synchronizes and pages verified TON DNA Store v5 compositions (`mine=1` filters by proved wallet session).
- **`POST /api/previews`** (`api/previews.ts`): Streams and validates raw `image/webp` (`256×256`, `<= 32 KiB`) captures into private Supabase Storage prior to mint publication.
- **`POST /api/bot`** (`api/bot.ts`): grammY Telegram webhook (`/start` referral-aware Mini App launcher, `/support`, and idempotent Telegram Stars `pre_checkout_query` / `successful_payment` Stone pack crediting), protected by constant-time `BOT_WEBHOOK_SECRET` verification.

## Verification
- `npm run test:api-types` runs `tsc -p tsconfig.api.json` across all functions and shared contracts.
- `npm run test:e2e` executes full API lifecycle journeys over `tests/e2e/memoryDatabase.ts`.

## Related Components
- [`./_utils/README.md`](./_utils/README.md)
- [`../src/contracts/README.md`](../src/contracts/README.md)
- [`../src/store/README.md`](../src/store/README.md)
- [`../supabase/README.md`](../supabase/README.md)
