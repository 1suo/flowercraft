export const ACTION_STATUS = Object.freeze({
  READY: 'ready',
  BUSY: 'busy',
  DISCONNECTED: 'disconnected',
  UNAVAILABLE: 'unavailable',
  INSUFFICIENT: 'insufficient',
});

export function actionState({
  busy = false,
  connected = true,
  requiresConnection = false,
  available = true,
  remaining = Number.POSITIVE_INFINITY,
  required = 0,
  reason = '',
} = {}) {
  let status = ACTION_STATUS.READY;
  let message = '';
  if (busy) {
    status = ACTION_STATUS.BUSY;
    message = 'Another action is still being completed.';
  } else if (requiresConnection && !connected) {
    status = ACTION_STATUS.DISCONNECTED;
    message = 'Connection is required.';
  } else if (!available) {
    status = ACTION_STATUS.UNAVAILABLE;
    message = reason || 'This action is unavailable.';
  } else if (Number(remaining) < Number(required)) {
    status = ACTION_STATUS.INSUFFICIENT;
    message = reason || 'Required resources are unavailable.';
  }
  return Object.freeze({ status, enabled: status === ACTION_STATUS.READY, reason: message });
}

export function projectLabActions(input = {}) {
  const {
    busy = false,
    connected = false,
    hasFlower = false,
    hasDraft = false,
    draftMode = 'normal',
    growthRemaining = 0,
    seedsRemaining = 0,
    coins = 0,
    refillCost = 0,
  } = input;
  const local = (available, reason = '') => actionState({ busy, available, reason });
  const server = (options = {}) => actionState({ busy, connected, requiresConnection: true, ...options });

  return Object.freeze({
    compare: local(hasDraft, 'There is no draft to compare.'),
    discard: local(hasDraft, 'There is no draft to discard.'),
    settings: local(hasFlower, 'No flower is selected.'),
    mutate: local(hasFlower && !hasDraft, 'Select a committed flower first.'),
    draftAgain: local(hasDraft, 'There is no draft to regenerate.'),
    regrow: local(hasFlower, 'No flower is selected.'),
    grow: hasDraft
      ? local(hasFlower, 'No flower is selected.')
      : server({ available: hasFlower, remaining: growthRemaining, required: 1, reason: 'Growth capacity is empty.' }),
    keep: server({
      available: hasDraft,
      remaining: draftMode === 'mutation' ? seedsRemaining : Number.POSITIVE_INFINITY,
      required: draftMode === 'mutation' ? 1 : 0,
      reason: draftMode === 'mutation' ? 'No mutation seeds remain today.' : 'There is no draft to keep.',
    }),
    refill: server({
      available: hasFlower && !hasDraft && growthRemaining <= 0,
      remaining: coins,
      required: refillCost,
      reason: growthRemaining > 0 ? 'Growth capacity is not empty.' : 'Not enough coins to refill growth.',
    }),
  });
}

export function projectGardenActions(input = {}) {
  const {
    busy = false,
    connected = false,
    hasFlower = false,
    canPlace = false,
    canDelete = false,
    canMint = false,
    walletConnected = false,
    coins = 0,
    spotPrice = 0,
    harvestable = false,
  } = input;
  const server = (options = {}) => actionState({ busy, connected, requiresConnection: true, ...options });
  return Object.freeze({
    place: server({ available: hasFlower && canPlace, reason: 'This flower cannot be placed.' }),
    remove: server({ available: hasFlower, reason: 'No Garden flower is selected.' }),
    delete: server({ available: hasFlower && canDelete, reason: 'Minted or acquired flowers cannot be deleted.' }),
    collect: server({ available: hasFlower && harvestable, reason: 'No Garden resources are ready.' }),
    buySpot: server({ remaining: coins, required: spotPrice, reason: 'Not enough coins for another Garden spot.' }),
    mint: actionState({ busy, connected: connected && walletConnected, requiresConnection: true, available: hasFlower && canMint, reason: 'Connect the owning wallet to mint local DNA.' }),
  });
}

export function projectMarketActions(input = {}) {
  const {
    busy = false,
    connected = false,
    walletConnected = false,
    walletOwnsDna = false,
    appAccessSeller = false,
    lineageAvailable = false,
    listed = false,
    auctionActive = false,
    auctionEnded = false,
    auctionBidCount = 0,
    auctionSeller = false,
    coins = 0,
    bidAmount = 0,
    minimumBid = 1,
  } = input;
  const wallet = (options = {}) => actionState({ busy, connected: connected && walletConnected, requiresConnection: true, ...options });
  const server = (options = {}) => actionState({ busy, connected, requiresConnection: true, ...options });
  const normalizedBid = Math.max(0, Math.floor(Number(bidAmount) || 0));
  const normalizedMinimum = Math.max(1, Math.floor(Number(minimumBid) || 1));

  return Object.freeze({
    list: wallet({ available: walletOwnsDna && lineageAvailable, reason: lineageAvailable ? 'Connected wallet does not own this DNA.' : 'Lineage metadata is unavailable.' }),
    unlist: wallet({ available: walletOwnsDna && listed, reason: listed ? 'Connected wallet does not own this DNA.' : 'This DNA is not listed.' }),
    buy: wallet({ available: !walletOwnsDna && listed && lineageAvailable, reason: lineageAvailable ? 'This DNA is not listed for sale.' : 'Lineage metadata is unavailable.' }),
    auction: server({ available: appAccessSeller && lineageAvailable && !auctionActive, reason: auctionActive ? 'An auction is already active.' : 'Only lineage sellers can auction access.' }),
    bid: server({
      available: auctionActive && !auctionEnded && !auctionSeller && normalizedBid >= normalizedMinimum,
      remaining: coins,
      required: normalizedBid,
      reason: normalizedBid < normalizedMinimum ? `Minimum bid is ${normalizedMinimum} coins.` : 'Not enough coins for this bid.',
    }),
    settle: server({ available: auctionActive && auctionEnded, reason: 'Auction has not ended.' }),
    cancel: server({ available: auctionActive && auctionSeller && Number(auctionBidCount) <= 0, reason: Number(auctionBidCount) > 0 ? 'Auction already has bids.' : 'Only the seller can cancel this auction.' }),
  });
}
