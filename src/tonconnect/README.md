# TonConnect Component

## Scope

This component adapts the official framework-neutral TonConnect UI client to Vue. It owns the single application-wide client, provides it through Vue injection, mounts the SDK-rendered wallet button into the header, and coordinates the server-verified wallet proof lifecycle.

## Integration

- `TonConnectUIProvider` creates the client from the manifest options before rendering application children. Before connection it requests an authenticated one-time challenge and configures a `tonProof` connect item; connection remains unavailable until that challenge exists.
- A fresh wallet reply is sent to `/api/tonconnect-proof` for domain/network/address/state-init/signature verification. Restored wallet connections reuse only a still-valid server session, not an already-consumed proof. The server keeps a bounded set of independent sessions for the same Telegram account; a tab revokes only the opaque token it accepted, so another tab's wallet proof remains intact. A changed account or disconnect invalidates that tab's previous session.
- Challenge requests retry after five seconds and refresh every eight minutes. The proved session itself belongs to the main store, which keeps the opaque token outside reactive state and binds it to the current Telegram id. Async verification, restore, and revoke results carry a wallet/account epoch and cannot replace a newer proof; shared `localStorage` is only a restoration hint and never authorizes a wallet action without a fresh server check.
- `TonConnectButton` assigns and clears the SDK button root as the header mounts and unmounts.
- `useTonConnectUI()` returns the injected client and the UI-options setter used by transaction views.
- Transaction construction, chain validation, proved-address matching, and DNA Store execution remain in [`../store/flowerStore.js`](../store/flowerStore.js) and the lineage state flow documented in [`../store/README.md`](../store/README.md).
- Mint preparation returns the authoritative 360-second transaction `validUntil`; the client validates its near-term range and passes that exact value to `sendTransaction`. Definitive rejection may cancel only the matching pending marker, while uncertain native/bridge/confirmation outcomes leave it for direct composition recovery or server-timed expiry after the finality margin.
