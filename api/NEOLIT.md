# Backend Container (Vercel Functions)

## Purpose
Provides server-side logic for Telegram bot integration, secure user data synchronization, and global leaderboard management. Deployed as serverless functions on Vercel.

## Tech Stack
- **Runtime:** Node.js (TypeScript)
- **Framework:** grammY (Telegram Bot)
- **Database:** Firebase Firestore (via `firebase-admin`)
- **Authentication:** Telegram `initData` verification

## Key Components

### 1. Telegram Bot (`api/bot.ts`)
- Entry point for users from Telegram.
- Handles `/start` command.
- Provides Inline Button to launch the Mini App.
- Webhook handled by Vercel.

### 2. User Sync API (`api/sync.ts`)
- **Endpoint:** `POST /api/sync`
- **Auth:** Requires `Authorization` header with raw Telegram `initData`.
- **Logic:** 
  - Verifies Telegram data hash and `auth_date` freshness.
  - Creates or updates user profile in Firestore.
  - Handles referral tracking via `start_param` with a Firestore transaction for referrer counts.
  - Merges bounded, monotonic client-side stats (`level`, `dnaPoints`) with server-side records.

### 3. Leaderboard API (`api/leaderboard.ts`)
- **Endpoint:** `GET /api/leaderboard`
- **Logic:** Fetches top 50 users from Firestore ordered by `dnaPoints`.
  - Response fields are sanitized before returning to clients.

## Shared Utilities (`api/_utils/`)
- **`auth.ts`**: Crypto-based verification of Telegram `initData`.
- **`firebase.ts`**: Singleton initialization of Firebase Admin SDK.

## Data Flows
1. **Onboarding:** User starts bot -> Bot sends link -> User opens Mini App.
2. **Authentication:** App retrieves `initData` from Telegram SDK -> Sends to `/api/sync`.
3. **Persistence:** `/api/sync` validates user -> Updates Firestore -> Returns synced user profile.
