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

  it('authorizes mutable lineage market actions through lineage ownership evidence', () => {
    expect(previewsApiSource).toMatch(/import \{ lineageOwnership \}[\s\S]*contracts\/lineage/);
    expect(previewsApiSource).toMatch(/lineageOwnership\(node, userId,[\s\S]*localGarden: locallyStored[\s\S]*!ownership\.permissions\.updatePreview/);
    expect(marketApiSource).toMatch(/import \{ lineageOwnership \}[\s\S]*contracts\/lineage/);
    expect(marketApiSource).toMatch(/requestedOwner[\s\S]*canonicalTonAddress\(requestedOwner\)[\s\S]*canonicalTonAddress\(node\.ownerAddress\) === ownerAddress/);
    expect(marketApiSource).toMatch(/marketNodeForUser[\s\S]*permissions\.sellAccess/);
    expect(marketApiSource).toMatch(/marketNodesForUser[\s\S]*db\.getAll[\s\S]*mintedByUserId: lineage\.mintedByUserId/);
    expect(tonCatalogSource).toMatch(/record\.mintedByUserId = node\.mintedByUserId/);
    expect(marketApiSource).toMatch(/tonGraphScope\(tonDnaId\)[\s\S]*marketNodesForUser\(graph\.nodes[\s\S]*activeAuctions\(projectedNodes\.map[\s\S]*auction: node\.lineageNodeId/);
    expect(marketApiSource).toMatch(/activeAuctions\(nodeIds[\s\S]*where\('nodeId', 'in', scopedNodeIds\)/);
    expect(marketApiSource).not.toMatch(/where\('status', '==', 'active'\)\.limit\(100\)/);
    expect(marketApiSource).toMatch(/lineageOwnership\(node\.data\(\), userId,[\s\S]*gardenCopy: gardenDoc\.exists[\s\S]*!ownership\.permissions\.sellAccess/);
    expect(marketApiSource).not.toMatch(/ownership\.localOwner/);
    expect(marketApiSource).not.toMatch(/node\.data\(\)\?\.creatorId !== userId && node\.data\(\)\?\.ownerUserId !== userId/);
  });

  it('returns authoritative user state when an auction settlement is replayed', () => {
    expect(marketApiSource).toMatch(/auction\.status === 'settled'[\s\S]*userId === sellerRef\.id[\s\S]*userId === winnerRef\?\.id[\s\S]*hasVisibleUserChange\(callerSource, callerUser, now\)[\s\S]*bumpUserRevision\(callerUser\)[\s\S]*tx\.set\(caller!\.ref, callerUser\)[\s\S]*userSnapshot\(callerUser, now\)/);
  });

  it('makes auction creation, exact bids, and cancellation semantic replays', () => {
    expect(marketApiSource).toMatch(/action === 'createAuction'[\s\S]*active\.sellerId[\s\S]*active\.openingBid[\s\S]*repeated: true/);
    expect(marketApiSource).toMatch(/activeAuctionId[\s\S]*tx\.get\(db\.collection\('auctions'\)\.doc\(activeAuctionId\)\)[\s\S]*tx\.update\(nodeRef, \{ activeAuctionId: auctionId/);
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
    expect(dnaItemSource).toMatch(/const trigger = \(action:[\s\S]*if \(!actions\.value\[action\]\.enabled\) return;[\s\S]*emit\(event, \.\.\.args\)/);
    expect(dnaItemSource).not.toMatch(/@click="\$emit\('(buy|price|unlist|auction|bid|settle|cancel)'/);
    expect(dnaMarketSectionSource).toMatch(/chainDisconnected[\s\S]*Connect your TON wallet to view its DNA/);
    expect(dnaMarketSectionSource).toMatch(/chainUnavailable[\s\S]*walletConnection\.reason/);
    expect(dnaMarketSectionSource).toMatch(/No on-chain DNA found for the connected wallet on this network/);
    expect(dnaMarketSectionSource).toMatch(/fetchItems\(page,[\s\S]*ownerAddress: connectedWalletAddress\.value/);
    expect(dnaMarketSectionSource).toMatch(/sameTonAddress\(item\.ownerAddress, connectedWalletAddress\.value\)/);
    expect(marketStoreSource).toMatch(/ownerAddress=\$\{encodeURIComponent\(options\.ownerAddress\)\}/);
    expect(marketStoreSource).toMatch(/readRevision[\s\S]*revision !== readRevision[\s\S]*readAccountId !== accountId\(\)[\s\S]*readAccountId === accountId\(\)[\s\S]*loading\.value = false/);
    expect(marketStoreSource).toMatch(/const accountId = \(\) => String\(mainStore\.profile\?\.id \|\| ''\)[\s\S]*watch\(accountId, resetCatalog, \{ flush: 'sync' \}\)/);
    expect(marketStoreSource).toMatch(/acceptedItems = nextPage === 1[\s\S]*new Map\(acceptedItems\.map\(\(item\) => \[String\(item\.id\), item\]\)\)/);
    expect(marketStoreSource).toMatch(/resetCatalog[\s\S]*readRevision \+= 1[\s\S]*items\.value = \[\][\s\S]*graph\.value = \{ centerId: null/);
    expect(dnaMarketSectionSource).toMatch(/watch\(walletConnectionKey[\s\S]*market\.resetCatalog\(\)[\s\S]*if \(!walletConnection\.value\.ready\) return/);
    expect(dnaMarketSectionSource).toMatch(/:wallet-ready="walletConnection\.ready"[\s\S]*:wallet-reason="walletConnection\.reason"/);
    expect(dnaMarketSectionSource).toMatch(/readyWalletAddress[\s\S]*const account = tonConnectUI\.account[\s\S]*tonConnectionState\(account\)[\s\S]*if \(!connection\.ready \|\| !account\) throw new Error\(connection\.reason\)/);
    expect(dnaMarketSectionSource).toMatch(/setPrice[\s\S]*const ownerAddress = readyWalletAddress\(\)[\s\S]*setDnaPrice\([^\n]*ownerAddress\)[\s\S]*toggleDnaSale\([^\n]*ownerAddress\)[\s\S]*walletAddress:ownerAddress/);
    expect(dnaMarketSectionSource).toMatch(/unlist[\s\S]*const ownerAddress = readyWalletAddress\(\)[\s\S]*toggleDnaSale\([^\n]*ownerAddress\)[\s\S]*walletAddress:ownerAddress/);
    expect(dnaMarketSectionSource).toMatch(/const actionBusy = ref\(false\)/);
    expect(dnaMarketSectionSource).toMatch(/await callback\(\)[\s\S]*\} catch\(error\) \{[\s\S]*`\$\{title\} failed`[\s\S]*actionBusy\.value = false;[\s\S]*return;[\s\S]*try \{[\s\S]*await refresh\(\)[\s\S]*Market refresh failed[\s\S]*The action completed[\s\S]*finally[\s\S]*actionBusy\.value = false/);
    expect(dnaMarketSectionSource).toMatch(/:busy="actionBusy"[\s\S]*:wallet-address="connectedWalletAddress"/);
  });
});
