import { describe, expect, it } from 'vitest';
import rendererSource from '../../src/components/FlowerRenderer.vue?raw';
import phytoLabSource from '../../src/components/lab/PhytoLab.vue?raw';
import bioWorkerSource from '../../src/flower/bioWorker.js?raw';
import gardenStoreSource from '../../src/store/gardenStore.js?raw';
import gardenTabSource from '../../src/components/GardenTab.vue?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';
import specimenRepositorySource from '../../src/store/specimenRepository.js?raw';
import lineageApiSource from '../../api/lineages.ts?raw';
import relaxationWorkerSource from '../../src/flower/specimenRelaxationWorker.js?raw';
import appSource from '../../src/App.vue?raw';
import chemistryTabSource from '../../src/components/ChemistryTab.vue?raw';
import marketSource from '../../src/components/market/DnaMarket.vue?raw';
import socialSource from '../../src/components/social/SocialHub.vue?raw';
import gameApiSource from '../../api/game.ts?raw';
import actionButtonsSource from '../../src/components/lab/ActionButtons.vue?raw';
import phylogeneticTreeSource from '../../src/components/lab/PhylogeneticTree.vue?raw';
import labPanelSource from '../../src/components/lab/LabPanel.vue?raw';
import lineageTreeDialogSource from '../../src/components/lab/LineageTreeDialog.vue?raw';
import bottomNavigationSource from '../../src/components/layout/BottomNavigation.vue?raw';
import contextChemistryEditorSource from '../../src/components/lab/ContextChemistryEditor.vue?raw';
import periodicTableSource from '../../src/components/lab/PeriodicTable.vue?raw';

describe('non-destructive lineage and Garden persistence', () => {
  it('keeps one persistent TonConnect header outside tab lifecycles', () => {
    expect(appSource.match(/<AppHeader\b/g)).toHaveLength(1);
    expect(appSource).toMatch(/<template v-else>[\s\S]*<AppHeader\b[\s\S]*<main class="main-content">/);
    for (const tabSource of [phytoLabSource, chemistryTabSource, marketSource, socialSource]) {
      expect(tabSource).not.toMatch(/<AppHeader\b/);
    }
  });

  it('captures biology and relaxation only at the same topology revision', () => {
    expect(bioWorkerSource).toMatch(/type: 'snapshot'[\s\S]*graphData: flower\.getGraphData\(\)/);
    expect(rendererSource).toMatch(/targetTopology = buildGraphTopologySignature\(captured\.graphData\)[\s\S]*buildGraphTopologySignature\(graphData\.value\) !== targetTopology[\s\S]*throw new Error/);
  });

  it('enumerates local lineage records before merging the server catalog', () => {
    expect(specimenRepositorySource).toMatch(/objectStore\(STORE_NAME\)\.getAll\(\)/);
    expect(lineageStoreSource).toMatch(/localRecords = await listSpecimens[\s\S]*lineageAction\('listUserLineages'\)/);
    expect(specimenRepositorySource).toMatch(/toPlainJson[\s\S]*specimen: toPlainJson\(specimen\)[\s\S]*lineage: toPlainJson\(lineage\)/);
    expect(rendererSource).toMatch(/restoredSnapshot[\s\S]*JSON\.parse\(JSON\.stringify\(props\.flower\.previewSpecimenSnapshot\.biology\)\)/);
  });

  it('never clears retained lineages or replaces the Garden inventory wholesale', () => {
    expect(phytoLabSource).not.toMatch(/lineageStore\.reset\(\)/);
    expect(gardenStoreSource).toMatch(/new Map\(locallyStored[\s\S]*merged\.set\(item\.nodeId/);
    expect(gardenStoreSource).toMatch(/syncState: 'pending'[\s\S]*lineageAction\('saveGarden'/);
  });

  it('keeps branch descendants visible and synchronizes local specimens before placement', () => {
    expect(lineageStoreSource).toMatch(/branchTipNodeId[\s\S]*displayPath = computed/);
    expect(lineageStoreSource).toMatch(/if \(!displayPath\.value\.some[\s\S]*branchTipNodeId\.value = nodeId/);
    expect(gardenStoreSource).toMatch(/const inventory = computed[\s\S]*specimen\?\.bakedMesh[\s\S]*localOnly: true/);
    expect(gardenStoreSource).toMatch(/if \(slotIndex !== null && !serverItem\?\.serverSynced[\s\S]*lineageAction\('saveGarden'[\s\S]*lineageAction\('setGardenSlot'/);
    expect(lineageStoreSource).toMatch(/ensurePersisted = async[\s\S]*primaryParentNodeId\) await ensurePersisted[\s\S]*lineageAction\('claimLocalNode'[\s\S]*not persisted\|not found[\s\S]*lineageAction\('saveNode'/);
    expect(gardenStoreSource).toMatch(/ensurePersisted\(node\.id\)[\s\S]*lineageAction\('saveGarden'/);
  });

  it('keeps minted DNA canonical while users own independent copies and local branches', () => {
    const acquireTonSource = lineageApiSource.match(/if \(action === 'acquireTon'\)([\s\S]*?)if \(action === 'loadNode'\)/)?.[1] || '';
    expect(lineageStoreSource).toMatch(/for \(let pathIndex = 0; pathIndex < localPath\.length; pathIndex \+= 1\)[\s\S]*if \(node\.tonDnaId !== null && node\.tonDnaId !== undefined\) continue;/);
    expect(lineageApiSource).toMatch(/locallyOwned = owned\.docs\.filter\([\s\S]*\.tonDnaId === null/);
    expect(lineageApiSource).toMatch(/minted_node_immutable/);
    expect(lineageApiSource).toMatch(/hasCopy = node\.creatorId === userId \|\| entitlementDoc\.exists \|\| gardenDoc\.exists/);
    expect(lineageApiSource).toMatch(/tonDnaId,[\s\S]{0,180}ownerUserId: null/);
    expect(acquireTonSource).not.toMatch(/ownerUserId: userId/);
    expect(acquireTonSource).toMatch(/existingEntitlement\.exists \? 0 : 1/);
  });

  it('reconciles stale retained UUIDs without surfacing ownership conflicts', () => {
    expect(lineageApiSource).toMatch(/payload\.reconcileLocal !== false/);
    expect(lineageApiSource).toMatch(/canonicalized: true/);
    expect(lineageApiSource).toMatch(/replacesNodeId = requestedNodeId[\s\S]*nodeId = crypto\.randomUUID\(\)/);
    expect(lineageStoreSource).toMatch(/const rekeyLocalNode = async[\s\S]*candidate\.parentNodeIds = candidate\.parentNodeIds\.map[\s\S]*selectedNodeId\.value = newId/);
    expect(lineageStoreSource.match(/reconcileLocal: true/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('uses retained Garden access and resolved lineage ids for placement', () => {
    expect(lineageApiSource).toMatch(/hasAccess = node\.creatorId === userId[\s\S]*entitlementDoc\.exists \|\| existingGardenDoc\.exists/);
    expect(gardenStoreSource).toMatch(/persistedNode = await lineageStore\.ensurePersisted\(node\.id\)[\s\S]*placementNodeId = persistedNode\.id[\s\S]*nodeId: placementNodeId/);
    expect(gardenStoreSource).toMatch(/lineageAction\('setGardenSlot', \{ nodeId: placementNodeId, slotIndex \}\)/);
  });

  it('treats every retained Garden record as a user copy across bootstrap, loading, and branching', () => {
    expect(lineageApiSource).toMatch(/action === 'listUserLineages'[\s\S]*gardenCopies[\s\S]*userRef\.collection\('garden'\)/);
    expect(lineageApiSource).toMatch(/parentGardenRefs[\s\S]*gardenCopies[\s\S]*retainedCopy[\s\S]*!retainedCopy/);
    expect(lineageApiSource).toMatch(/action === 'loadNode'[\s\S]*lineageOwnership\(node, userId,[\s\S]*permissions\.view/);
    expect(lineageStoreSource).toMatch(/const resolvedId = saved\.node\.id !== node\.id[\s\S]*nodes\.value\[resolvedId\]/);
  });

  it('records each confirmed creator mint idempotently from authoritative TON attachment', () => {
    expect(gameApiSource).toMatch(/mintedNodeId = action === 'recordMint'[\s\S]*`mint-\$\{mintedNodeId\}`/);
    expect(gameApiSource).toMatch(/case 'recordMint':[\s\S]*mint_not_confirmed[\s\S]*mint_creator_required/);
    expect(lineageStoreSource).toMatch(/gameAction\('recordMint',[\s\S]*`mint-\$\{node\.id\}`/);
  });

  it('canonicalizes equivalent genotype encodings before identity checks', () => {
    expect(lineageApiSource).toMatch(/function canonicalGenotypeHex[\s\S]*typeof value !== 'string'[\s\S]*\/\^\[0-9a-f\]\+\$\/[\s\S]*Genotype\.fromHexString\(raw\)\.toHexString\(\)/);
    expect(lineageApiSource).not.toMatch(/asString\(value, 'genotype'/);
    expect(lineageApiSource).toMatch(/action === 'claimLocalNode'[\s\S]*Promise\.all\(\[tx\.get\(nodeRef\), tx\.get\(gardenRef\)\]\)[\s\S]*ownsLegacyNode = String\(node\.creatorId\) === userId[\s\S]*gardenDoc\.data\(\)\?\.protection === 'local'[\s\S]*if \(!node\.ownershipKeyHash && !ownsLegacyNode/);
    expect(lineageApiSource).toMatch(/!node\.ownershipKeyHash && ownsLegacyNode && retainedGenotype[\s\S]*\? retainedGenotype/);
    expect(lineageApiSource).toMatch(/function comparableGenotypeHex[\s\S]*catch \{[\s\S]*value\.trim\(\)/);
    expect(lineageApiSource).toMatch(/action === 'saveNode'[\s\S]*genotypeHex = comparableGenotypeHex\(payload\.genotypeHex\)/);
    expect(lineageApiSource).not.toMatch(/action === 'saveNode'[\s\S]{0,120}canonicalGenotypeHex\(payload\.genotypeHex\)/);
    expect(lineageApiSource).toMatch(/if \(existingNode\.exists\)[\s\S]*hasOwnershipKey = Boolean\(existing\.ownershipKeyHash && existing\.ownershipKeyHash === keyHash\)[\s\S]*if \(!ownsExistingNode && !hasOwnershipKey\) throw new ApiError\(409, 'node_id_conflict'/);
    expect(lineageApiSource).toMatch(/existing\.ownershipKeyHash !== keyHash && !ownsExistingNode[\s\S]*ownerUserId: userId,[\s\S]*ownershipKeyHash: keyHash/);
  });

  it('keeps the locally hydrated Garden usable when server reconciliation fails', () => {
    expect(gardenStoreSource).toMatch(/localStateHydrated = true[\s\S]*catch \(cause\) \{[\s\S]*if \(localStateHydrated\)[\s\S]*error\.value = ''[\s\S]*return items\.value/);
    expect(gardenStoreSource).not.toMatch(/cached\.items\.map[\s\S]*\.filter\(\(item\) => item\.bakedMesh\)/);
  });

  it('keeps relaxed coordinates client-only and reconstructs missing Garden meshes', () => {
    expect(lineageApiSource).toMatch(/function serverGardenRecord[\s\S]*bakedMesh: _bakedMesh[\s\S]*version: 1, biology: rawSpecimen\.biology/);
    expect(lineageApiSource).not.toMatch(/record = \{[\s\S]{0,900}\bbakedMesh,/);
    expect(gardenStoreSource).toMatch(/specimen: toServerSpecimenRecord\(durableSpecimen\)/);
    expect(gardenStoreSource.match(/specimen: toServerSpecimenRecord\(durableSpecimen\)/g)).toHaveLength(2);
    expect(relaxationWorkerSource).toMatch(/hydrateFlowerSnapshot\(biology\)[\s\S]*prepareTopologyHandoff[\s\S]*new PhysicsXPBD[\s\S]*physics\.tick\(1\)[\s\S]*encodeBakedMesh/);
    expect(gardenStoreSource).toMatch(/new Worker\(new URL\('\.\.\/flower\/specimenRelaxationWorker\.js'/);
  });

  it('uses plain worker payloads and keeps current Garden meshes out of the retained target cache', () => {
    expect(gardenStoreSource).toMatch(/postMessage\(\{ nodeId: item\.nodeId, biology: toPlainJson\(item\.specimen\.biology\) \}\)/);
    expect(gardenStoreSource).toMatch(/postMessage\(\{ nodeId: item\.nodeId, biology: toPlainJson\(biology\), steps, initialize \}\)/);
    expect(gardenStoreSource).toMatch(/retainedTargetMesh \|\| previous\?\.targetBakedMesh/);
    expect(gardenStoreSource).toMatch(/cachedTargetAge === targetAge/);
    expect(gardenStoreSource).not.toMatch(/targetBakedMesh: lineage \? \(item\.targetBakedMesh \|\| item\.bakedMesh\)/);
  });

  it('updates nested Garden biology through the top-level JSONB contract', () => {
    expect(gameApiSource).toMatch(/const gardenSpecimen = garden\.gardenSpecimen\?\.biology[\s\S]*biology: \{[\s\S]*particles: \[\],[\s\S]*seeds: \[\]/);
    expect(gameApiSource).toMatch(/tx\.update\(gardenDoc\.ref, \{[\s\S]*gardenSpecimen,/);
    expect(gameApiSource).not.toMatch(/'gardenSpecimen\.biology\./);
  });

  it('credits Garden pollen only after a confirmed TON attachment while seeds remain unconditional', () => {
    expect(lineageApiSource).toMatch(/action === 'checkpointGardenGrowth'[\s\S]*tonAttachedAt[\s\S]*pollenActive[\s\S]*pendingPollen: pollenActive[\s\S]*pendingSeeds: current\.pendingSeeds \+ seeds/);
    expect(lineageApiSource).toMatch(/action === 'attachTon'[\s\S]*tonAttachedAt: now[\s\S]*pollenActiveAt: now/);
    expect(gameApiSource).toMatch(/action === 'collectGarden'[\s\S]*gardenNodeDoc[\s\S]*const pollenActive[\s\S]*const pollen = pollenActive/);
    expect(gardenStoreSource).toMatch(/const pollenActive[\s\S]*pendingPollen: pollenActive\(item\)[\s\S]*uncheckpointedPollen:/);
    expect(gardenTabSource).toMatch(/badge\.pollenActive[\s\S]*class="mint-label"/);
  });

  it('settles growth reservations before exposing another Lab action', () => {
    expect(phytoLabSource).toMatch(/settleGrowthReservation[\s\S]*`commit-\$\{reservation\.reservationId\}`/);
    expect(phytoLabSource).toMatch(/Promise\.allSettled\(\[[\s\S]*reserveGrowth[\s\S]*growActive[\s\S]*await settleGrowthReservation\(reservation, growthResult\)/);
    expect(phytoLabSource).not.toMatch(/void mainStore\.gameAction\('commitGrowth'/);
    expect(actionButtonsSource).toMatch(/v-if="hasDraft \|\| !growthEmpty \|\| busy"/);
    expect(actionButtonsSource).toMatch(/v-if="!growthEmpty \|\| busy"/);
    expect(actionButtonsSource).toMatch(/action-bottom-left[\s\S]*Mutate[\s\S]*action-bottom-left-secondary[\s\S]*Context[\s\S]*action-bottom-right-secondary[\s\S]*Regrow[\s\S]*action-bottom-right[\s\S]*Grow 10/);
  });

  it('exposes projected placement and purchase controls on empty Garden lots', () => {
    expect(gardenTabSource).toMatch(/class="lot-controls"[\s\S]*lot\.kind === 'buy' \? buyLot\(lot\) : openFreeLot\(lot\)/);
    expect(gardenTabSource).toMatch(/class="coin-icon"[\s\S]*garden\.spotPrice[\s\S]*Plus v-else/);
    expect(gardenTabSource).not.toMatch(/lot\.kind === 'buy' \? 'Buy' : 'Place'/);
    expect(gardenTabSource).toMatch(/if \(!item\) \{[\s\S]*kind: isBuyCell \? 'buy' : 'free'/);
    expect(gardenTabSource).toMatch(/for \(const lot of lotControls\.value\)[\s\S]*lot\.anchor\.clone\(\)\.project\(camera!\)/);
    expect(gardenTabSource).toMatch(/visibility: badge\.visible/);
    expect(gardenTabSource).toMatch(/anchorIsVisible[\s\S]*intersectObjects/);
  });

  it('uses free orbit controls and compact top-center Garden resource labels', () => {
    expect(gardenTabSource).toMatch(/anchor: new THREE\.Vector3\(x, y \+ 0\.25, z\)/);
    expect(gardenTabSource).toMatch(/translate\(-50%, 12px\)/);
    expect(gardenTabSource).toMatch(/Clock3[\s\S]*badge\.age[\s\S]*badge\.pollenActive[\s\S]*Sparkles[\s\S]*class="mint-label"[\s\S]*Sprout[\s\S]*badge\.pendingSeeds/);
    expect(gardenTabSource).toMatch(/badge\.lod = camera\.zoom >= 0\.95 \? 'close' : 'hidden'/);
    expect(gardenTabSource).not.toMatch(/lod-near|lod-medium|lod-far/);
    expect(gardenTabSource).toMatch(/ownNodeId[\s\S]*hit\.object\.userData\?\.isFlower[\s\S]*nodeId === ownNodeId[\s\S]*anchorIsVisible\(badge\.anchor, projected, badge\.nodeId\)/);
    expect(gardenTabSource).toMatch(/controls\.enableRotate = true/);
    expect(gardenTabSource).toMatch(/controls\.mouseButtons\.LEFT = THREE\.MOUSE\.ROTATE/);
    expect(gardenTabSource).toMatch(/controls\.touches\.ONE = THREE\.TOUCH\.ROTATE/);
    expect(gardenTabSource).toMatch(/controls\.touches\.TWO = THREE\.TOUCH\.DOLLY_PAN/);
    expect(gardenTabSource).toMatch(/GARDEN_FORWARD_POLAR_DEG = 90[\s\S]*GARDEN_MAX_DOWNWARD_PITCH_DEG = 75[\s\S]*GARDEN_MIN_POLAR_DEG/);
    expect(gardenTabSource).toMatch(/controls\.minPolarAngle = THREE\.MathUtils\.degToRad\(GARDEN_MIN_POLAR_DEG\)[\s\S]*controls\.maxPolarAngle = THREE\.MathUtils\.degToRad\(GARDEN_FORWARD_POLAR_DEG\)/);
    expect(gardenTabSource).not.toMatch(/angle-controls|rotateGarden|targetCameraYaw/);
    expect(gardenTabSource).toMatch(/class="mint-label"[\s\S]*mintBadge\(badge\)[\s\S]*await garden\.openInLab\(item\)[\s\S]*await lineageStore\.mintSelected\(tonConnectUI\)/);
    expect(gardenTabSource).toMatch(/\.mint-label \{ @apply[\s\S]*purple-500[\s\S]*purple-200/);
    expect(gardenTabSource).not.toMatch(/Mint to activate/);
    expect(gardenTabSource).toMatch(/--wind-x[\s\S]*--wind-y[\s\S]*@keyframes harvest-particle[\s\S]*translate\(var\(--wind-x\), var\(--wind-y\)\)/);
  });

  it('shows all retained lineages as an actionable tree and stages every Lab edit mode', () => {
    expect(phytoLabSource).toMatch(/Object\.values\(lineageStore\.nodes\)/);
    expect(phylogeneticTreeSource).toMatch(/LineageTreeDialog/);
    expect(lineageTreeDialogSource).toMatch(/role="tree"/);
    expect(lineageTreeDialogSource).toMatch(/primaryParentNodeId/);
    expect(phylogeneticTreeSource).toMatch(/class="generation-thumbnail"/);
    expect(lineageTreeDialogSource).toMatch(/nodeTitle/);
    expect(phylogeneticTreeSource).toMatch(/class="generation-ribbon[\s\S]*class="generation-card/);
    expect(phytoLabSource).toMatch(/v-if="lineageNodes\.length"[\s\S]*class="lineage-under-panel"/);
    expect(phytoLabSource).not.toMatch(/!hasDraft && !isPanelOpen/);
    expect(phytoLabSource).toMatch(/--lab-lineage-top[\s\S]*--lab-lineage-height[\s\S]*--lab-mode-control-top[\s\S]*--lab-popup-top[\s\S]*--lab-stats-bottom/);
    expect(phytoLabSource).toMatch(/lineage-under-panel[\s\S]*top: var\(--lab-lineage-top\)[\s\S]*height: var\(--lab-lineage-height\)/);
    expect(phylogeneticTreeSource).toMatch(/overflow-y: visible/);
    expect(phylogeneticTreeSource).toMatch(/variant="dropdown"/);
    expect(phylogeneticTreeSource).toMatch(/:dropdown-top="dropdownTop"/);
    expect(lineageTreeDialogSource).toMatch(/dropdownStyle[\s\S]*--tree-dropdown-top[\s\S]*tree-backdrop\.dropdown[\s\S]*var\(--tree-dropdown-top/);
    expect(lineageTreeDialogSource).toMatch(/tree-backdrop" :class="variant"[\s\S]*tree-sheet" :class="variant"/);
    expect(lineageTreeDialogSource).toMatch(/variant: 'sheet'/);
    expect(lineageTreeDialogSource).toMatch(/Teleport to="body"[\s\S]*class="tree-backdrop"[\s\S]*class="tree-sheet"/);
    expect(lineageTreeDialogSource).toMatch(/class="lineage-canvas"[\s\S]*class="tree-connectors"[\s\S]*treeLayout\.nodes/);
    expect(lineageTreeDialogSource).toMatch(/layoutRow[\s\S]*row, column[\s\S]*childNodes\.slice\(1\)[\s\S]*nextRow\+\+/);
    expect(lineageTreeDialogSource).toMatch(/parent\.row === child\.row[\s\S]*H \$\{child\.x\}[\s\S]*V \$\{childY\} H \$\{child\.x\}/);
    expect(phylogeneticTreeSource).toMatch(/class="mint"[\s\S]*emit\('mint'\)/);
    expect(phylogeneticTreeSource).toMatch(/contextSourceLabel[\s\S]*contextMoleculeCount/);
    expect(phylogeneticTreeSource).toMatch(/Detach warns and transfers still-used chemistry to the first linked child/);
    expect(phylogeneticTreeSource).toMatch(/allow-new-lineage[\s\S]*allow-delete-selected[\s\S]*emit\('delete-subtree', selectedNodeId\)/);
    expect(phytoLabSource).toMatch(/labMode = ref<'normal' \| 'mutation' \| 'new-lineage' \| 'chemical-context'>/);
    expect(phytoLabSource).toMatch(/labMode\.value === 'mutation'[\s\S]*acceptMutation[\s\S]*labMode\.value === 'new-lineage'[\s\S]*createRoot[\s\S]*labMode\.value === 'chemical-context'[\s\S]*relinkContext/);
    expect(actionButtonsSource).toMatch(/\$emit\('draft-again'\)/);
    expect(actionButtonsSource).toMatch(/draftMode === 'new-lineage'[\s\S]*draftMode === 'chemical-context'/);
    expect(actionButtonsSource).toMatch(/draft-actions \.action-top-left[\s\S]*var\(--lab-mode-control-top/);
    expect(actionButtonsSource).toMatch(/action-settings[\s\S]*var\(--lab-settings-bottom/);
    expect(labPanelSource).toMatch(/workflowMode === 'new-lineage'[\s\S]*New lineage[\s\S]*Chemical context/);
    expect(labPanelSource).not.toMatch(/chem-settings-panel|top-panel-button/);
    expect(labPanelSource).toMatch(/lab-stats-panels[\s\S]*bottom: var\(--lab-stats-bottom/);
    expect(labPanelSource).toMatch(/workflow-indicator[\s\S]*top: var\(--lab-mode-control-top/);
    expect(labPanelSource).toMatch(/\.panel-popup \{[\s\S]*top: var\(--lab-popup-top[\s\S]*bottom: var\(--lab-popup-bottom/);
  });

  it('places through the shared lineage tree and removes only from a Garden cell', () => {
    expect(gardenTabSource).not.toMatch(/Archive|storageOpen|storage-toggle|deleteStoredLineage/);
    expect(gardenTabSource).toMatch(/LineageTreeDialog[\s\S]*placeLineageNode/);
    expect(gardenTabSource).toMatch(/requestRemoveSelected[\s\S]*resetPlacement/);
    expect(gardenStoreSource).toMatch(/const resetPlacement[\s\S]*lineageAction\('resetGardenPlacement'/);
    expect(lineageApiSource).toMatch(/action === 'resetGardenPlacement'[\s\S]*gardenAge: 0[\s\S]*pendingPollen: 0[\s\S]*pendingSeeds: 0/);
  });

  it('uses the five production tabs and keeps chemistry inside Lab context editing', () => {
    expect(bottomNavigationSource).toMatch(/'chain'[\s\S]*'garden'[\s\S]*'lab'[\s\S]*'market'[\s\S]*'social'/);
    expect(bottomNavigationSource).not.toMatch(/id: 'chemistry'/);
    expect(labPanelSource).toMatch(/workflowMode === 'chemical-context'[\s\S]*ContextChemistryEditor/);
    expect(labPanelSource).toMatch(/workflowMode === 'normal' \|\| workflowMode === 'chemical-context'[\s\S]*Random[\s\S]*Save/);
    expect(labPanelSource).not.toMatch(/ChemicalRenderer/);
    expect(contextChemistryEditorSource).toMatch(/randomize-context[\s\S]*activeTab === 'builder'[\s\S]*current-context-rail[\s\S]*PeriodicTable compact[\s\S]*pushSandboxToContext/);
    expect(contextChemistryEditorSource).toMatch(/activeTab === 'registry'[\s\S]*chemicalStore\.allContexts[\s\S]*loadSavedContext/);
    expect(periodicTableSource).toMatch(/compactRadii[\s\S]*compactRows/);
    expect(periodicTableSource).toMatch(/v-if="compact"[\s\S]*R\{\{ radius\.toFixed\(1\) \}\}[\s\S]*V\{\{ row\.valence \}\}[\s\S]*compact-element-button/);
  });
});
