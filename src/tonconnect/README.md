# TonConnect Component

## Scope

This component adapts the official framework-neutral TonConnect UI client to Vue. It owns the single application-wide client, provides it through Vue injection, and mounts the SDK-rendered wallet button into the header.

## Integration

- `TonConnectUIProvider` creates the client from the manifest options before rendering application children.
- `TonConnectButton` assigns and clears the SDK button root as the header mounts and unmounts.
- `useTonConnectUI()` returns the injected client and the UI-options setter used by transaction views.
- Transaction construction, chain validation, and DNA Store execution remain in [`../store/flowerStore.js`](../store/flowerStore.js).
