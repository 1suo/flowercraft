import { describe, expect, it } from 'vitest';
import flowerRendererSource from '../../src/components/FlowerRenderer.vue?raw';
import flowerThumbnailSource from '../../src/components/ui/FlowerThumbnail.vue?raw';
import lineageTreeDialogSource from '../../src/components/lab/LineageTreeDialog.vue?raw';
import phylogeneticTreeSource from '../../src/components/lab/PhylogeneticTree.vue?raw';
import phytoLabSource from '../../src/components/lab/PhytoLab.vue?raw';
import dnaItemSource from '../../src/components/market/DnaItem.vue?raw';
import lineageGraphSource from '../../src/components/market/LineageGraph.vue?raw';
import previewStoreSource from '../../src/store/previewStore.js?raw';

describe('flower preview client wiring', () => {
  it('captures the root surface through the shared 256px composer profile', () => {
    expect(flowerRendererSource).toMatch(/FLOWER_PREVIEW_SIZE/);
    expect(flowerRendererSource).toMatch(/analyzeRootComponent\(nodes, links\)\.rootIds/);
    expect(flowerRendererSource).toMatch(/hasRenderableTriangle/);
    expect(flowerRendererSource).toMatch(/createFlowerComposer\(renderer, scene, thumbCamera, size, size, 1\)/);
    expect(flowerRendererSource).toMatch(/composer\.setSize\(size, size\)/);
    expect(flowerRendererSource).toMatch(/composer\.renderToScreen = false/);
    expect(flowerRendererSource).toMatch(/outputPass\.enabled = false[\s\S]*outputPass\.render\([\s\S]*captureTarget,[\s\S]*composer\.readBuffer/);
    expect(flowerRendererSource).not.toMatch(/composer\.reset\(captureTarget\)/);
    expect(flowerRendererSource).toMatch(/camera\.visible = false[\s\S]*composer\.render\(\)[\s\S]*camera\.visible = previousCameraVisible/);
    expect(flowerRendererSource).toMatch(/readRenderTargetPixelsAsync[\s\S]*catch[\s\S]*readRenderTargetPixels/);
    expect(flowerRendererSource).toMatch(/index % 4 !== 3 && channel > 0/);
    expect(flowerRendererSource).toMatch(/thumbnailCaptureActive[\s\S]*if \(thumbnailCaptureActive\) return/);
  });

  it('uses every bounded adaptive WebP quality until one fits', () => {
    expect(flowerRendererSource).toMatch(/for \(const quality of FLOWER_PREVIEW_QUALITIES\)/);
    expect(flowerRendererSource).toMatch(/blob\.size <= FLOWER_PREVIEW_MAX_BYTES/);
    expect(flowerRendererSource).not.toMatch(/const size = 128/);
  });

  it('keeps the exact-composition local blob ahead of a remote URL', () => {
    expect(previewStoreSource).toMatch(/compositionKey = \(nodeId, contextId\)/);
    expect(previewStoreSource).toMatch(/const urlFor = \(nodeId, contextId\)/);
    expect(previewStoreSource).toMatch(/remoteThumbnailUrl: result\.thumbnailUrl \|\| null,[\s\S]*thumbnailUrl: localUrl/);
    expect(previewStoreSource).not.toMatch(/setUrl\(nodeId, contextId, result\.thumbnailUrl\)/);
    expect(flowerThumbnailSource).toMatch(/previews\.urlFor\(props\.nodeId, props\.contextId\) \|\| props\.src/);
  });

  it('passes context identity to every thumbnail and keeps graph previews square', () => {
    for (const source of [phylogeneticTreeSource, lineageTreeDialogSource, dnaItemSource, lineageGraphSource]) {
      expect(source).toMatch(/:context-id=/);
    }
    expect(lineageGraphSource).toMatch(/\.graph-thumbnail \{ @apply h-20 w-20; \}/);
  });

  it('does not duplicate explicit captures and requires a preview before Garden placement', () => {
    expect(phytoLabSource).toMatch(/hasDraft\.value \|\| actionBusy\.value \|\| minting\.value/);
    expect(phytoLabSource).toMatch(/scheduledNodeId[\s\S]*scheduledContextId[\s\S]*minting\.value[\s\S]*capturePreview/);
    expect(phytoLabSource).toMatch(/minting\.value = true;[\s\S]*window\.clearTimeout\(specimenSaveTimer\)/);
    expect(phytoLabSource).toMatch(/ensurePersisted\(savedNode\.id\)[\s\S]*capturePreview\(savedNode/);
    expect(phytoLabSource).toMatch(/bakeActiveToGarden[\s\S]*capturePreview\([\s\S]*\{ required: true \}/);
  });
});
