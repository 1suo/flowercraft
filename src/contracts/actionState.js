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
  const remainingAmount = Number(remaining);
  const requiredAmount = Number(required);
  const invalidResources = Number.isNaN(remainingAmount) || !Number.isFinite(requiredAmount) || requiredAmount < 0;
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
  } else if (invalidResources || remainingAmount < requiredAmount) {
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
    canManage = false,
    canDelete = false,
    deleteRequiresConnection = true,
    canMint = false,
    walletConnected = false,
    walletReady = true,
    walletReason = '',
  } = input;
  const local = (available, reason = '') => actionState({ busy, available, reason });
  const server = (options = {}) => actionState({ busy, connected, requiresConnection: true, ...options });
  const wallet = (options = {}) => actionState({
    busy,
    connected: connected && walletConnected,
    requiresConnection: true,
    ...options,
    available: walletReady && Boolean(options.available ?? true),
    reason: walletReady ? options.reason : (walletReason || 'Switch to the configured TON network.'),
  });
  const draftOwnsComposition = hasDraft && draftMode === 'new-lineage';
  const contextAvailable = hasFlower && canManage && (!hasDraft || draftOwnsComposition);

  return Object.freeze({
    compare: local(hasDraft, 'There is no draft to compare.'),
    discard: local(hasDraft, 'There is no draft to discard.'),
    settings: local(hasFlower, 'No flower is selected.'),
    mutate: local(hasFlower && !hasDraft, 'Select a committed flower first.'),
    draftAgain: local(hasDraft, 'There is no draft to regenerate.'),
    regrow: local(hasFlower, 'No flower is selected.'),
    restore: local(hasFlower && !hasDraft, hasDraft ? 'Finish the current draft first.' : 'No flower is selected.'),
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
    newLineage: local(hasFlower && !hasDraft, hasDraft ? 'Finish the current draft first.' : 'No flower is selected.'),
    newContext: local(contextAvailable, !canManage ? 'The selected genotype is outside this workspace.' : 'Finish the current draft first.'),
    selectContext: draftOwnsComposition
      ? local(contextAvailable, 'The draft context is unavailable.')
      : server({ available: contextAvailable, reason: !canManage ? 'The selected genotype is outside this workspace.' : 'Finish the current draft first.' }),
    deleteContext: server({ available: hasFlower && !hasDraft && canManage, reason: !canManage ? 'The selected genotype is outside this workspace.' : 'Finish the current draft first.' }),
    removeContext: local(contextAvailable, !canManage ? 'The selected genotype is outside this workspace.' : 'Finish the current draft first.'),
    deleteSubtree: deleteRequiresConnection
      ? server({ available: hasFlower && !hasDraft && canDelete, reason: canDelete ? 'Finish the current draft first.' : 'The selected genotype is outside this workspace.' })
      : local(hasFlower && !hasDraft && canDelete, canDelete ? 'Finish the current draft first.' : 'The selected genotype is outside this workspace.'),
    mint: wallet({ available: hasFlower && !hasDraft && canMint, reason: canMint ? 'Finish the current draft first.' : 'The selected composition is already chain-linked or unavailable.' }),
  });
}

export function projectGardenActions(input = {}) {
  const {
    busy = false,
    connected = false,
    hasFlower = false,
    canPlace = false,
    canMint = false,
    walletConnected = false,
    walletReady = true,
    walletReason = '',
    coins = 0,
    spotPrice = 0,
    harvestable = false,
  } = input;
  const server = (options = {}) => actionState({ busy, connected, requiresConnection: true, ...options });
  const wallet = (options = {}) => actionState({
    busy,
    connected: connected && walletConnected,
    requiresConnection: true,
    ...options,
    available: walletReady && Boolean(options.available ?? true),
    reason: walletReady ? options.reason : (walletReason || 'Switch to the configured TON network.'),
  });
  return Object.freeze({
    place: server({ available: hasFlower && canPlace, reason: 'This flower cannot be placed.' }),
    remove: server({ available: hasFlower, reason: 'No Garden flower is selected.' }),
    collect: server({ available: hasFlower && harvestable, reason: 'No Garden resources are ready.' }),
    buySpot: server({ remaining: coins, required: spotPrice, reason: 'Not enough coins for another Garden spot.' }),
    mint: wallet({ available: hasFlower && canMint, reason: 'The selected composition is already chain-linked or unavailable.' }),
  });
}

export function projectMarketActions(input = {}) {
  const {
    busy = false,
    connected = false,
    walletConnected = false,
    walletReady = true,
    walletReason = '',
    walletOwnsDna = false,
    appAccessSeller = false,
    lineageAvailable = false,
    listed = false,
    auctionActive = false,
    auctionEnded = false,
    auctionBidCount = 0,
    auctionSeller = false,
    listPriceTon = 0,
    openingBid = 0,
    coins = 0,
    bidAmount = 0,
    minimumBid = 1,
    currentBidEscrow = 0,
  } = input;
  const wallet = (options = {}) => actionState({
    busy,
    connected: connected && walletConnected,
    requiresConnection: true,
    ...options,
    available: walletReady && Boolean(options.available ?? true),
    reason: walletReady ? options.reason : (walletReason || 'Switch to the configured TON network.'),
  });
  const server = (options = {}) => actionState({ busy, connected, requiresConnection: true, ...options });
  const normalizedBid = Math.max(0, Math.floor(Number(bidAmount) || 0));
  const normalizedMinimum = Math.max(1, Math.floor(Number(minimumBid) || 1));
  const normalizedEscrow = Math.max(0, Math.floor(Number(currentBidEscrow) || 0));
  const bidDebit = Math.max(0, normalizedBid - normalizedEscrow);
  const validListPrice = Number.isFinite(Number(listPriceTon)) && Number(listPriceTon) > 0;
  const validOpeningBid = Number.isSafeInteger(Number(openingBid)) && Number(openingBid) >= 1;
  const listReason = !lineageAvailable
    ? 'Lineage metadata is unavailable.'
    : !walletOwnsDna
      ? 'Connected wallet does not own this DNA.'
      : !validListPrice
        ? 'Enter a TON price greater than zero.'
        : '';
  const bidReason = !auctionActive
    ? 'No active auction is available.'
    : auctionEnded
      ? 'This auction has ended.'
      : auctionSeller
        ? 'The seller cannot bid on this auction.'
        : normalizedBid < normalizedMinimum
          ? `Minimum bid is ${normalizedMinimum} coins.`
          : 'Not enough coins for this bid increase.';

  return Object.freeze({
    acquire: wallet({
      available: walletOwnsDna && lineageAvailable && !appAccessSeller,
      reason: !lineageAvailable
        ? 'Lineage metadata is unavailable.'
        : !walletOwnsDna
          ? 'Connected wallet does not own this DNA.'
          : appAccessSeller
            ? 'This DNA is already available in your Lab.'
            : '',
    }),
    list: wallet({ available: walletOwnsDna && lineageAvailable && validListPrice, reason: listReason }),
    unlist: wallet({ available: walletOwnsDna && listed, reason: listed ? 'Connected wallet does not own this DNA.' : 'This DNA is not listed.' }),
    buy: wallet({
      available: !walletOwnsDna && listed && lineageAvailable,
      reason: !lineageAvailable ? 'Lineage metadata is unavailable.' : walletOwnsDna ? 'Connected wallet already owns this DNA.' : 'This DNA is not listed for sale.',
    }),
    auction: server({
      available: appAccessSeller && lineageAvailable && !auctionActive && validOpeningBid,
      reason: auctionActive ? 'An auction is already active.' : !lineageAvailable ? 'Lineage metadata is unavailable.' : !appAccessSeller ? 'Only lineage sellers can auction access.' : 'Opening bid must be at least 1 coin.',
    }),
    bid: server({
      available: auctionActive && !auctionEnded && !auctionSeller && normalizedBid >= normalizedMinimum,
      remaining: coins,
      required: bidDebit,
      reason: bidReason,
    }),
    settle: server({ available: auctionActive && auctionEnded, reason: auctionActive ? 'Auction has not ended.' : 'No active auction is available.' }),
    cancel: server({ available: auctionActive && auctionSeller && Number(auctionBidCount) <= 0, reason: Number(auctionBidCount) > 0 ? 'Auction already has bids.' : 'Only the seller can cancel this auction.' }),
  });
}

export function projectAccountActions(input = {}) {
  const {
    busy = false,
    connected = false,
    dailyClaimable = false,
    taskAvailable = false,
    taskClaimable = false,
    unreadCount = 0,
    licenseActive = false,
    paymentsAvailable = false,
    referralLinkAvailable = false,
    sharingAvailable = false,
    leaderboardPage = 1,
    leaderboardHasMore = false,
  } = input;
  const server = (options = {}) => actionState({ busy, connected, requiresConnection: true, ...options });
  return Object.freeze({
    claimDaily: server({ available: dailyClaimable, reason: 'Daily coins have already been claimed.' }),
    claimTask: server({
      available: taskAvailable && taskClaimable,
      reason: taskAvailable ? 'The current task is not complete.' : 'There is no task to claim.',
    }),
    markNotifications: server({ available: Number(unreadCount) > 0, reason: 'There are no unread notifications.' }),
    loadLeaderboard: server(),
    refreshSession: server(),
    previousLeaderboard: server({ available: Number(leaderboardPage) > 1, reason: 'This is the first leaderboard page.' }),
    nextLeaderboard: server({ available: leaderboardHasMore, reason: 'There are no more leaderboard entries.' }),
    loadNotifications: server(),
    buyLicense: server({
      available: paymentsAvailable && !licenseActive,
      reason: licenseActive ? 'The Edenica License is already active.' : 'Telegram invoices are unavailable in this client.',
    }),
    buyCoins: server({ available: paymentsAvailable, reason: 'Telegram invoices are unavailable in this client.' }),
    shareReferral: server({
      available: referralLinkAvailable && sharingAvailable,
      reason: !referralLinkAvailable ? 'Referral link is unavailable until the bot is configured.' : 'Telegram sharing is unavailable in this client.',
    }),
  });
}
