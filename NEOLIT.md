# Flowercraft System

Flowercraft is a Vue 3/Pinia generative-flower game backed by authenticated Vercel functions and Supabase document storage. The biological simulation runs in browser workers; the server owns economy resources, persisted lineage/Garden state, and idempotent mutations. TON stores canonical minted DNA.

## Components

- [`src/contracts/NEOLIT.md`](src/contracts/NEOLIT.md): shared economy and UI state projections.
- [`src/store/NEOLIT.md`](src/store/NEOLIT.md): authenticated Pinia state and the development-session mirror.
- [`src/components/lab/NEOLIT.md`](src/components/lab/NEOLIT.md): Lab growth and lineage UI orchestration.
- [`api/NEOLIT.md`](api/NEOLIT.md): authenticated persistence and economy endpoints.
- [`src/flower/README.md`](src/flower/README.md): biological simulation engine.

## Growth Flow

Lab reserves authoritative cell capacity, gives that cap to the biology worker, then commits the actual number of cells created. A refill spends coins to reset consumed capacity. Mutations are idempotent and return complete revisioned user snapshots; client projections must expose only transitions the server can complete or recover safely.

The detailed system architecture and other workflows remain in [`README.md`](README.md).
