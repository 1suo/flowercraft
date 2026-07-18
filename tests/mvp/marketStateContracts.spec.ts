import { describe, expect, it } from 'vitest';
import appSource from '../../src/App.vue?raw';
import marketApiSource from '../../api/market.ts?raw';
import tonCatalogSource from '../../api/_utils/tonCatalog.ts?raw';
import previewsApiSource from '../../api/previews.ts?raw';
import dnaItemSource from '../../src/components/market/DnaItem.vue?raw';
import dnaMarketSectionSource from '../../src/components/market/DnaMarketSection.vue?raw';
import marketStoreSource from '../../src/store/marketStore.js?raw';
import { sortNodes } from '../../api/market';

describe('market state contract wiring', () => {
  it('routes both Market and Chain through the canonical market component', () => {
    expect(appSource).toMatch(/import DnaMarket from '.\/components\/market\/DnaMarket\.vue'/);
    expect(appSource).toMatch(/<DnaMarket[^>]*currentPage === 'chain'[^>]*mode="chain"/);
    expect(appSource).not.toMatch(/MarketTab/);
  });

  it('stabilizes every catalog sort with canonical item identity', () => {
    const nodes = [
      { id: 'ton:2', createdAt: 1, purchaseCount: 1, accessCount: 1, tonPriceNano: '10' },
      { id: 'ton:1', createdAt: 1, purchaseCount: 1, accessCount: 1, tonPriceNano: '10' },
    ];
    for (const sort of ['latest', 'popular', 'price-asc', 'price-desc']) {
      expect(sortNodes(nodes, sort).map((node) => node.id)).toEqual(['ton:1', 'ton:2']);
    }
  });

  it('authorizes exact composition actions through explicit workspace objects', () => {
    expect(previewsApiSource).toMatch(/lineageOwnership,[\s\S]*ownsContextObject,[\s\S]*ownsLineageObject/);
    expect(previewsApiSource).toMatch(/lineageObjectRef\(db, userId, nodeId\)[\s\S]*contextObjectRef\(db, userId, contextId\)[\s\S]*!ownership\.permissions\.updatePreview/);
    expect(marketApiSource).toMatch(/lineageOwnership,[\s\S]*ownsContextObject,[\s\S]*ownsLineageObject/);
    expect(marketApiSource).toMatch(/mineValue === '1'[\s\S]*requireProvedWallet\(req, userId\)[\s\S]*canonicalTonAddress\(node\.ownerAddress\) === ownerAddress/);
    expect(marketApiSource).toMatch(/marketNodeForUser[\s\S]*permissions\.sellAccess/);
    expect(marketApiSource).toMatch(/marketNodesForUser[\s\S]*lineageObjectRef[\s\S]*contextObjectRef/);
    expect(tonCatalogSource).toMatch(/mintedByUserId: composition\.mintedByUserId \|\| null/);
    expect(marketApiSource).toMatch(/tonGraphScope\(tonDnaId\)[\s\S]*marketNodesForUser\(graph\.nodes[\s\S]*activeAuctions\(projectedNodes\.map[\s\S]*auction: node\.compositionId/);
    expect(marketApiSource).toMatch(/activeAuctions\(compositionIds[\s\S]*where\('compositionId', 'in', scopedCompositionIds/);
    expect(marketApiSource).not.toMatch(/where\('status', '==', 'active'\)\.limit\(100\)/);
    expect(marketApiSource).toMatch(/createAuction[\s\S]*compositionChainLink\(exactObject, contextId\)[\s\S]*permissions\.sellAccess[\s\S]*chainLink\?\.tonDnaId !== tonDnaId/);
    expect(marketApiSource).not.toMatch(/entitlement|gardenCopy|ownershipKey|creatorId !== userId|ownerUserId !== userId/);
  });

  it('returns authoritative user state when an auction settlement is replayed', () => {
    expect(marketApiSource).toMatch(/auction\.status === 'settled'[\s\S]*userId === sellerRef\.id[\s\S]*userId === winnerRef\?\.id[\s\S]*hasVisibleUserChange\(callerSource, callerUser, now\)[\s\S]*bumpUserRevision\(callerUser\)[\s\S]*tx\.set\(caller!\.ref, callerUser\)[\s\S]*userSnapshot\(callerUser, now\)/);
  });

  it('makes auction creation, exact bids, and cancellation semantic replays', () => {
    expect(marketApiSource).toMatch(/action === 'createAuction'[\s\S]*active\.sellerId[\s\S]*active\.openingBid[\s\S]*repeated: true/);
    expect(marketApiSource).toMatch(/activeAuctionId[\s\S]*tx\.get\(db\.collection\('auctions'\)\.doc\(activeAuctionId\)\)[\s\S]*tx\.update\(compositionRef, \{ activeAuctionId: auctionId/);
    expect(marketApiSource).toMatch(/action === 'bid'[\s\S]*auction\.highestBidderId === userId && Number\(auction\.highestBid\) === amount[\s\S]*hasVisibleUserChange[\s\S]*repeated: true/);
    expect(marketApiSource).toMatch(/action === 'cancelAuction'[\s\S]*status === 'canceled'[\s\S]*repeated: true[\s\S]*activeAuctionId: null/);
    expect(marketApiSource.match(/activeAuctionId: null/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('projects DNA card commerce controls through the shared market action states', () => {
    expect(dnaItemSource).toMatch(/projectMarketActions/);
    expect(dnaItemSource).toMatch(/appAccessSeller[\s\S]*item\.canSellAccess === true/);
    expect(dnaItemSource).toMatch(/currentBidEscrow[\s\S]*highestBidderId[\s\S]*projectMarketActions/);
    expect(dnaItemSource).toMatch(/watch\(\(\) => props\.item\.tonPriceNano[\s\S]*priceTon\.value === priceFromNano\(previous\)[\s\S]*priceTon\.value = priceFromNano\(next\)/);
    expect(dnaItemSource).toMatch(/watch\(minimumBid[\s\S]*bidAmount\.value < next[\s\S]*bidAmount\.value = next/);
    expect(dnaItemSource).toMatch(/import \{ auctionMinimumBid \}[\s\S]*bidAmount = ref\(auctionMinimumBid[\s\S]*minimumBid = computed\(\(\) => auctionMinimumBid/);
    expect(dnaItemSource).not.toMatch(/Math\.max\(10, Math\.ceil\(current \* 0\.05\)\)/);
    expect(dnaItemSource).toMatch(/setInterval[\s\S]*now\.value = Date\.now\(\)[\s\S]*clearInterval/);
    expect(dnaItemSource).not.toMatch(/\[props\.item\.creatorId, props\.item\.ownerUserId\]/);
    expect(dnaItemSource).toMatch(/walletOwnsDna[\s\S]*sameTonAddress\(props\.item\.ownerAddress, props\.walletAddress\)/);
    expect(dnaItemSource).toMatch(/:disabled="!actions\.list\.enabled"[\s\S]*:disabled="!actions\.buy\.enabled"[\s\S]*:disabled="!actions\.bid\.enabled"/);
    expect(dnaItemSource).toMatch(/!appAccessSeller[\s\S]*actions\.acquire\.enabled[\s\S]*Add to Lab/);
    expect(dnaItemSource).toMatch(/const trigger = \(action:[\s\S]*if \(!actions\.value\[action\]\.enabled\) return;[\s\S]*emit\(event, \.\.\.args\)/);
    expect(dnaItemSource).not.toMatch(/@click="\$emit\('(buy|price|unlist|auction|bid|settle|cancel)'/);
    expect(dnaMarketSectionSource).toMatch(/chainDisconnected[\s\S]*Connect your TON wallet to view its DNA/);
    expect(dnaMarketSectionSource).toMatch(/chainUnavailable[\s\S]*walletActionReason/);
    expect(dnaMarketSectionSource).toMatch(/No on-chain DNA found for the connected wallet on this network/);
    expect(dnaMarketSectionSource).toMatch(/catalogRecoveryIncomplete/);
    expect(dnaMarketSectionSource).toMatch(/Recovering TON catalog/);
    expect(dnaMarketSectionSource).toMatch(/catalogRecoveryStalled[\s\S]*Retry/);
    expect(dnaMarketSectionSource).toMatch(/requireProvedTonWallet\(tonConnectUI\.account\)[\s\S]*fetchItems\(page,[\s\S]*mine: true/);
    expect(dnaMarketSectionSource).toMatch(/sameTonAddress\(item\.ownerAddress, connectedWalletAddress\.value\)/);
    expect(marketStoreSource).toMatch(/options\.mine \? '&mine=1'/);
    expect(marketStoreSource).toMatch(/readRevision[\s\S]*revision !== readRevision[\s\S]*readAccountId !== accountId\(\)[\s\S]*readAccountId === accountId\(\)[\s\S]*loading\.value = false/);
    expect(marketStoreSource).toMatch(/const accountId = \(\) => String\(mainStore\.profile\?\.id \|\| ''\)[\s\S]*watch\(accountId, resetCatalog, \{ flush: 'sync' \}\)/);
    expect(marketStoreSource).toMatch(/acceptedItems = nextPage === 1[\s\S]*new Map\(acceptedItems\.map\(\(item\) => \[String\(item\.id\), item\]\)\)/);
    expect(marketStoreSource).toMatch(/resetCatalog[\s\S]*readRevision \+= 1[\s\S]*items\.value = \[\][\s\S]*graph\.value = \{ centerId: null/);
    expect(marketStoreSource).toMatch(/CATALOG_CONTINUATION_DELAY_MS[\s\S]*setTimeout[\s\S]*continuation: true/);
    expect(marketStoreSource).toMatch(/catalogRecoveryAdvanced\(previousProgress, nextProgress\)[\s\S]*catalogRecoveryStalled\.value = true/);
    expect(marketStoreSource).toMatch(/stopCatalogRecovery\(\)[\s\S]*catalogProgress\.value = null[\s\S]*watch\(accountId, resetCatalog/);
    expect(dnaMarketSectionSource).toMatch(/watch\(walletConnectionKey[\s\S]*market\.resetCatalog\(\)[\s\S]*if \(!walletProofReady\.value\) return/);
    expect(dnaMarketSectionSource).toMatch(/openGraphSafely[\s\S]*selectedId\.value === id && !market\.graph\.nodes\.length[\s\S]*selectedId\.value = null/);
    expect(dnaMarketSectionSource).toMatch(/openFirstVisibleGraph[\s\S]*view\.value !== 'graph'[\s\S]*selectedId\.value[\s\S]*market\.graph\.nodes\.length[\s\S]*openGraphSafely\(firstId\)/);
    expect(dnaMarketSectionSource).toMatch(/retryRefresh = async[\s\S]*fetchPageSafely\(1\)[\s\S]*openFirstVisibleGraph\(\)/);
    expect(dnaMarketSectionSource).toMatch(/watch\(\(\) => visibleItems\.value\[0\]\?\.id \|\| null[\s\S]*openFirstVisibleGraph\(\)/);
    expect(dnaMarketSectionSource).toMatch(/:wallet-ready="walletActionReady"[\s\S]*:wallet-reason="walletActionReason"/);
    expect(dnaMarketSectionSource).toMatch(/provedWalletAddress[\s\S]*const account = tonConnectUI\.account[\s\S]*tonConnectionState\(account\)[\s\S]*if \(!connection\.ready \|\| !account\) throw new Error\(connection\.reason\)[\s\S]*requireProvedTonWallet\(account\)/);
    expect(dnaMarketSectionSource).toMatch(/setPrice[\s\S]*const ownerAddress = await provedWalletAddress\(\)[\s\S]*setDnaPrice\([^\n]*ownerAddress\)[\s\S]*toggleDnaSale\([^\n]*ownerAddress\)[\s\S]*acquireTon[\s\S]*tonDnaId:item\.tonDnaId/);
    expect(dnaMarketSectionSource).toMatch(/unlist[\s\S]*const ownerAddress = await provedWalletAddress\(\)[\s\S]*toggleDnaSale\([^\n]*ownerAddress\)[\s\S]*acquireTon[\s\S]*tonDnaId:item\.tonDnaId/);
    expect(dnaMarketSectionSource).toMatch(/const acquire = \(item\)[\s\S]*provedWalletAddress\(\)[\s\S]*acquireTon[\s\S]*adopt\(item\.lineageNodeId, acquisition\.context\)/);
    expect(dnaMarketSectionSource).toMatch(/const adopt = async \(nodeId, acquiredContext:[^=]+ = null\)[\s\S]*addAcquiredContext\(nodeId, acquiredContext\.id, acquiredContext\.source\)/);
    expect(dnaMarketSectionSource).not.toMatch(/walletAddress:ownerAddress/);
    expect(dnaMarketSectionSource).toMatch(/const actionBusy = ref\(false\)/);
    expect(dnaMarketSectionSource).toMatch(/await callback\(\)[\s\S]*\} catch\(error\) \{[\s\S]*`\$\{title\} failed`[\s\S]*actionBusy\.value = false;[\s\S]*return;[\s\S]*try \{[\s\S]*await refresh\(\)[\s\S]*Market refresh failed[\s\S]*The action completed[\s\S]*finally[\s\S]*actionBusy\.value = false/);
    expect(dnaMarketSectionSource).toMatch(/:busy="actionBusy"[\s\S]*:wallet-address="connectedWalletAddress"/);
  });
});
