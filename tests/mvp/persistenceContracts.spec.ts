import { describe, expect, it } from 'vitest';
import rendererSource from '../../src/components/FlowerRenderer.vue?raw';
import phytoLabSource from '../../src/components/lab/PhytoLab.vue?raw';
import bioWorkerSource from '../../src/flower/bioWorker.js?raw';
import gardenStoreSource from '../../src/store/gardenStore.js?raw';
import gardenTabSource from '../../src/components/GardenTab.vue?raw';
import lineageStoreSource from '../../src/store/lineageStore.js?raw';
import specimenRepositorySource from '../../src/store/specimenRepository.js?raw';
import databaseAdapterSource from '../../api/_utils/database.ts?raw';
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
import chemistryContextCardSource from '../../src/components/ui/ChemistryContextCard.vue?raw';
import chemistryContextHelpersSource from '../../src/components/ui/chemistryContext.js?raw';
import chemicalTagSource from '../../src/components/ui/ChemicalTag.vue?raw';
import chemicalModalSource from '../../src/components/ui/ChemicalModal.vue?raw';
import chemicalEcologySource from '../../src/flower/chemicalEcology.js?raw';
import chemicalContextPreviewSource from '../../src/flower/chemicalContextPreview.js?raw';
import chemicalResponseFingerprintSource from '../../src/flower/chemicalResponseFingerprint.js?raw';
import uiReadmeSource from '../../src/components/ui/README.md?raw';
import auditProjectionsSource from '../../scripts/audit-projections.mjs?raw';

const componentVueFiles = import.meta.glob('../../src/components/**/*.vue', { query: '?raw', import: 'default' });

describe('non-destructive lineage and Garden persistence', () => {
  it('commits mutation identity, child, context, seed, and rewards in one transaction', () => {
    const start = lineageApiSource.indexOf("if (action === 'commitMutationCandidate')");
    const end = lineageApiSource.indexOf("if (action === 'saveContext')", start);
    const mutationCommit = lineageApiSource.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(mutationCommit).toMatch(/fingerprint[\s\S]*eventRef[\s\S]*runTransaction/);
    expect(mutationCommit).toMatch(/referral-qualified-\$\{userId\}[\s\S]*referralAlreadyQualified/);
    expect(mutationCommit).toMatch(/applyAcceptedGeneration[\s\S]*tx\.create\(nodeRef[\s\S]*tx\.create\(objectRef[\s\S]*tx\.set\(userRef[\s\S]*tx\.create\(eventRef/);
    expect(mutationCommit.indexOf('tx.get(referrerRef)')).toBeLessThan(mutationCommit.indexOf('tx.create(contextRef'));
    expect(lineageStoreSource).toMatch(/lineageAction\('commitMutationCandidate'[\s\S]*storeNode\(result\.node/);
  });

  it('keeps one persistent TonConnect header outside tab lifecycles', () => {
    expect(appSource.match(/<AppHeader\b/g)).toHaveLength(1);
    expect(appSource).toMatch(/<template v-else>[\s\S]*<AppHeader\b[\s\S]*<main class="main-content">/);
    for (const tabSource of [phytoLabSource, chemistryTabSource, marketSource, socialSource]) {
      expect(tabSource).not.toMatch(/<AppHeader\b/);
    }
  });

  it('uses the local Edenica UI primitives for Lab and Garden overlays', () => {
    for (const primitive of ['fc-surface', 'fc-surface-strong', 'fc-control', 'fc-menu', 'fc-menu-row', 'fc-chip', 'fc-stat']) {
      expect(uiReadmeSource).toContain(primitive);
    }
    expect(actionButtonsSource).toMatch(/fc-control-accent[\s\S]*fc-control-primary[\s\S]*fc-control-commerce-primary/);
    expect(phylogeneticTreeSource).toMatch(/fc-control-chain[\s\S]*fc-menu[\s\S]*fc-menu-row/);
    expect(gardenTabSource).toMatch(/fc-surface/);
    expect(gardenTabSource).toMatch(/fc-control-chain/);
    expect(gardenTabSource).toMatch(/lot-control fc-control fc-control-commerce-primary/);
    expect(gardenTabSource).toMatch(/fc-control-commerce-primary/);
    expect(gardenTabSource).not.toMatch(/\.lot-control\.buy \{ @apply/);
  });

  it('enforces shared action states in Lab and Garden presentation and handlers', () => {
    expect(actionButtonsSource).toMatch(/props\.states\[name\] \|\| \{ enabled: false, reason: 'Action state is unavailable\.'/);
    expect(phytoLabSource).toMatch(/projectLabActions\([\s\S]*walletReady: tonConnection\.value\.ready[\s\S]*walletReason: tonConnection\.value\.reason/);
    for (const action of ['mutate', 'keep', 'discard', 'draftAgain', 'grow', 'refill', 'newLineage', 'newContext', 'selectContext', 'restore', 'mint']) {
      expect(phytoLabSource).toContain(`labActionStates.value.${action}.enabled`);
    }
    expect(phylogeneticTreeSource).toMatch(/const state = \(name: string\) => props\.states\[name\] \|\| \{ enabled: false/);
    expect(phylogeneticTreeSource).toMatch(/:disabled="minting \|\| \(!state\('mint'\)\.enabled[\s\S]*status === 'disconnected'[\s\S]*activeGeneration\.canMint/);
    expect(phytoLabSource).toMatch(/mint\.status\) === 'disconnected'[\s\S]*openModal/);
    expect(gardenTabSource).toMatch(/tonConnectionState\(tonConnectUI\?\.account\)[\s\S]*walletReady: tonConnection\.value\.ready/);
    expect(gardenTabSource).toMatch(/if \(!actionsFor\(item\)\.collect\.enabled\)/);
    expect(lineageStoreSource).toMatch(/mintSelected[\s\S]*tonConnectionState\(tonConnectUI\?\.account\)[\s\S]*!connection\.ready[\s\S]*ensurePersisted\(selectedNodeId\.value\)[\s\S]*lineageAction\('prepareMint'/);
    expect(bioWorkerSource).toMatch(/capacityBlockedRequired[\s\S]*growth\?\.capacityBlockedRequired[\s\S]*type: 'growComplete'/);
    expect(phytoLabSource).toMatch(/growthUnavailable = computed[\s\S]*growthCapacityBlocked\.value[\s\S]*capacityBlockedRequired[\s\S]*gameAction\('refillGrowth'\)[\s\S]*growthCapacityBlocked\.value = false/);
  });

  it('captures biology and relaxation only at the same topology revision', () => {
    expect(bioWorkerSource).toMatch(/type: 'snapshot'[\s\S]*graphData: flower\.getGraphData\(\)/);
    expect(rendererSource).toMatch(/targetTopology = buildGraphTopologySignature\(captured\.graphData\)[\s\S]*buildGraphTopologySignature\(graphData\.value\) !== targetTopology[\s\S]*throw new Error/);
  });

  it('enumerates local lineage records before merging the server catalog', () => {
    expect(specimenRepositorySource).toMatch(/objectStore\(STORE_NAME\)\.getAll\(range\)/);
    expect(lineageStoreSource).toMatch(/localRecords = await listSpecimens[\s\S]*lineageAction\('listUserLineages'\)/);
    expect(specimenRepositorySource).toMatch(/toPlainJson[\s\S]*specimen: toPlainJson\(specimen\)[\s\S]*lineage: toPlainJson\(lineage\)/);
    expect(rendererSource).toMatch(/restoredSnapshot[\s\S]*JSON\.parse\(JSON\.stringify\(props\.flower\.previewSpecimenSnapshot\.biology\)\)/);
  });

  it('never clears retained lineages or replaces the Garden inventory wholesale', () => {
    expect(phytoLabSource).not.toMatch(/lineageStore\.reset\(\)/);
    expect(gardenStoreSource).toMatch(/new Map\(locallyStored[\s\S]*merged\.set\(item\.nodeId/);
    expect(gardenStoreSource).toMatch(/syncState: 'pending'[\s\S]*lineageAction\('saveGarden'/);
  });

  it('clears account-scoped Lab and Garden state when the authenticated identity changes', () => {
    expect(appSource).toMatch(/watch\(\(\) => store\.profile\?\.id[\s\S]*previousId[\s\S]*lineageStore\.reset\(\)[\s\S]*gardenStore\.reset\(\)/);
    expect(lineageStoreSource).toMatch(/let storeEpoch = 0[\s\S]*operationEpoch !== storeEpoch[\s\S]*bootstrapEpoch[\s\S]*storeEpoch \+= 1/);
    expect(gardenStoreSource).toMatch(/const reset = \(\) => \{[\s\S]*pendingRelaxations\.clear\(\)[\s\S]*pendingGrowth\.clear\(\)[\s\S]*items\.value = \[\]/);
  });

  it('keeps branch descendants visible and synchronizes local specimens before placement', () => {
    expect(lineageStoreSource).toMatch(/branchTipNodeId[\s\S]*displayPath = computed/);
    expect(lineageStoreSource).toMatch(/if \(!displayPath\.value\.some[\s\S]*branchTipNodeId\.value = nodeId/);
    expect(gardenStoreSource).toMatch(/const inventory = computed[\s\S]*specimen\?\.bakedMesh[\s\S]*localOnly: true/);
    expect(gardenStoreSource).toMatch(/if \(slotIndex !== null && \(!serverItem\?\.serverSynced \|\| serverItem\.contextId !== selectedContextId\)\)[\s\S]*lineageAction\('saveGarden'[\s\S]*lineageAction\('setGardenSlot'/);
    expect(lineageStoreSource).toMatch(/ensurePersisted = async[\s\S]*!node\.ownership\?\.owned[\s\S]*for \(const parentId of node\.parentNodeIds[\s\S]*lineageAction\('saveNode'/);
    expect(gardenStoreSource).toMatch(/ensurePersisted\(node\.id\)[\s\S]*lineageAction\('saveGarden'/);
    expect(lineageStoreSource).toMatch(/const storeNode[\s\S]*previous\?\.contextLibrary \|\| serverNode\.contextLibrary[\s\S]*attachContextLibraryEntry\(normalized, source\)/);
  });

  it('keeps canonical genotype data immutable while mint and acquisition preserve app objects', () => {
    const acquireTonSource = lineageApiSource.match(/if \(action === 'acquireTon'\)([\s\S]*?)if \(action === 'loadNode'\)/)?.[1] || '';
    expect(lineageApiSource).toMatch(/if \(existingNode\.exists\)[\s\S]*immutableGenotypeEqual\(existingNode\.data\(\), node\)[\s\S]*immutable_genotype_conflict/);
    expect(lineageApiSource).toMatch(/tx\.create\(nodeRef, node\)[\s\S]*tx\.create\(objectRef, lineageObject\)/);
    expect(acquireTonSource).toMatch(/acquiredLineageObject\(nodeId, contextId, userId, tonDnaId, now\)/);
    expect(acquireTonSource).toMatch(/acquiredContextObject\(contextId, userId, now\)/);
    expect(acquireTonSource).toMatch(/existingPending[\s\S]*contextLinks: normalizeContextLinks[\s\S]*contextLink\(contextId, CONTEXT_LINK_KIND\.EXPLICIT[\s\S]*mintPending: existingPending\?\.contextId === contextId \? null/);
    expect(acquireTonSource).toMatch(/context: \{ id: contextId, source: acquiredContextSource \}/);
    expect(lineageStoreSource).toMatch(/addAcquiredContext[\s\S]*attachContextLibraryEntry[\s\S]*Chain context/);
    expect(acquireTonSource).toMatch(/withChainLink\([\s\S]*CHAIN_LINK_SOURCE\.ACQUISITION/);
    expect(acquireTonSource).not.toMatch(/tx\.(update|set)\(nodeDoc\.ref|entitlement|ownerUserId: userId/);
  });

  it('uses stable UUID identities and rejects identity collisions instead of rewriting local objects', () => {
    expect(lineageApiSource).toMatch(/nodeId = payload\.nodeId \? canonicalNodeId\(payload\.nodeId\) : crypto\.randomUUID\(\)/);
    expect(lineageApiSource).toMatch(/Node id must be a UUID v4/);
    expect(lineageApiSource).toMatch(/immutable_genotype_conflict/);
    expect(`${lineageApiSource}\n${lineageStoreSource}`).not.toMatch(/reconcileLocal|rekeyLocalNode|ownershipKeyHash|claimLocalNode/);
  });

  it('preflights complete ancestry through explicit workspace objects parent first', () => {
    expect(lineageApiSource).toMatch(/action === 'prepareMint'[\s\S]*const visit = async[\s\S]*workspaceBundle\(userId, currentId\)[\s\S]*for \(const parentId[\s\S]*await visit\(String\(parentId\)\)[\s\S]*ordered\.push/);
    expect(lineageStoreSource).toMatch(/prepareMint[\s\S]*queue = \(prepared\.nodes[\s\S]*for \(let index = 0; index < queue\.length/);
    expect(`${lineageApiSource}\n${lineageStoreSource}`).not.toMatch(/ownershipKeys|holdsKey|mint boundary|orphan root/);
  });

  it('authorizes and mutates Garden state through the exact retained composition', () => {
    expect(lineageApiSource).toMatch(/action === 'saveGarden'[\s\S]*contextObjectRef\(db, userId, contextId\)[\s\S]*ownership\.permissions\.place/);
    expect(lineageApiSource).toMatch(/compositionId: compositionId\(nodeId, contextId\)/);
    expect(gardenStoreSource).toMatch(/persistedNode = await lineageStore\.ensurePersisted\(node\.id\)[\s\S]*contextId: selectedContextId[\s\S]*lineageAction\('setGardenSlot', \{[\s\S]*contextId: selectedContextId/);
  });

  it('does not infer Lab ownership from Garden, provenance, or catalog visibility', () => {
    const listSource = lineageApiSource.match(/if \(action === 'listUserLineages'\)([\s\S]*?)if \(action === 'listGarden'\)/)?.[1] || '';
    expect(listSource).toMatch(/collection\('lineageObjects'\)/);
    expect(listSource).toMatch(/ownsLineageObject/);
    expect(listSource).not.toMatch(/collection\('garden'\)|creatorId|createdByUserId|mintedByUserId|entitlement/);
    expect(lineageStoreSource).toMatch(/localRecords[\s\S]*lineage\.lineageObject[\s\S]*lineage\.contextObject[\s\S]*normalizedLineage\.ownership\.owned/);
  });

  it('records each confirmed exact composition mint idempotently', () => {
    expect(gameApiSource).toMatch(/mintedNodeId = action === 'recordMint'[\s\S]*mintedContextId[\s\S]*`mint-\$\{mintedNodeId\}-\$\{mintedContextId\}`/);
    expect(gameApiSource).toMatch(/case 'recordMint':[\s\S]*compositionChainLink\(lineageObject, mintedContextId\)[\s\S]*mint_not_confirmed[\s\S]*mint_creator_required/);
    expect(lineageStoreSource).toMatch(/gameAction\([\s\S]*'recordMint',[\s\S]*contextId: node\.selectedContextId[\s\S]*`mint-\$\{node\.id\}-\$\{node\.selectedContextId\}`/);
  });

  it('canonicalizes genotype encoding once and enforces immutable identity on retries', () => {
    expect(lineageApiSource).toMatch(/function canonicalGenotypeHex[\s\S]*typeof value !== 'string'[\s\S]*\/\^\[0-9a-f\]\+\$\/[\s\S]*Genotype\.fromHexString\(raw\)\.toHexString\(\)/);
    expect(lineageApiSource).not.toMatch(/asString\(value, 'genotype'/);
    expect(lineageApiSource).toMatch(/function comparableGenotypeHex[\s\S]*catch \{[\s\S]*value\.trim\(\)/);
    expect(lineageApiSource).toMatch(/action === 'saveNode'[\s\S]*genotypeHex = canonicalGenotypeHex\(payload\.genotypeHex\)/);
    expect(lineageApiSource).toMatch(/if \(existingNode\.exists\)[\s\S]*immutableGenotypeEqual[\s\S]*workspace_object_conflict/);
    expect(lineageApiSource).not.toMatch(/claimLocalNode|ownershipKey|staleKeylessGenotype|metadataOwnership/);
  });

  it('keeps the locally hydrated Garden usable when server reconciliation fails', () => {
    expect(gardenStoreSource).toMatch(/localStateHydrated = true[\s\S]*catch \(cause\) \{[\s\S]*if \(localStateHydrated\)[\s\S]*error\.value = ''[\s\S]*return items\.value/);
    expect(gardenStoreSource).not.toMatch(/cached\.items\.map[\s\S]*\.filter\(\(item\) => item\.bakedMesh\)/);
  });

  it('keeps legacy Garden biology from being reset during compatibility listing', () => {
    expect(databaseAdapterSource).toMatch(/Array\.isArray\(decoded\)[\s\S]*Object\.assign\(\{\}, \.\.\.parts\)/);
    expect(lineageApiSource).toMatch(/growthInitialized: Boolean\(record\.growthInitialized \|\| gardenSpecimen\?\.biology\)/);
    expect(lineageApiSource).toMatch(/function gardenRecordWithIdentity[\s\S]*node\?\.effectiveContextId \|\| node\?\.contextOverrideId[\s\S]*compositionId\(doc\.id, contextId\)/);
    expect(lineageApiSource).toMatch(/const nodeDocs = rawGardenRows\.length[\s\S]*gardenRecordWithIdentity\(doc, nodeMap\.get\(doc\.id\)\)/);
    expect(lineageApiSource).toMatch(/visibleRows[\s\S]*doc\.ref\.set\(serverGardenRecord[\s\S]*contextId: item\.contextId[\s\S]*compositionId: item\.compositionId/);
    expect(lineageApiSource).toMatch(/action === 'resetGardenPlacement'[\s\S]*tx\.get\(db\.collection\('lineageNodes'\)\.doc\(nodeId\)\)[\s\S]*gardenRecordWithIdentity\(doc, nodeDoc\.data\(\)\)/);
    expect(lineageApiSource).toMatch(/function removalSeedSpecimen[\s\S]*createGardenSeedSnapshot\(target\)[\s\S]*return null/);
    expect(lineageApiSource).toMatch(/Garden composition changed before removal[\s\S]*garden_revision_conflict[\s\S]*Garden flower changed before removal/);
  });

  it('keeps relaxed coordinates client-only and reconstructs missing Garden meshes', () => {
    expect(lineageApiSource).toMatch(/function serverGardenRecord[\s\S]*bakedMesh: _bakedMesh, specimen: _specimen[\s\S]*clean = \(candidate[\s\S]*version: 1, biology: candidate\.biology/);
    expect(lineageApiSource).not.toMatch(/record = \{[\s\S]{0,900}\bbakedMesh,/);
    expect(gardenStoreSource).toMatch(/specimen: toServerSpecimenRecord\(durableSpecimen\)/);
    expect(gardenStoreSource.match(/specimen: toServerSpecimenRecord\(durableSpecimen\)/g)).toHaveLength(2);
    expect(relaxationWorkerSource).toMatch(/hydrateFlowerSnapshot\(biology\)[\s\S]*prepareTopologyHandoff[\s\S]*new PhysicsXPBD[\s\S]*physics\.tick\(1\)[\s\S]*encodeBakedMesh/);
    expect(gardenStoreSource).toMatch(/new Worker\(new URL\('\.\.\/flower\/specimenRelaxationWorker\.js'/);
  });

  it('uses plain worker payloads and keeps current Garden meshes out of the retained target cache', () => {
    expect(gardenStoreSource).toMatch(/postMessage\(\{ requestId, nodeId, contextId, biology: toPlainJson\(item\.specimen\.biology\) \}\)/);
    expect(gardenStoreSource).toMatch(/postMessage\(\{ requestId, nodeId, contextId, biology: toPlainJson\(biology\), steps, initialize \}\)/);
    expect(gardenStoreSource).toMatch(/currentKey !== pending\.geometryKey[\s\S]*Garden composition changed during relaxation/);
    expect(gardenStoreSource).toMatch(/currentSourceKey !== pending\.sourceKey[\s\S]*current\.growthRevision/);
    expect(gardenStoreSource).not.toMatch(/targetBakedMesh: lineage \? \(item\.targetBakedMesh \|\| item\.bakedMesh\)/);
  });

  it('treats Garden mesh data as client cache while biology remains the placement target', () => {
    expect(gardenStoreSource).toMatch(/targetSpecimen: specimen/);
    expect(gardenStoreSource.match(/targetSpecimen: specimen/g)?.length).toBeGreaterThanOrEqual(2);
    expect(gardenStoreSource).toMatch(/newestGardenTarget\([\s\S]*targetAge:[\s\S]*targetSpecimen: specimen/);
    expect(gardenStoreSource).toMatch(/const growthBiology = \(item, initialize\) => initialize[\s\S]*item\.targetSpecimen\?\.biology/);
    expect(gardenStoreSource).toMatch(/const initializeGrowth = async[\s\S]*runGrowth\(item, 0, true\)[\s\S]*initializeGardenGrowth/);
    expect(gardenStoreSource).toMatch(/const advanceDue = async[\s\S]*!item\.growthInitialized[\s\S]*initializeGrowth\(item\)/);
    expect(gardenStoreSource).toMatch(/cacheMesh\(serverItem[\s\S]*bakedMesh\)/);
    expect(gardenStoreSource).toMatch(/saveGardenSpecimen\(String\(mainStore\.profile\?\.id \|\| 'local'\), updated\.nodeId, updated\.contextId, initialized\.specimen\)/);
    expect(gardenStoreSource).toMatch(/targetBakedMesh = targetSpecimen\?\.bakedMesh[\s\S]*bakedMesh: initialized\.specimen\.bakedMesh \|\| null[\s\S]*cacheMesh\(updated, null, targetBakedMesh\)/);
    expect(gardenStoreSource).toMatch(/bakedMesh: specimen\.bakedMesh \|\| null/);
    expect(gardenStoreSource).not.toMatch(/bakedMesh: initialized\.specimen\.bakedMesh \|\| targetBakedMesh/);
    expect(gardenStoreSource).toMatch(/currentAge = gardenLocalSpecimen[\s\S]*gardenAge: currentAge,[\s\S]*age: currentAge/);
    expect(gardenStoreSource).toMatch(/preserveLocalGrowth = Boolean[\s\S]*existing\?\.gardenLocalSpecimen\?\.biology[\s\S]*syncedAge[\s\S]*gardenAge: syncedAge,[\s\S]*age: syncedAge/);
    expect(gardenStoreSource).toMatch(/const bakeSelected = async[\s\S]*currentSpecimen[\s\S]*newestGardenTarget[\s\S]*bakedMesh: currentMesh,[\s\S]*targetSpecimen: target\.targetSpecimen \|\| specimen/);
    expect(gardenStoreSource).toMatch(/lineageAction\('saveGarden'[\s\S]*age: optimistic\.targetAge/);
    expect(gardenTabSource).toMatch(/if \(!item\.bakedMesh\)[\s\S]*new THREE\.SphereGeometry[\s\S]*seed\.userData\.isFlower = true/);
  });

  it('updates nested Garden biology through the top-level JSONB contract', () => {
    expect(gameApiSource).toMatch(/const gardenSpecimen = garden\.gardenSpecimen\?\.biology[\s\S]*biology: \{[\s\S]*particles: \[\],[\s\S]*seeds: \[\]/);
    expect(gameApiSource).toMatch(/tx\.update\(gardenDoc\.ref, \{[\s\S]*gardenSpecimen,/);
    expect(gameApiSource).not.toMatch(/'gardenSpecimen\.biology\./);
  });

  it('does not block Garden removal on missing local biological snapshots', () => {
    expect(gardenStoreSource).toMatch(/const resetPlacement = async[\s\S]*runGrowth\(current, 0, true\)\.catch\(\(\) => null\)/);
    expect(gardenStoreSource).toMatch(/resetGardenPlacement[\s\S]*\.\.\.\(initialized\?\.specimen \? \{ specimen: toServerSpecimenRecord\(initialized\.specimen\) \} : \{\}\)/);
    expect(gardenStoreSource).toMatch(/const resetSpecimen = initialized\?\.specimen \|\| result\.item\?\.gardenSpecimen \|\| null/);
    expect(gardenStoreSource).toMatch(/if \(resetSpecimen\) await saveGardenSpecimen/);
  });

  it('credits Garden pollen only after a confirmed TON attachment while seeds remain unconditional', () => {
    expect(lineageApiSource).toMatch(/action === 'checkpointGardenGrowth'[\s\S]*chainLinkedAt[\s\S]*pollenActive[\s\S]*pendingPollen: pollenActive[\s\S]*pendingSeeds: current\.pendingSeeds \+ seeds/);
    expect(lineageApiSource).toMatch(/action === 'attachTon'[\s\S]*gardenDoc\.exists[\s\S]*contextId[\s\S]*chainLinkedAt: linkedAt/);
    expect(gameApiSource).toMatch(/case 'collectGarden':[\s\S]*garden\.contextId[\s\S]*const pollenActive[\s\S]*const pollen = pollenActive/);
    expect(gardenStoreSource).toMatch(/const pollenActive[\s\S]*pendingPollen: pollenActive\(item\)[\s\S]*uncheckpointedPollen:/);
    expect(gardenTabSource).toMatch(/badge\.pollenActive[\s\S]*class="garden-indicator garden-pollen"[\s\S]*class="flower-detail fc-surface-strong"[\s\S]*fc-control-chain fc-control-chain-primary/);
  });

  it('settles growth reservations before exposing another Lab action', () => {
    expect(phytoLabSource).toMatch(/settleGrowthReservation[\s\S]*`commit-\$\{reservation\.reservationId\}`/);
    expect(phytoLabSource).toMatch(/reservation = await mainStore\.gameAction\('reserveGrowth'[\s\S]*growthResult = await plantEvolutionRef\.value\?\.growActive[\s\S]*await settleGrowthReservation\(reservation, growthResult\)/);
    expect(phytoLabSource).not.toMatch(/Promise\.allSettled\(\[[\s\S]*reserveGrowth[\s\S]*growActive/);
    expect(phytoLabSource).not.toMatch(/void mainStore\.gameAction\('commitGrowth'/);
    expect(actionButtonsSource).toMatch(/v-if="hasDraft \|\| !growthEmpty \|\| busy"/);
    expect(actionButtonsSource).toMatch(/v-if="!growthEmpty \|\| busy"/);
    expect(actionButtonsSource).toMatch(/action-bottom-left action-mutate[\s\S]*action-bottom-left-secondary action-keep[\s\S]*action-bottom-center action-settings[\s\S]*action-bottom-right-secondary action-regrow[\s\S]*action-bottom-right action-grow-ten/);
    expect(actionButtonsSource).not.toMatch(/normal-action-row|draft-secondary-row|draft-primary-row|draft-action-stack/);
    expect(actionButtonsSource).not.toMatch(/action-context|@click="\$emit\('context'\)|Context settings/);
  });

  it('places from free scene cells and reserves the projected control for purchases', () => {
    expect(gardenTabSource).toMatch(/class="lot-controls"[\s\S]*fc-control-commerce-primary[\s\S]*@click\.stop="buyLot\(lot\)"/);
    expect(gardenTabSource).toMatch(/class="garden-coin-icon"[\s\S]*<i\/><i\/><i\/><i\/>[\s\S]*<b>\{\{ garden\.spotPrice \}\}<\/b>/);
    expect(gardenTabSource).not.toMatch(/Buy spot|coins<\/small>/);
    expect(gardenTabSource).not.toMatch(/<Plus|<span>Place<\/span>|openFreeLot/);
    expect(gardenTabSource).toMatch(/translate3d\(\$\{lot\.x\}px, \$\{lot\.y\}px, 0\) translate\(-50%, -50%\)/);
    expect(gardenTabSource).toMatch(/if \(!item && isBuyCell\) \{[\s\S]*kind: 'buy'/);
    expect(gardenTabSource).toMatch(/const cellHit = hits\.find[\s\S]*!cellHit\.object\.userData\.item[\s\S]*!cellHit\.object\.userData\.buySpot[\s\S]*openFreeSlot/);
    expect(gardenTabSource).toMatch(/const openFreeSlot[\s\S]*selectedSlot\.value = slotIndex[\s\S]*treeOpen\.value = true/);
    expect(gardenTabSource).toMatch(/clampOverlayCoordinate[\s\S]*lot\.x = clampOverlayCoordinate[\s\S]*lot\.y = clampOverlayCoordinate/);
    expect(gardenTabSource).toMatch(/const placeableNodeIds[\s\S]*specimen\?\.biology[\s\S]*node\?\.canPlace/);
    expect(gardenTabSource).not.toMatch(/const placeableNodeIds[^;]*item\.bakedMesh/);
    expect(gardenTabSource).toMatch(/for \(const lot of lotControls\.value\)[\s\S]*lot\.anchor\.clone\(\)\.project\(camera!\)/);
    expect(gardenTabSource).toMatch(/visibility: badge\.visible/);
    expect(gardenTabSource).toMatch(/lot\.lod = camera\.zoom >= 0\.95 \? 'close' : 'hidden'[\s\S]*lot\.visible = lot\.lod === 'close' && anchorIsVisible/);
    expect(gardenTabSource).toMatch(/anchorIsVisible[\s\S]*intersectObjects/);
  });

  it('uses free orbit controls and minimal Garden resource indicators', () => {
    expect(gardenTabSource).toMatch(/anchor: new THREE\.Vector3\(x, y \+ 0\.25, z\)/);
    expect(gardenTabSource).toMatch(/translate\(-50%, 12px\)/);
    expect(gardenTabSource).toMatch(/class="slot-indicators"[\s\S]*Clock3[\s\S]*badge\.pollenActive[\s\S]*Sparkles[\s\S]*Sprout[\s\S]*badge\.pendingSeeds/);
    expect(gardenTabSource).toMatch(/badge\.lod = camera\.zoom >= 0\.95 \? 'close' : 'hidden'/);
    expect(gardenTabSource).not.toMatch(/lod-near|lod-medium|lod-far/);
    expect(gardenTabSource).toMatch(/ownNodeId[\s\S]*hit\.object\.userData\?\.isFlower[\s\S]*nodeId === ownNodeId[\s\S]*anchorIsVisible\(badge\.anchor, projected, badge\.nodeId\)/);
    expect(gardenTabSource).toMatch(/controls\.enableRotate = true/);
    expect(gardenTabSource).toMatch(/controls\.mouseButtons\.LEFT = THREE\.MOUSE\.ROTATE/);
    expect(gardenTabSource).toMatch(/controls\.touches\.ONE = THREE\.TOUCH\.ROTATE/);
    expect(gardenTabSource).toMatch(/controls\.touches\.TWO = THREE\.TOUCH\.DOLLY_PAN/);
    expect(gardenTabSource).toMatch(/GARDEN_FORWARD_POLAR_DEG = 90[\s\S]*GARDEN_MIN_LOCAL_X_PITCH_DEG = 0[\s\S]*GARDEN_MAX_LOCAL_X_PITCH_DEG = 75[\s\S]*GARDEN_MIN_POLAR_DEG[\s\S]*GARDEN_MAX_POLAR_DEG/);
    expect(gardenTabSource).toMatch(/controls\.minPolarAngle = THREE\.MathUtils\.degToRad\(GARDEN_MIN_POLAR_DEG\)[\s\S]*controls\.maxPolarAngle = THREE\.MathUtils\.degToRad\(GARDEN_MAX_POLAR_DEG\)/);
    expect(gardenTabSource).not.toMatch(/angle-controls|rotateGarden|targetCameraYaw/);
    expect(gardenTabSource).toMatch(/class="flower-detail fc-surface-strong"[\s\S]*Harvest[\s\S]*mintBadge\(selected\)[\s\S]*openSelected[\s\S]*requestRemoveSelected/);
    expect(gardenTabSource).toMatch(/mintBadge\(selected\)[\s\S]*await garden\.openInLab\(item\)[\s\S]*await lineageStore\.mintSelected\(tonConnectUI\)/);
    expect(gardenTabSource).not.toMatch(/Mint to activate/);
    expect(gardenTabSource).toMatch(/--wind-x[\s\S]*--wind-y[\s\S]*@keyframes harvest-particle[\s\S]*translate\(var\(--wind-x\), var\(--wind-y\)\)/);
  });

  it('makes Garden cell selection visible while moving actions into the detail panel', () => {
    expect(gardenTabSource).toMatch(/class="labels-toggle fc-icon-button"[\s\S]*Hide flower labels[\s\S]*Show flower labels[\s\S]*Eye[\s\S]*EyeOff/);
    expect(gardenTabSource).toMatch(/v-if="showLabels" class="slot-labels"[\s\S]*class="lot-controls"/);
    expect(gardenTabSource).toMatch(/class="slot-indicators"[\s\S]*class="garden-indicator garden-age"[\s\S]*class="garden-indicator garden-pollen"[\s\S]*class="garden-indicator garden-seeds"/);
    expect(gardenTabSource).toMatch(/class="flower-detail fc-surface-strong"[\s\S]*role="dialog"[\s\S]*Close Garden flower details[\s\S]*class="flower-detail-actions"[\s\S]*Open selected flower in Lab[\s\S]*class="fc-icon-button fc-control-danger"/);
    expect(gardenTabSource).not.toMatch(/mint-label|badge-actions|slot-badge/);
    expect(gardenTabSource).toMatch(/isGardenCell = true[\s\S]*isGardenCellOutline: true[\s\S]*updateSelectedCell/);
    expect(gardenTabSource).toMatch(/const updateSelectedCell[\s\S]*activeSlot !== null && spotIndex === activeSlot[\s\S]*designTokens\.renderer\.gardenSelectionOutline/);
    expect(gardenTabSource).toMatch(/await garden\.resetPlacement\(selected\.value\)[\s\S]*selectedSlot\.value = null[\s\S]*rebuildScene\(\)/);
  });

  it('shows all retained lineages as an actionable tree and stages every Lab edit mode', () => {
    for (const legacyPath of [
      '../../src/components/LabTab.vue',
      '../../src/components/lab/LabHeader.vue',
      '../../src/components/lab/GenerationTabs.vue',
      '../../src/components/lab/DiscoveredChemicals.vue',
      '../../src/components/lab/FlowerStats.vue',
    ]) {
      expect(componentVueFiles, `${legacyPath} should not reintroduce the old Lab tab surface`).not.toHaveProperty(legacyPath);
    }
    expect(phytoLabSource).toMatch(/Object\.values\(lineageStore\.nodes\)/);
    expect(phylogeneticTreeSource).toMatch(/LineageTreeDialog/);
    expect(lineageTreeDialogSource).toMatch(/role="tree"/);
    expect(lineageTreeDialogSource).toMatch(/primaryParentNodeId/);
    expect(phylogeneticTreeSource).toMatch(/class="generation-thumbnail"/);
    expect(lineageTreeDialogSource).toMatch(/nodeTitle/);
    expect(phylogeneticTreeSource).toMatch(/class="generation-ribbon[\s\S]*class="generation-card/);
    expect(phytoLabSource).toMatch(/v-if="showLineageControls && visibleLineageNodes\.length && \(!hasDraft \|\| labMode === 'new-lineage'\)"[\s\S]*class="lineage-under-panel"/);
    expect(phytoLabSource).not.toMatch(/!hasDraft && !isPanelOpen/);
    expect(phytoLabSource).toMatch(/class="lab-content" :class="\{ 'lab-mode-active': hasDraft \}"/);
    expect(phytoLabSource).toMatch(/handleMutate[\s\S]*labMode\.value = 'mutation'[\s\S]*isPanelOpen\.value = false/);
    expect(phytoLabSource).toMatch(/handleNewLineage[\s\S]*labMode\.value = 'new-lineage'[\s\S]*isPanelOpen\.value = false/);
    expect(phytoLabSource).toMatch(/handleNewContext[\s\S]*labMode\.value = 'chemical-context'[\s\S]*isPanelOpen\.value = false/);
    expect(phytoLabSource).toMatch(/handleSelectContext[\s\S]*lineageStore\.relinkContext\(targetNode, context\.source, \{ contextId: context\.id, name: context\.name \}\)[\s\S]*labMode\.value = 'normal'[\s\S]*isPanelOpen\.value = false/);
    expect(phytoLabSource).toMatch(/labMode\.value === 'new-lineage'[\s\S]*replaceDraftContextSource[\s\S]*isPanelOpen\.value = true/);
    expect(phytoLabSource).toMatch(/--lab-lineage-top[\s\S]*--lab-lineage-height[\s\S]*--lab-mode-control-top[\s\S]*--lab-popup-top[\s\S]*--lab-stats-bottom/);
    expect(phytoLabSource).toMatch(/lab-content\.lab-mode-active[\s\S]*--lab-popup-top: calc\(var\(--lab-lineage-top\) \+ 5\.25rem\)[\s\S]*--lab-popup-bottom: calc\(var\(--lab-bottom-action-inset\) \+ var\(--lab-bottom-action-size\) \+ 0\.15rem\)/);
    expect(phytoLabSource).toMatch(/lineage-under-panel[\s\S]*top: var\(--lab-lineage-top\)[\s\S]*height: var\(--lab-lineage-height\)/);
    expect(phylogeneticTreeSource).toMatch(/overflow-y: visible/);
    expect(phylogeneticTreeSource).toMatch(/generation-filmstrip \{ @apply[^}]*bg-transparent/);
    expect(phylogeneticTreeSource).toMatch(/generation-carousel[\s\S]*justify-content: safe center/);
    expect(phylogeneticTreeSource).toMatch(/class="lineage-toolbar"[\s\S]*class="lineage-actions"/);
    expect(phylogeneticTreeSource).not.toMatch(/\.lineage-actions \{ @apply absolute/);
    expect(phylogeneticTreeSource).toMatch(/lineage-toolbar \{ @apply flex[^}]*justify-between[^}]*overflow-visible[^}]*px-2/);
    expect(phylogeneticTreeSource).toMatch(/lineage-navigator \{ @apply relative flex h-full min-w-0/);
    expect(phylogeneticTreeSource).not.toMatch(/lineage-navigator \{ @apply[^}]*w-full/);
    expect(phylogeneticTreeSource).toMatch(/lineage-actions \{ @apply[^}]*w-auto[^}]*shrink-0[^}]*overflow-visible/);
    expect(phylogeneticTreeSource).not.toMatch(/lineage-actions \{ @apply[^}]*(?:ml-auto|flex-1)/);
    expect(phylogeneticTreeSource).toMatch(/lineage-actions > \.mint \{ @apply w-\[4\.5rem\][^}]*shrink-0[\s\S]*context-menu \{ @apply w-auto/);
    expect(phylogeneticTreeSource).toMatch(/aria-label="Open genotype chemistry"[\s\S]*<FlaskConical[\s\S]*contextBadgeLabel/);
    expect(phylogeneticTreeSource).not.toMatch(/<b>Chemistry<\/b>/);
    expect(phylogeneticTreeSource).toMatch(/variant="dropdown"/);
    expect(phylogeneticTreeSource).toMatch(/:dropdown-top="dropdownTop"/);
    expect(lineageTreeDialogSource).toMatch(/dropdownStyle[\s\S]*--tree-dropdown-top[\s\S]*tree-backdrop\.dropdown[\s\S]*var\(--tree-dropdown-top/);
    expect(lineageTreeDialogSource).toMatch(/tree-backdrop" :class="variant"[\s\S]*tree-sheet" :class="variant"/);
    expect(lineageTreeDialogSource).toMatch(/variant: 'sheet'/);
    expect(lineageTreeDialogSource).toMatch(/Teleport to="body"[\s\S]*class="tree-backdrop"[\s\S]*class="tree-sheet"/);
    expect(lineageTreeDialogSource).toMatch(/class="tree-title"[\s\S]*class="tree-header-actions"/);
    expect(lineageTreeDialogSource).not.toMatch(/\.tree-sheet > header div \{/);
    expect(lineageTreeDialogSource).toMatch(/\.tree-header-actions \{ @apply flex shrink-0 flex-row/);
    expect(lineageTreeDialogSource).toMatch(/class="lineage-canvas"[\s\S]*class="tree-connectors"[\s\S]*treeLayout\.nodes/);
    expect(lineageTreeDialogSource).toMatch(/layoutRow[\s\S]*row, column[\s\S]*childNodes\.slice\(1\)[\s\S]*nextRow\+\+/);
    expect(lineageTreeDialogSource).toMatch(/parent\.row === child\.row[\s\S]*H \$\{child\.x\}[\s\S]*V \$\{childY\} H \$\{child\.x\}/);
    expect(phylogeneticTreeSource).toMatch(/class="mint[^"]*fc-control-chain[\s\S]*requestMint[\s\S]*emit\('mint'\)/);
    expect(phylogeneticTreeSource).toMatch(/dnaLabel\(generation\)/);
    expect(phylogeneticTreeSource).toMatch(/contextHashLabel\(generation\)/);
    expect(phylogeneticTreeSource).toMatch(/\^\[0-9a-f\]\{12,\}/);
    expect(phylogeneticTreeSource).toMatch(/localContexts\(activeGeneration\)[\s\S]*selectSavedContext\(context\)/);
    expect(phylogeneticTreeSource).toMatch(/ChemistryContextCard[\s\S]*contextKind\(activeGeneration, context\)/);
    expect(gardenTabSource).toMatch(/ChemistryContextCard[\s\S]*placementContextStatus\(context\)[\s\S]*confirmPlacementContext\(context\)/);
    expect(phylogeneticTreeSource).toMatch(/sourceOpen[\s\S]*externalContexts\(activeGeneration\)/);
    expect(chemistryContextCardSource).toMatch(/chemicalContextPreviewCells\(source\.value\)/);
    expect(chemistryContextCardSource).toMatch(/CHEMICAL_CONTEXT_PREVIEW_FAMILIES/);
    expect(chemistryContextCardSource).toMatch(/grid-cols-8 grid-rows-8/);
    expect(chemistryContextCardSource).toMatch(/requestIdleCallback/);
    expect(chemistryContextCardSource).not.toMatch(/C64 map|Provisional C64 ecology map/);
    expect(chemicalContextPreviewSource).toMatch(/CHEMICAL_CONTEXT_PREVIEW_VERSION = 'fc-chemical-context-preview-2'/);
    expect(chemicalContextPreviewSource).toMatch(/buildChemicalMotifFingerprint\(sourceOrContract/);
    expect(chemicalContextPreviewSource).not.toMatch(/atomInventoryOf|analyzeChemicalContext/);
    expect(chemistryContextCardSource).not.toMatch(/probe|responseClass|contextReactionFingerprint/i);
    expect(chemicalTagSource).not.toMatch(/deriveMolecularProperties\?\.\(\)\.archetype/);
    expect(chemicalModalSource).not.toMatch(/archetype: 'Unknown'/);
    expect(chemicalEcologySource).toMatch(/canonicalEntries[\s\S]*new Float32Array\(64\)[\s\S]*ecology\[16 \+ index\][\s\S]*TAIL_TRAITS[\s\S]*ecology\[63\]/);
    expect(chemicalEcologySource).not.toMatch(/ECOLOGY_DETAIL_LIMIT|hashUnit/);
    expect(chemistryContextHelpersSource).toMatch(/chemistryContextSourceFingerprint[\s\S]*JSON\.stringify\(chemistryContextSource\(context\)\)/);
    expect(phylogeneticTreeSource).toMatch(/:key="`\$\{context\.id\}:\$\{contextSourceFingerprint\(context\)\}`"/);
    expect(gardenTabSource).toMatch(/:key="`\$\{context\.id\}:\$\{contextSourceFingerprint\(context\)\}`"/);
    expect(chemistryContextCardSource).not.toMatch(/context-rose|ROSE_|<svg|<text|molecules|weightedQuantile|PREVIEW_TRAITS/);
    expect(rendererSource).toMatch(/Number\(item\?\.quantity \?\? item\?\.amount\)[\s\S]*amount,/);
    expect(rendererSource).not.toMatch(/amount: Math\.max\(1, Number\(item\.amount\)/);
    expect(chemicalResponseFingerprintSource).toMatch(/CHEMICAL_RESPONSE_FINGERPRINT_VERSION = 'fc-chemical-response-fingerprint-1'/);
    expect(chemicalResponseFingerprintSource).toMatch(/controlledChemicalContrast\(exposed, sourceControl, probeControl, emptyControl\)/);
    expect(chemicalResponseFingerprintSource).toMatch(/createChemicalResponseProbePanel/);
    expect(auditProjectionsSource).toMatch(/CHEMICAL_RESPONSE_FINGERPRINT_VERSION/);
    expect(auditProjectionsSource).toMatch(/chemicalResponseFingerprint\(source/);
    expect(auditProjectionsSource).toMatch(/contrast: 'exposed minus source-only control minus perturbant-only control plus empty-system baseline'/);
    expect(auditProjectionsSource).toMatch(/assumedVolumes/);
    expect(auditProjectionsSource).toMatch(/responseGeometryAudit: await responseGeometryAudit\(\)/);
    expect(auditProjectionsSource).not.toMatch(/contextResponseClass|contextReactionFingerprint|archetypes: sortedCounts|dbscan|clusterCandidates|novelSamples|uncertainty/);
    expect(chemistryContextHelpersSource).toMatch(/chemistryContextName[\s\S]*replace\(\/\\bcontext\\b\/gi, ''\)/);
    expect(phylogeneticTreeSource).not.toMatch(/contextCompounds|context-glyph/);
    expect(phylogeneticTreeSource).toMatch(/canRemoveLibraryContext\(activeGeneration, context\)[\s\S]*class="context-remove fc-icon-button"[\s\S]*removeSavedContext\(context\)/);
    expect(phytoLabSource).toMatch(/@remove-context="removeSavedContext"[\s\S]*lineageStore\.removeContextVariant\(activeNode\.value\.id, context\.id\)/);
    expect(lineageStoreSource).toMatch(/removeContextVariant = async \(nodeId, contextId\)[\s\S]*contextId === node\.selectedContextId[\s\S]*lineageAction\('removeContextLink'[\s\S]*contextLibrary: node\.contextLibrary\.filter/);
    expect(chemistryContextHelpersSource).toMatch(/chemistryContextShortId[\s\S]*replace\(\/\^ctx/);
    expect(phylogeneticTreeSource).toMatch(/class="lineage-actions"[\s\S]*class="mint[^"]*fc-control-chain[\s\S]*class="context-menu"[\s\S]*Teleport to="body"[\s\S]*class="context-menu-panel fc-menu"[\s\S]*class="context-create fc-icon-button fc-control-accent"[\s\S]*emit\('new-context'\)/);
    expect(phylogeneticTreeSource).not.toMatch(/class="generation-actions"/);
    expect(phylogeneticTreeSource).not.toMatch(/class="context-new"/);
    expect(phylogeneticTreeSource).toMatch(/placeContextPanel[\s\S]*actionAnchor = target\.closest\('\.lineage-actions'\)[\s\S]*actionRect\.right - width/);
    expect(phylogeneticTreeSource).toMatch(/context-menu-panel fc-menu" :style="contextPanelStyle"/);
    expect(phylogeneticTreeSource).toMatch(/max-w-\[calc\(100vw-1rem\)\]/);
    expect(phylogeneticTreeSource).toMatch(/generation-carousel[\s\S]*@scroll="contextOpen = false"/);
    expect(uiReadmeSource).toMatch(/fc-menu/);
    expect(phytoLabSource).toMatch(/@select-context="handleSelectContext"[\s\S]*setEnvironmentContextSource\(context\.source, 'lineage-saved'\)[\s\S]*lineageStore\.relinkContext\(targetNode, context\.source/);
    expect(lineageTreeDialogSource).toMatch(/contextHashLabel\(entry\.node\)/);
    expect(lineageTreeDialogSource).toMatch(/\^\[0-9a-f\]\{8,\}/);
    expect(phylogeneticTreeSource).not.toMatch(/context-panel-header|context-section-label|This genotype|Other genotypes/);
    expect(phylogeneticTreeSource).toMatch(/class="context-panel-footer"[\s\S]*Other contexts/);
    expect(phylogeneticTreeSource).not.toMatch(/contextMoleculeCount|contextSourceLabel|contextChemistryTraits/);
    expect(phylogeneticTreeSource).toMatch(/Link2Off[\s\S]*requestParentContext[\s\S]*emit\('inherit-context'\)/);
    expect(phylogeneticTreeSource).toMatch(/!context\.isDefault[\s\S]*localContexts\(node\)\.length > 1/);
    expect(phylogeneticTreeSource).not.toMatch(/context-row-state|>In use<|>Use<|<small>Chemistry<\/small>/);
    expect(phylogeneticTreeSource).not.toMatch(/context-action-text fc-chip/);
    expect(phylogeneticTreeSource).not.toMatch(/class="context-warning"|class="context-empty"|context-menu-title/);
    expect(phylogeneticTreeSource).not.toMatch(/\.context-menu-panel small \{/);
    expect(phylogeneticTreeSource).toMatch(/closeOverlayKey[\s\S]*treeOpen\.value = false[\s\S]*contextOpen\.value = false/);
    expect(phytoLabSource).toMatch(/togglePanel[\s\S]*closeLineageOverlays/);
    expect(phytoLabSource).toMatch(/@overlay-open="closePanel"/);
    expect(appSource).toMatch(/<PhytoLab[^>]*:active="currentPage === 'lab'"/);
    expect(phytoLabSource).toMatch(/watch\(\(\) => props\.active[\s\S]*closeLineageOverlays\(\)[\s\S]*contextInheritancePreview\.value = null/);
    expect(phylogeneticTreeSource).toMatch(/document\.addEventListener\('pointerdown', closeContextFromOutside\)/);
    expect(phylogeneticTreeSource).toMatch(/event\.key === 'Escape'/);
    expect(phytoLabSource).toMatch(/@inherit-context="previewParentContextInheritance"[\s\S]*Use parent chemistry\?[\s\S]*confirmParentContextInheritance[\s\S]*lineageStore\.clearContext/);
    expect(phylogeneticTreeSource).toMatch(/allow-new-lineage[\s\S]*allow-delete-selected[\s\S]*requestDelete = \(nodeId: string\)[\s\S]*emit\('delete-subtree', nodeId\)/);
    expect(lineageTreeDialogSource).toMatch(/Start new lineage[\s\S]*<span>New<\/span>/);
    expect(lineageTreeDialogSource).toMatch(/class="tree-node-entry"[\s\S]*class="tree-node-delete fc-icon-button fc-control-danger"[\s\S]*@click\.stop="requestDelete\(entry\.node\.id\)"/);
    expect(lineageTreeDialogSource).not.toMatch(/<span>Delete<\/span>/);
    expect(phytoLabSource).toMatch(/previewSubtreeDeletion = async \(nodeId\?: string\)[\s\S]*targetId = nodeId \|\| activeNode\.value\?\.id[\s\S]*previewDeleteSubtree\(targetId\)/);
    expect(phytoLabSource).toMatch(/deleteRequiresConnection: false/);
    expect(phytoLabSource).toMatch(/\.modal-overlay \{ @apply fixed inset-0 z-\[1000\] flex items-center justify-center/);
    expect(phytoLabSource).not.toMatch(/\.modal-overlay \{ @apply[^}]*items-end/);
    expect(phytoLabSource).toMatch(/labMode = ref<'normal' \| 'mutation' \| 'new-lineage' \| 'chemical-context'>/);
    expect(phytoLabSource).toMatch(/labMode\.value === 'mutation'[\s\S]*commitMutationCandidate[\s\S]*labMode\.value === 'new-lineage'[\s\S]*commitRootDraft[\s\S]*labMode\.value === 'chemical-context'[\s\S]*relinkContext/);
    expect(phytoLabSource).not.toMatch(/gameAction\('acceptMutation'[\s\S]*createChild/);
    expect(lineageStoreSource).toMatch(/const context = await persistContext\(contextSource, options\.name \|\| `Generation \$\{node\.generation\} context`\)/);
    expect(lineageStoreSource).not.toMatch(/reusableContextId/);
    expect(lineageStoreSource).toMatch(/lineageAction\('setContext', \{ nodeId: node\.id, contextId: context\.contextId \}\)[\s\S]*for \(const updated of result\.nodes \|\| \[\]\)[\s\S]*attachContextLibraryEntry[\s\S]*discardSpecimen\(updated\.id\)/);
    expect(actionButtonsSource).toMatch(/\$emit\('draft-again'\)/);
    expect(actionButtonsSource).toMatch(/draftMode === 'new-lineage'[\s\S]*draftMode === 'chemical-context'/);
    expect(actionButtonsSource).toMatch(/draft-actions \.action-top-left[\s\S]*var\(--lab-mode-control-top/);
    expect(actionButtonsSource).toMatch(/action-bottom-center action-settings[\s\S]*aria-label="Mode settings"/);
    expect(actionButtonsSource).toMatch(/action-bottom-left-secondary[\s\S]*var\(--lab-action-size\)[\s\S]*action-bottom-right-secondary/);
    expect(actionButtonsSource).toMatch(/class="action-button fc-control/);
    expect(uiReadmeSource).toMatch(/fc-control/);
    expect(actionButtonsSource).toMatch(/\.action-button[\s\S]*height: var\(--lab-action-size\)/);
    expect(phytoLabSource).toMatch(/--lab-bottom-action-size: clamp\(3rem, calc\(\(100vw - 3rem\) \/ 5\), 4\.25rem\)/);
    expect(phytoLabSource).toMatch(/max-width: 420px[\s\S]*--lab-bottom-action-gap: 0\.5rem; --lab-bottom-action-edge: 0\.5rem/);
    expect(actionButtonsSource).toMatch(/--growth-angle[\s\S]*conic-gradient\(var\(--fc-growth-ring\)[\s\S]*var\(--fc-growth-track\)/);
    expect(actionButtonsSource).toMatch(/action-mutate[^"]*fc-control-accent|fc-control-accent[^"]*action-mutate/);
    expect(actionButtonsSource).toMatch(/action-keep[^"]*fc-control-primary|fc-control-primary[^"]*action-keep/);
    expect(actionButtonsSource).toMatch(/action-grow-ten[^"]*fc-control-growth|fc-control-growth[^"]*action-grow-ten/);
    expect(actionButtonsSource).not.toMatch(/active:scale-\[0\.98\]/);
    expect(actionButtonsSource).not.toMatch(/--lab-action-x1|--lab-action-x2|--lab-action-x3|--lab-action-x4/);
    expect(actionButtonsSource).toMatch(/draftMode === 'chemical-context' \? 'Randomize chemical context'/);
    expect(labPanelSource).toMatch(/workflowMode === 'new-lineage'[\s\S]*New lineage[\s\S]*Chemical context/);
    expect(labPanelSource).toMatch(/panelOpen && workflowMode !== 'normal'/);
    expect(labPanelSource).toMatch(/panel-popup-body-chemistry/);
    expect(labPanelSource).not.toMatch(/chem-settings-panel|top-panel-button/);
    expect(labPanelSource).not.toMatch(/Select a lineage context/);
    expect(phytoLabSource).toMatch(/--lab-bottom-action-size:[\s\S]*--lab-bottom-action-gap:[\s\S]*--lab-bottom-action-edge:/);
    expect(actionButtonsSource).toMatch(/--lab-action-gap: var\(--lab-bottom-action-gap[\s\S]*--lab-action-edge: var\(--lab-bottom-action-edge/);
    expect(labPanelSource).toMatch(/lab-stats-panels[\s\S]*grid-template-columns: repeat\(2, minmax\(0, var\(--lab-bottom-action-size\)\)\)[\s\S]*width: calc\(\(var\(--lab-bottom-action-size\) \* 2\) \+ var\(--lab-bottom-action-gap/);
    expect(labPanelSource).toMatch(/stat-number \{ @apply w-full/);
    expect(labPanelSource).toMatch(/expression-card \{ @apply col-span-2[\s\S]*w-full/);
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

  it('requires an explicit context choice before placing a genotype with linked context variants', () => {
    expect(gardenTabSource).toMatch(/placementContextChoice = ref/);
    expect(gardenTabSource).toMatch(/const nodeContextChoices = \(node: any\)[\s\S]*node\?\.contextLibrary/);
    expect(gardenTabSource).toMatch(/if \(contexts\.length > 1\)[\s\S]*placementContextChoice\.value = \{ item, node: sourceNode, slotIndex: selectedSlot\.value, contexts \}/);
    expect(gardenTabSource).toMatch(/confirmPlacementContext[\s\S]*placeItemWithContext\(choice\.item, choice\.node, context, choice\.slotIndex\)/);
    expect(gardenTabSource).not.toMatch(/lineageStore\.relinkContext/);
    expect(gardenTabSource).toMatch(/await garden\.place\(placedSource, slotIndex, context\?\.id \|\| node\.selectedContextId\)/);
  });

  it('removes deleted lineage subtrees from Garden persistence', () => {
    expect(phytoLabSource).toMatch(/confirmSubtreeDeletion[\s\S]*gardenStore\.forgetNodes\(\[\.\.\.removedIds\]\)/);
    expect(gardenStoreSource).toMatch(/const forgetNodes = \(nodeIds\)[\s\S]*items\.value = items\.value\.filter\(\(item\) => !removed\.has\(item\.nodeId\)\)[\s\S]*persistLocalState\(\)/);
  });

  it('uses the five production tabs and exposes Chemistry only with dev tabs', () => {
    expect(bottomNavigationSource).toMatch(/'chain'[\s\S]*'garden'[\s\S]*'lab'[\s\S]*'market'[\s\S]*'social'/);
    expect(bottomNavigationSource).toMatch(/props\.devFeatures \? \[\{ id: 'chemistry', label: 'CHEM'/);
    expect(bottomNavigationSource).toMatch(/id: 'chemistry'[\s\S]*id: 'evolution'[\s\S]*id: 'guide'/);
    expect(labPanelSource).toMatch(/workflowMode === 'chemical-context'[\s\S]*ContextChemistryEditor/);
    expect(labPanelSource).not.toMatch(/showContextModal|Load Chemical Context|header-context-actions|header-tools|Save current context/);
    expect(labPanelSource).not.toMatch(/ChemicalRenderer/);
    expect(rendererSource).not.toMatch(/@add-chem|@add-notation-chem|@load-context|:chemicals|creation-context-source|handleAddChem|handleLoadContext/);
    expect(phylogeneticTreeSource).toMatch(/class="context-menu-trigger fc-control"[\s\S]*localContexts\(activeGeneration\)[\s\S]*emit\('select-context', context\)/);
    expect(phylogeneticTreeSource).toMatch(/startNewContext[\s\S]*contextOpen\.value = false[\s\S]*treeOpen\.value = false[\s\S]*emit\('new-context'\)/);
    expect(contextChemistryEditorSource).toMatch(/class="editor-status"[\s\S]*context-strip[\s\S]*saved-strip[\s\S]*sandbox-panel[\s\S]*PeriodicTable compact[\s\S]*pushSandboxToContext/);
    expect(contextChemistryEditorSource).toMatch(/saved-strip[\s\S]*flowerStore\.customChemicals[\s\S]*pushSavedMoleculeToContext/);
    expect(contextChemistryEditorSource).not.toMatch(/activeTab|context-editor-tabs|registry-layout|registry-section|chemicalStore\.allContexts|loadSavedContext|randomize-context|Shuffle|current-context-rail/);
    expect(contextChemistryEditorSource).toMatch(/\.context-editor \{ @apply flex h-full min-h-0 flex-col gap-2 overflow-hidden/);
    expect(contextChemistryEditorSource).toMatch(/\.builder-layout \{ @apply grid min-h-0 flex-1/);
    expect(contextChemistryEditorSource).toMatch(/\.sandbox-panel \{ @apply grid min-h-0 overflow-hidden grid-cols-\[minmax\(0,1fr\)_4\.75rem\]/);
    expect(periodicTableSource).toMatch(/compactRadii[\s\S]*compactRows[\s\S]*compactMaxCellSize[\s\S]*compactGridStyle/);
    expect(periodicTableSource).toMatch(/--compact-cell-rows[\s\S]*Math\.ceil\(compactMaxCellSize\.value \/ 2\)/);
    expect(periodicTableSource).toMatch(/v-if="compact"[\s\S]*:style="compactGridStyle"[\s\S]*R\{\{ radius\.toFixed\(1\) \}\}[\s\S]*V\{\{ row\.valence \}\}[\s\S]*compact-element-button/);
    expect(periodicTableSource).toMatch(/\.compact-matrix \{[\s\S]*overflow-auto[\s\S]*grid-template-rows:[\s\S]*var\(--compact-cell-rows\)[\s\S]*\.matrix-cell \{ @apply grid min-h-0 grid-cols-2 content-start gap-1 overflow-hidden/);
  });
});
