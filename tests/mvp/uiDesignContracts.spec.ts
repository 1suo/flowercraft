import { describe, expect, it } from 'vitest';
import appSource from '../../src/App.vue?raw';
import appHtmlSource from '../../index.html?raw';
import guideHtmlSource from '../../guide.html?raw';
import logoSource from '../../public/logo.svg?raw';
import baseCssSource from '../../src/assets/base.css?raw';
import chemicalRendererSource from '../../src/components/ChemicalRenderer.vue?raw';
import flowerRendererSource from '../../src/components/FlowerRenderer.vue?raw';
import evolutionTabSource from '../../src/components/evolution/EvolutionTab.vue?raw';
import topologyPrimitivePreviewSource from '../../src/components/evolution/TopologyPrimitivePreview.vue?raw';
import gardenSource from '../../src/components/GardenTab.vue?raw';
import actionButtonsSource from '../../src/components/lab/ActionButtons.vue?raw';
import genotypeViewerSource from '../../src/components/lab/GenotypeViewer.vue?raw';
import labPanelSource from '../../src/components/lab/LabPanel.vue?raw';
import plantEvolutionSource from '../../src/components/lab/PlantEvolution.vue?raw';
import phytoLabSource from '../../src/components/lab/PhytoLab.vue?raw';
import appHeaderSource from '../../src/components/layout/AppHeader.vue?raw';
import authenticationGateSource from '../../src/components/layout/AuthenticationGate.vue?raw';
import bottomNavigationSource from '../../src/components/layout/BottomNavigation.vue?raw';
import onboardingCoachSource from '../../src/components/layout/OnboardingCoachMark.vue?raw';
import dnaItemSource from '../../src/components/market/DnaItem.vue?raw';
import leaderboardSource from '../../src/components/social/Leaderboard.vue?raw';
import notificationsSource from '../../src/components/social/Notifications.vue?raw';
import chemicalModalSource from '../../src/components/ui/ChemicalModal.vue?raw';
import iconContainerSource from '../../src/components/ui/IconContainer.vue?raw';
import progressBarSource from '../../src/components/ui/ProgressBar.vue?raw';
import guideAppSource from '../../src/guide/GuideApp.vue?raw';
import mutationPreviewSchedulerSource from '../../src/flower/mutationPreviewScheduler.js?raw';
import sharedMutationRenderSurfaceSource from '../../src/flower/sharedMutationRenderSurface.js?raw';
import { chemistryPalette, designTokens, palette } from '../../src/designTokens.js';
import tailwindConfig from '../../tailwind.config.js';

describe('mobile UI design contracts', () => {
  it('keeps the established JetBrains Mono typography', () => {
    expect(tailwindConfig.theme.extend.fontFamily.mono[0]).toBe('JetBrains Mono');
    expect(tailwindConfig.theme.extend.fontFamily.mono).toContain('monospace');
  });

  it('derives brand color and logo placement from the visible Edenica mark', () => {
    expect(logoSource).toContain('#02fe7f');
    expect(logoSource).toContain('#ff00fe');
    expect(logoSource).toContain('#1a1a1a');
    expect(designTokens.colors.primary).toBe('#02fe7f');
    expect(designTokens.colors.accent).toBe('#ff00fe');
    expect(designTokens.colors.membrane).toBe('#1a1a1a');
    expect(designTokens.glass.border).toBe('rgba(255, 255, 255, 0.14)');
    expect(tailwindConfig.theme.extend.colors.primary).toBe(palette.primary);
    expect(tailwindConfig.theme.extend.colors.pink).toBe(palette.accent);
    expect(tailwindConfig.theme.extend.colors.dark).toBe(palette.dark);
    expect(designTokens.colors.chemistry).toBe(chemistryPalette);
    expect(tailwindConfig.theme.extend.colors.chemistry).toBe(chemistryPalette);
    expect(authenticationGateSource).toMatch(/designTokens\.logo/);
    expect(bottomNavigationSource).toMatch(/item\.brand[\s\S]*designTokens\.logo[\s\S]*id: 'lab'[\s\S]*brand: true/);
    expect(guideAppSource).toMatch(/designTokens\.logo/);
    expect(appHtmlSource).toMatch(/rel="icon"[^>]*href="\/logo\.svg"/);
    expect(guideHtmlSource).toMatch(/rel="icon"[^>]*href="\/logo\.svg"/);
  });

  it('uses flat neutral surfaces instead of muddy green, glows, or decorative gradients', () => {
    expect(palette.dark[900]).toBe('#1a1a1a');
    expect(palette.dark[950]).toBe('#0d0d0d');
    expect(JSON.stringify(palette)).not.toContain('#78bd3d');
    expect(baseCssSource).not.toMatch(/radial-gradient|shadow-glow/);
    expect(progressBarSource).not.toMatch(/gradient/);
    expect(iconContainerSource).not.toMatch(/glow/i);
    expect(gardenSource).toMatch(/designTokens\.renderer\.gardenSelectionOutline/);
    expect(gardenSource).not.toMatch(/gardenSelectionEmissive|0xafe276|0x294a18/);
  });

  it('assigns action color by intent and severity', () => {
    expect(actionButtonsSource).toMatch(/fc-control-accent[^\"]*action-mutate/);
    expect(actionButtonsSource).toMatch(/fc-control-primary[^\"]*action-keep/);
    expect(actionButtonsSource).toMatch(/fc-control-growth[^\"]*action-grow-ten/);
    expect(actionButtonsSource).toMatch(/fc-control-commerce-primary[^\"]*action-refill/);
    expect(actionButtonsSource).toMatch(/class="action-coin-icon"[\s\S]*<i\/><i\/><i\/><i\/>[\s\S]*action-value/);
    expect(gardenSource).toMatch(/class="flower-detail fc-surface-strong"[\s\S]*fc-control-chain fc-control-chain-primary/);
    expect(gardenSource).toMatch(/\.flower-detail-actions > \.fc-icon-button[^}]*h-10 w-10/);
    expect(gardenSource).toContain(":class=\"{ 'fc-control-danger-primary': removeConfirm }\"");
    expect(gardenSource).toMatch(/lot-control fc-control fc-control-commerce-primary/);
    expect(gardenSource).not.toMatch(/<span>Place<\/span>|openFreeLot/);
    expect(dnaItemSource).toMatch(/fc-control-chain-primary[\s\S]*Buy for/);
    expect(dnaItemSource).toMatch(/fc-control-commerce-primary[\s\S]*Start auction/);
    expect(dnaItemSource).toMatch(/fc-control-commerce-primary[\s\S]*Place bid/);
    expect(labPanelSource).toMatch(/Mutate chemistry[\s\S]*mutationContextEnabled/);
    expect(phytoLabSource).toMatch(/lineageStore\.commitMutationCandidate\(\{[\s\S]*contextOverrideSource/);
    expect(phytoLabSource).toMatch(/createMutationBatch\(persistedNode,\s*selection\.flower\)/);
    expect(plantEvolutionSource).toMatch(/v-else-if="!mutationMode"/);
    expect(phytoLabSource).toMatch(/mutationCandidates\.value = \[\][\s\S]*await waitForRendererContextRelease\(\)[\s\S]*createMutationBatch/);
    expect(plantEvolutionSource).toMatch(/<canvas[\s\S]*mutation-grid-canvas[\s\S]*shared-render-surface="mutationRenderSurface"/);
    expect(sharedMutationRenderSurfaceSource.match(/new THREE\.WebGLRenderer/g)).toHaveLength(1);
    expect(sharedMutationRenderSurfaceSource).toMatch(/setScissorTest\(true\)[\s\S]*setViewport[\s\S]*setScissor/);
    expect(sharedMutationRenderSurfaceSource).toMatch(/catch \(error\)[\s\S]*publishState\('failed'/);
    expect(sharedMutationRenderSurfaceSource).toMatch(/surfaceStatus === 'failed'[\s\S]*return null/);
    expect(flowerRendererSource).toMatch(/releaseSettledMutationPhysics[\s\S]*postMessage\(\{ type: 'dispose' \}\)[\s\S]*xpbdGpuDevice\.destroy/);
    expect(mutationPreviewSchedulerSource).toMatch(/pointer: coarse[\s\S]*waiting\.sort[\s\S]*right\.priority - left\.priority[\s\S]*active < limit/);
    expect(plantEvolutionSource).toMatch(/mutation-preview-priority="tile\.parent \? 1 : 0"/);
    expect(onboardingCoachSource).toMatch(/grow-first[\s\S]*mutate-first[\s\S]*garden-next/);
    expect(onboardingCoachSource).toMatch(/target instanceof Element[\s\S]*closest\('\.onboarding-layer'\)/);
    expect(bottomNavigationSource).toMatch(/data-onboarding-target[\s\S]*garden-next/);
    expect(leaderboardSource).toMatch(/class="fc-control"[\s\S]*>Retry</);
    expect(notificationsSource).toMatch(/class="fc-control"[\s\S]*>Retry</);
  });

  it('surfaces live evolution state in the controls at every viewport', () => {
    expect(evolutionTabSource).toContain(":class=\"{ active: evaluatorRunning, pending: evaluatorStopping }\"");
    expect(evolutionTabSource).toContain(":disabled=\"controlBusy || evaluatorRunning || evaluatorStopping\"");
    expect(evolutionTabSource).toContain(":disabled=\"controlBusy || !evaluatorRunning\"");
    expect(evolutionTabSource).toMatch(/if \(evaluatorRunning\.value\) return 'Running'/);
    expect(evolutionTabSource).toMatch(/if \(evaluatorPaused\.value\) return 'Resume'/);
    expect(evolutionTabSource).toMatch(/metric-label">Eval[\s\S]*progress\.evaluated/);
    expect(evolutionTabSource).toMatch(/Archive Elites · \{\{ archiveStatus\.occupiedNiches/);
    expect(evolutionTabSource).toMatch(/v-model="freshStart"[\s\S]*Fresh start/);
    expect(evolutionTabSource).toContain("key: 'maximumPartPercent'");
    expect(evolutionTabSource).toContain("key: 'minimumFacesPerBoundaryEdge'");
    expect(evolutionTabSource).toContain("key: 'minimumTopologyFitScore'");
    expect(evolutionTabSource).toContain("key: 'branchingHalfScore'");
    expect(evolutionTabSource).toContain("key: 'minimumCutRingDiameter'");
    expect(evolutionTabSource).toContain("key: 'targetCutRingDiameter'");
    expect(evolutionTabSource).toContain("key: 'minimumArchiveAreaPercent'");
    expect(evolutionTabSource).toContain('scores?.branchingSimplicity');
    expect(evolutionTabSource).toContain('scores?.cutRingThickness');
    expect(evolutionTabSource).toMatch(/const livePreviewCandidate = computed[\s\S]*status\.value\?\.champion[\s\S]*status\.value\?\.current/);
    expect(evolutionTabSource).toContain("if (status.value) return Array.isArray(liveBest) ? liveBest : []");
    expect(evolutionTabSource).toMatch(/unclassified[\s\S]*nearest \$\{part\?\.nearestFamily/);
    expect(evolutionTabSource).toMatch(/reference \$\{fit\.family[\s\S]*fit\.evidence/);
    expect(evolutionTabSource).toMatch(/All regions[\s\S]*selectedParts\.length === 1 \? 'region' : 'regions'/);
    expect(evolutionTabSource).toMatch(/part\.separation\.evidence[\s\S]*mapped loop/);
    expect(evolutionTabSource).toMatch(/part\.faceCount[\s\S]*partFaceShare\(part\)/);
    expect(evolutionTabSource).toMatch(/rawTipCount > 1[\s\S]*persistent \/ \{\{ part\.topology\.rawTipCount \}\} raw tips[\s\S]*branchy/);
    expect(evolutionTabSource).toMatch(/archiveEligible[\s\S]*hardEligible \? 'fit gate' : 'topology'/);
    expect(evolutionTabSource).toContain('<TopologyPrimitivePreview');
    expect(evolutionTabSource).toContain('class="part-list custom-scrollbar"');
    expect(evolutionTabSource).toMatch(/\.part-panel[\s\S]*flex[\s\S]*overflow-hidden/);
    expect(evolutionTabSource).toMatch(/\.part-list[\s\S]*overflow-y-auto/);
    expect(evolutionTabSource).toMatch(/--part-depth[\s\S]*partDepth\(part\)/);
    expect(topologyPrimitivePreviewSource).toContain('new THREE.Mesh');
    expect(topologyPrimitivePreviewSource).toContain('new THREE.WireframeGeometry');
    expect(topologyPrimitivePreviewSource).toContain('createFlowerSurfaceMaterial');
    expect(topologyPrimitivePreviewSource).toContain('addFlowerStudioLights');
    expect(topologyPrimitivePreviewSource).toContain('renderer.outputColorSpace = THREE.SRGBColorSpace');
    expect(topologyPrimitivePreviewSource).toContain('renderer.toneMapping = THREE.ACESFilmicToneMapping');
    expect(topologyPrimitivePreviewSource).toContain('opening.role === \'inlet\'');
    expect(topologyPrimitivePreviewSource).toContain('`${faces}/${sourceFaces} tri`');
    expect(topologyPrimitivePreviewSource).toContain('sourceVertexCount');
    expect(topologyPrimitivePreviewSource).toContain('qmin');
    expect(topologyPrimitivePreviewSource).toContain('excessAbsoluteCharge');
    expect(topologyPrimitivePreviewSource).toContain('% shape');
    expect(topologyPrimitivePreviewSource).toContain('OrbitControls');
    expect(topologyPrimitivePreviewSource).toMatch(/reference\.nodes[\s\S]*reference\.indices/);
    expect(flowerRendererSource).toMatch(/morphologyTreeLines[\s\S]*morphologyTreeNodes/);
    expect(flowerRendererSource).toMatch(/overlay\.treeEdges[\s\S]*edge\.loopVertexIds/);
    expect(flowerRendererSource).toMatch(/parent, loopCenter[\s\S]*loopCenter, child/);
  });

  it('lets the shell own vertical safe areas and page height', () => {
    expect(appSource).toMatch(/\.app[\s\S]*h-\[100dvh\]/);
    expect(appSource).toMatch(/\.main-content[\s\S]*min-h-0/);
    expect(appHeaderSource).toMatch(/env\(safe-area-inset-top\)/);
    expect(bottomNavigationSource).toMatch(/env\(safe-area-inset-bottom\)/);
    expect(phytoLabSource).toMatch(/--lab-lineage-top: 0\.75rem/);
    expect(phytoLabSource).toMatch(/--lab-bottom-action-inset: 1rem/);
  });

  it('uses icon-only close controls when the cross already communicates close', () => {
    expect(chemicalModalSource).toMatch(/aria-label="Close molecule details"[\s\S]*<X/);
    expect(chemicalModalSource).not.toMatch(/Acknowledge Record|>\s*Close\s*</);
    expect(chemicalRendererSource).toMatch(/aria-label="Close session contexts"[\s\S]*<X/);
    expect(chemicalRendererSource).not.toMatch(/Molecular insight|No saved contexts/);
  });

  it('uses solid shared surfaces for active detail panels', () => {
    expect(genotypeViewerSource).toMatch(/fc-surface-strong/);
    expect(genotypeViewerSource).not.toMatch(/bg-glass-bg|backdrop-blur-glass|shadow-glow/);
  });
});
