import { describe, expect, it } from 'vitest';
import marketApiSource from '../../api/market.ts?raw';
import tonCatalogSource from '../../api/_utils/tonCatalog.ts?raw';
import marketStoreSource from '../../src/store/marketStore.js?raw';
import previewApiSource from '../../api/previews.ts?raw';
import flowerRendererSource from '../../src/components/FlowerRenderer.vue?raw';

describe('chain-backed TON catalog and previews', () => {
  it('discovers DNA from TON instead of requiring an attached lineage projection', () => {
    expect(marketApiSource).toMatch(/tonCatalog\(\)/);
    expect(tonCatalogSource).toMatch(/getGetNextDnaId\(\)/);
    expect(tonCatalogSource).toMatch(/getGetDnaById\(BigInt\(id\)\)/);
    expect(tonCatalogSource).toMatch(/matchingLineageNode/);
  });

  it('loads graph scopes by TON DNA id', () => {
    expect(marketApiSource).toMatch(/tonGraphScope\(tonDnaId\)/);
    expect(marketStoreSource).toMatch(/\/api\/market\?graph=/);
    expect(tonCatalogSource).toMatch(/parentTonDnaIds/);
  });

  it('captures bounded WebP previews and authenticates their upload', () => {
    expect(flowerRendererSource).toMatch(/captureThumbnail/);
    expect(flowerRendererSource).toMatch(/image\/webp/);
    expect(previewApiSource).toMatch(/requireTelegramUser/);
    expect(previewApiSource).toMatch(/storePrivatePreview/);
  });
});
