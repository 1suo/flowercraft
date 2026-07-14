# Market Component

## Scope
The Market provides fixed-price TON DNA ownership transfers through Edenica DNA Store v2 and Supabase Postgres/app-coin auctions that grant permanent non-exclusive lineage access.
`DnaMarket.vue` is the single routed implementation for both Market and Chain modes; there is no parallel legacy chain-market state path.

## Views and Data Flow
- Grid view pages server projections and filters by latest, popular, price direction, or auction state. Equal dates, popularity, or prices are ordered by canonical catalog item id so server page boundaries remain deterministic. Accepted later pages merge by that same id, so retries or catalog movement cannot render the same DNA twice; the newest accepted row wins. Reads capture the authenticated account id as well as a local revision; identity changes synchronously clear the catalog, and a late prior-account response cannot restore its user-scoped seller projection.
- Graph view centers a selected lineage node, loads two ancestor and two descendant levels (maximum 60 nodes), and recenters on selection. Graph and grid query auctions by their exact linked lineage ids rather than an arbitrary global active-auction cap. Their nodes carry the same active-auction and user-scoped seller projection, so opening the graph does not erase commerce state.
- Chain tab mode is graph-first and wallet-scoped. A missing TON wallet is a disconnected state, while a connected wallet on the wrong network (or an unconfigured contract/invalid address) shows that explicit unavailable reason; neither is reported as an empty minted-DNA result. Only a ready configured-network wallet with no returned entries shows the on-chain empty state. TonConnect raw addresses and catalog-friendly addresses are canonicalized before server filtering, local visibility, or ownership actions. Address or chain changes invalidate the previous catalog before loading the new owner, and store read revisions prevent late prior-wallet, sort, filter, or graph responses from replacing the current result or loading/error state.
- Cards use a defined header/provenance/metrics/commerce hierarchy. Summaries expose labeled children, ownership purchases, access acquisitions, bids, TON sale state, and attached/inherited context without relying on icon-only counters. Because cards retain identity across catalog refreshes, untouched TON-price and bid editors reconcile to the new canonical price/minimum; an intentional valid user edit is preserved unless a raised minimum makes it invalid.
- TON actions use the generated v2 wrapper and environment-selected network/address. Ownership confirmation precedes backend entitlement recording. Multi-step mint, buy, list, and unlist operations bind submission and confirmation to one initially ready wallet; listing also carries that same identity into the subsequent lineage update. An account change while TonConnect is open therefore fails the operation instead of submitting or attributing a later step through a different wallet.
- Grid cards and graph nodes use the latest minted public flower thumbnail, with a DNA fallback for legacy/chain-only records. Linked records resolve session previews through `lineageNodeId` rather than their synthetic `ton:<id>` catalog key. Catalog and parent edges originate from TON; Supabase supplies app lineage ids, contexts, auctions, and preview URLs when available.
- Commerce controls consume `projectMarketActions`, so fixed-price listing/buying is gated by configured-network wallet readiness and wallet ownership while coin auctions are gated by the API's user-scoped `sellAccess` lineage permission, bid minimums, escrow coins, and active action state. The card's click handlers recheck the projected action before emitting a wallet/API operation; disabled presentation is not the only guard. Cards do not infer app ownership again from canonical creator/owner fields.
- Mutation confirmation and the following catalog refresh have separate outcomes. If a confirmed TON/server action succeeds but the refresh fails, the UI retains the success and reports only that refreshed data is unavailable; it never relabels completed external state as a failed action.

## Coin Auctions
- Auctions last 24 hours and sell non-exclusive lineage access without changing TON ownership.
- Minimum increment is the greater of 10 coins or 5%. The card's initial bid, reactive disabled-state minimum, and API transaction use one shared economy projection. A bid escrows the new amount and refunds the displaced leader transactionally.
- A bidder who already leads needs available coins only for the increase above their existing escrow. The card refreshes closing-time state while mounted and reports closed, seller, minimum, and insufficient-coin states separately.
- Bids in the final five minutes extend closing by five minutes. Seller cancellation is allowed only before the first bid.
- One active auction id is transactionally attached to the lineage node. Concurrent create attempts cannot produce duplicate live auctions, while the same seller/opening create, exact current-leading bid, or cancellation is a semantic replay after a lost response rather than a contradictory error.
- Idempotent settlement pays 95% to the seller, burns 5%, and creates the winner entitlement. A repeated seller/winner request returns that caller's current user snapshot, allowing the client to recover from a lost first response without applying the settlement twice.

## Conventions
- No disabled placeholder commerce is rendered. Unsupported wallet/network and empty/error states are explicit.
- Market cards use the shared action hierarchy: fixed-price TON purchase is the filled violet primary, TON listing/update is violet-tinted, coin auction commits are filled amber, and unlist/cancel/retry remain neutral. Error containers may be red, but recovery actions are not destructive and therefore do not inherit danger styling.
- The routed page scrolls inside the shell content region. Its sticky segmented/filter toolbar, responsive single-column card grid, bounded fields, and graph scroller must not add duplicate device top/bottom safe-area padding.
- Full contexts stay in Supabase Postgres; cards/graphs use context ids, hashes, names, and inheritance metadata.
- Shop purchase buttons and handlers use the shared account action projection. Product cards and the License gate read ids, copy, Stars prices, and referral alternative requirements from the shared commerce/economy contracts used by server validation. License purchase is unavailable when already active in both UI and API; Telegram pre-checkout revalidates current account/catalog/amount/license state. All Stars purchases require authenticated Telegram invoice capability before an order is created.

## Related Components
- `../../../api/README.md`
- `../../store/README.md`
- `../lab/README.md`
