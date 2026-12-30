import { config } from '../config.js';
import { Cell } from './cell.js';
import { Chemical } from './chemical.js';
import { normalizeContext, serializeCanonicalContext, toCanonicalContextObject } from './contextChemistry.js';
import { clamp, clamp01, DeterministicRng, stableHashString } from './determinism.js';
import { createEmptyIntent, GeneVM } from './genevm.js';
import { Genotype } from './genotype.js';
import { Hypergraph } from './hypergraph.js';
import { PhysicsXPBD } from './physicsXPBD.js';

/**
 * Complete emergent botanical organism uniting:
 * 1. Procedural molecular-graph chemistry & Beer-Lambert chromophore optics
 * 2. Cis-regulated `hg01` Genotype & zero-alloc register GeneVM
 * 3. Closed 2-manifold triangular Mesh Hypergraph + SoA Float32Array XPBD physics
 */
export class Flower {
  constructor({
    id = null,
    name = '',
    genotype = null,
    context = null,
    generation = 0,
    parentIds = [],
    maxVertices = config.hypergraph.maxVertices,
    ledgeRadius = 0.52,
    maxCascadeDrop = 1.45,
  } = {}) {
    this.genotype = genotype instanceof Genotype
      ? genotype
      : typeof genotype === 'string'
        ? Genotype.fromHexString(genotype)
        : new Genotype();
    this.context = normalizeContext(context);
    this.generation = generation;
    this.parentIds = Array.isArray(parentIds) ? [...parentIds] : [];

    const identityMaterial = `${this.genotype.toHexString()}::${serializeCanonicalContext(this.context)}`;
    this.identityKey = stableHashString(identityMaterial);
    this.id = id || `flw_${this.identityKey}`;
    this.name = name || this._deriveBotanicalName();

    this.age = 0;
    this.hypergraph = new Hypergraph({ maxVertices });
    this.physics = new PhysicsXPBD({ ledgeRadius, maxCascadeDrop });
    this.vm = new GeneVM();
    this._intentScratch = createEmptyIntent();

    this.cells = new Map();
    this.basinReservoir = new Map();
    this.exudateBuffer = new Map(); // Leached secondary metabolites flowing downstream!
    this.expressedGenes = new Set();
    this.seeds = [];
    this.lastGrowAt = 0;
    this._telemetryCache = null;
    this._telemetryCacheKey = '';
    this._stateMutationRev = 0;
    this._vPosScratch = new Float32Array(0);
    this._vColScratch = new Float32Array(0);
    this._vOptScratch = new Float32Array(0);
    this._energySnap = new Float32Array(0);
    this._energyDelta = new Float32Array(0);
    this._usedStamp = new Uint32Array(0);
    this._usedStampGen = 0;
    this._cellById = [];

    this.fitness = {
      solarCapture: 0.65,
      hydraulicBalance: 0.75,
      structuralIntegrity: 0.85,
      pollenExport: 0.0,
      vitality: 0.75,
      score: 0.55,
    };

    this._initBootstrapOrganism();
  }

  _deriveBotanicalName() {
    return 'Seed ' + stableHashString(this.genotype.toHexString()).slice(-5).toUpperCase();
  }

  _initBootstrapOrganism() {
    this._refillBasin(1.0);
    for (let v = 0; v <= 3; v++) {
      const cell = new Cell(v, {
        generation: 0,
        energy: v === 0 ? 0.75 : 0.68,
        structuralMass: v === 0 ? 0.65 : 0.34,
      });
      cell.absorbFromReservoir(this.basinReservoir, 0.4, this.genotype.getCompiledContracts()[0]);
      this.cells.set(v, cell);
    }
    this.physics.syncFromFlower(this.hypergraph, this.cells);
    this.physics.step(10);
    this.physics.snapshotPreviousPositions();
    this.evaluateFitness();
  }

  _refillBasin(infusionScale = 1.0, upstreamCascade = null) {
    const rate = clamp(this.context.infusionRate * infusionScale, 0.02, 1.0);
    for (const { chemical, amount } of this.context.molecules) {
      const sk = chemical.getStructuralKey();
      const cur = this.basinReservoir.get(sk);
      const target = amount * 1.4;
      if (cur) {
        cur.amount = Math.min(target, cur.amount + amount * rate);
      } else {
        this.basinReservoir.set(sk, { chemical, amount: amount * rate });
      }
    }

    // Receive leached secondary metabolites cascading down from upper Babylonian terraces!
    if (upstreamCascade instanceof Map) {
      for (const [sk, entry] of upstreamCascade.entries()) {
        if (!(entry.amount > 0.005)) continue;
        const cur = this.basinReservoir.get(sk);
        if (cur) {
          cur.amount = Math.min(8, cur.amount + entry.amount);
        } else if (this.basinReservoir.size < 14) {
          this.basinReservoir.set(sk, { chemical: entry.chemical, amount: entry.amount });
        }
      }
    }
  }

  setContext(nextContext) {
    this.context = normalizeContext(nextContext);
    this._refillBasin(0.6);
    this._stateMutationRev++;
  }

  /**
   * Advances ontogenesis, procedural chemistry, GeneVM execution, hypergraph rewrites,
   * and XPBD physical relaxation by `steps` biological ticks.
   */
  grow(steps = 1, {
    terraceLight = 0.85,
    terraceMoisture = 0.85,
    upstreamCascade = null,
    physicsStepsPerGrow = 8,
    maxRewritesPerTick = 3,
    preserveExudate = false,
  } = {}) {
    const compiled = this.genotype.getCompiledContracts();
    if (!preserveExudate) this.exudateBuffer.clear();
    this.physics.snapshotPreviousPositions();

    for (let s = 0; s < steps; s++) {
      // Vertices present before this step's divisions keep their growth pose
      // anchored during the solve (see PhysicsXPBD.step anchorCount).
      let settledCount = this.physics.count;
      this.age++;
      this.expressedGenes.clear();
      this._refillBasin(terraceMoisture, s === 0 ? upstreamCascade : null);

      const edgeTable = this.hypergraph.getUndirectedEdgeTable();
      const { degrees, adjOffsets, adjTargets } = edgeTable;

      const px = this.physics.px;
      const py = this.physics.py;
      const pz = this.physics.pz;
      const idToIdx = this.physics._idToIdx;
      const L = this.physics.baseEdgeLength;
      const basalFilmY = L * 1.28;
      const ledgeR = this.physics.ledgeRadius;
      const cellById = this._cellById;
      if (cellById.length <= this.hypergraph.maxVertexId + 1) {
        cellById.length = this.hypergraph.maxVertexId + 32;
      }
      for (const [v, cell] of this.cells.entries()) {
        cellById[v] = cell;
      }

      const rewriteRequests = [];

      // 1. Strictly cell-local sensing, basal-only substrate uptake, GeneVM execution, and reactions
      for (const [v, cell] of this.cells.entries()) {
        const idx = idToIdx[v];
        const x = idx >= 0 ? px[idx] : 0;
        const y = idx >= 0 ? py[idx] : L * 0.72;
        const z = idx >= 0 ? pz[idx] : 0;
        const r = Math.hypot(x, z);

        // Local canopy self-shading & neighbor energy/chemical gradient (zero global minY/maxY or maxHop)
        const start = adjOffsets[v];
        const end = adjOffsets[v + 1];
        const deg = Math.max(1, end - start);
        let overheadCount = 0;
        let higherChemNeighbors = 0;
        const myTotalChem = cell.totalChemicalAmount();
        for (let m = start; m < end; m++) {
          const nbId = adjTargets[m];
          const nbIdx = nbId < idToIdx.length ? idToIdx[nbId] : -1;
          if (nbIdx >= 0 && py[nbIdx] > y + L * 0.24) overheadCount++;
          const nbCell = cellById[nbId];
          if (nbCell && nbCell.totalChemicalAmount() > myTotalChem + 0.05) higherChemNeighbors++;
        }
        const localOpenSky = 1 - (overheadCount / deg) * 0.72;
        cell.lightExposure = clamp01(terraceLight * (0.28 + localOpenSky * 0.72));

        // Basal-only reservoir uptake: only cells physically touching the wet planter substrate
        // absorb directly from basinReservoir; all aerial cells rely on edge-to-edge transport.
        const inSoilContact = v === 0 || (y <= basalFilmY && r <= ledgeR + L * 0.25);
        const contactWeight = v === 0
          ? 1.0
          : inSoilContact
            ? clamp01(1 - Math.max(0, y - 0.02) / Math.max(1e-4, basalFilmY))
            : 0;
        if (contactWeight > 0) {
          cell.absorbFromReservoir(this.basinReservoir, 0.34 * contactWeight * terraceMoisture, compiled[cell.lastGeneIndex] ?? null);
        }

        const degree = degrees[v];
        // Local vascular depletion channel: 0 at direct wet substrate contact, rising locally downstream
        const localDepletion = clamp01((1 - contactWeight) * (0.45 + 0.35 * (higherChemNeighbors / deg) + 0.20 * clamp01(1 - myTotalChem / 3.5)));
        const state8 = cell.updateStateVector(localDepletion, degree);
        const intent = this.vm.execute(compiled, state8, cell.epigenetic, cell.age, this.generation, this._intentScratch, cell.ligands);

        for (let g = 0; g < (intent.activeGeneCount || 0); g++) {
          this.expressedGenes.add(this.vm._topIdx[g]);
        }

        cell.metabolize(intent, this.exudateBuffer, compiled[intent.primaryGene] ?? null);

        if (intent.rewriteFamily !== 'none' && intent.rewriteWeight > 0.18 && cell.canDivide(0.36)) {
          // Purely local morphogenetic division priority (zero global hop/maxHop apical formula)
          const priority = intent.rewriteWeight * (0.42 + cell.energy * 0.36 + cell.state8[4] * 0.22 + Math.max(0, cell.polarPump) * 0.15);
          if (priority > 0.14) {
            rewriteRequests.push({
              vertexId: v,
              family: intent.rewriteFamily,
              priority,
              selectorBias: intent.cleavageAngle ?? clamp01(cell.epigenetic[1] * 0.5 + 0.5),
              extrudeDrive: intent.extrudeDrive ?? 0.38,
            });
          }
        } else if (v > 3 && cell.age >= 6 && cell.energy < 0.09 && (intent.apoptosisDrive || 0) > 0.26 && this.cells.size > 6) {
          rewriteRequests.push({
            vertexId: v,
            family: 'collapse',
            priority: 0.16 + intent.apoptosisDrive * 0.45,
            selectorBias: intent.cleavageAngle ?? 0.5,
            extrudeDrive: 0,
          });
        } else if (v > 0 && degree >= 5 && (intent.intercalateDrive || 0) > 0.44 && cell.energy >= 0.18 && ((this.age + v) & 3) === 0) {
          rewriteRequests.push({
            vertexId: v,
            family: 'edge-flip',
            priority: 0.15 + intent.intercalateDrive * 0.22,
            selectorBias: intent.cleavageAngle ?? 0.5,
            extrudeDrive: 0,
          });
        }
      }

      // 2. Purely edge-local chemical & energy transport across tissue graph
      this._transportAcrossTissue(edgeTable);

      // 3. Apply top purely vertex-local closed-manifold hypergraph rewrites
      let appliedRewrites = 0;
      if (rewriteRequests.length > 0) {
        // Compare peers at the same tick boundary over CSR adjacency (zero Set lookups).
        const { adjOffsets, adjTargets } = edgeTable;
        for (let r = 0; r < rewriteRequests.length; r++) {
          const request = rewriteRequests[r];
          if (request.family === 'collapse' || request.family === 'edge-flip') continue;
          const vId = request.vertexId;
          const energy = cellById[vId].energy;
          let stronger = 0;
          const start = adjOffsets[vId];
          const end = adjOffsets[vId + 1];
          for (let m = start; m < end; m++) {
            const nbCell = cellById[adjTargets[m]];
            if (nbCell && nbCell.energy > energy + 0.04) stronger++;
          }
          request.priority /= 1 + stronger * 0.65;
        }
        rewriteRequests.sort((a, b) => b.priority - a.priority);

        const neededStamp = this.hypergraph.maxVertexId + 16;
        if (this._usedStamp.length < neededStamp) {
          this._usedStamp = new Uint32Array(Math.max(64, neededStamp * 2));
          this._usedStampGen = 0;
        }
        let stampVal = ++this._usedStampGen;
        if (stampVal >= 0x7fffffff) {
          this._usedStamp.fill(0);
          stampVal = this._usedStampGen = 1;
        }
        let usedStamp = this._usedStamp;
        let appliedCount = 0;

        for (let r = 0; r < rewriteRequests.length; r++) {
          const req = rewriteRequests[r];
          if (req.priority <= 0.14 || appliedCount >= maxRewritesPerTick) break;
          if (usedStamp[req.vertexId] === stampVal) continue;

          const parentCell = cellById[req.vertexId] || this.cells.get(req.vertexId);
          if (!parentCell) continue;

          if (req.family === 'collapse') {
            if (this.cells.size <= 6 || parentCell.energy >= 0.12) continue;
            const res = this.hypergraph.applyEdgeCollapse(req.vertexId, req.selectorBias);
            if (!res.applied) continue;
            appliedCount++;
            this.hypergraph.markVertexAndNeighbors(res.mergedInto, usedStamp, stampVal);
            const survivor = cellById[res.mergedInto] || this.cells.get(res.mergedInto);
            if (survivor) parentCell.resorbInto(survivor, this.exudateBuffer);
            this.cells.delete(res.removedVertex);
            cellById[res.removedVertex] = undefined;
            const removedIdx = this.physics.removeVertex(res.removedVertex);
            if (removedIdx >= 0 && removedIdx < settledCount) settledCount--;
            continue;
          }

          if (req.family === 'edge-flip') {
            const res = this.hypergraph.applyEdgeFlip(req.vertexId, req.selectorBias);
            if (!res.applied) continue;
            appliedCount++;
            parentCell.energy = clamp01(parentCell.energy - 0.015);
            usedStamp[req.vertexId] = stampVal;
            if (res.flippedEdge) {
              usedStamp[res.flippedEdge[0]] = stampVal;
              usedStamp[res.flippedEdge[1]] = stampVal;
            }
            continue;
          }

          if (this.hypergraph.vertexCount >= this.hypergraph.maxVertices) continue;
          if (!parentCell.canDivide(0.36)) continue;

          const res = this.hypergraph.applyRewrite(req.vertexId, req.family, req.selectorBias);
          if (!res.applied) continue;

          appliedCount++;
          if (res.newVertices.length + this.hypergraph.maxVertexId + 4 >= usedStamp.length) {
            const grown = new Uint32Array((this.hypergraph.maxVertexId + 32) * 2);
            grown.set(usedStamp);
            this._usedStamp = usedStamp = grown;
          }
          this.hypergraph.markVertexAndNeighbors(req.vertexId, usedStamp, stampVal);

          for (let k = 0; k < res.newVertices.length; k++) {
            const newId = res.newVertices[k];
            const daughter = parentCell.spawnDaughter(newId, res.newVertices.length - k, k === 0);
            this.cells.set(newId, daughter);
            cellById[newId] = daughter;
            if (res.family === 'vertex-split' && res.splitAxis) {
              const [pId, ri, rj] = res.splitAxis;
              this.physics.seedSplitVertex(
                newId,
                pId,
                ri,
                rj,
                this.hypergraph.getNeighbors(newId),
                daughter.morphogenesis.tropism,
                Math.min(0.26, (req.extrudeDrive || 0.38) * 0.58),
              );
              continue;
            }
            const triangle = res.anchorTriangles?.[k];
            if (!triangle && res.anchorEdges?.[0]) {
              // Edge split: the daughter starts on the split edge.
              const [a, b, c, d] = res.anchorEdges[0];
              this.physics.seedEdgeVertex(newId, a, b, c, d, daughter.morphogenesis.tropism);
              continue;
            }
            const anchor = triangle || this.hypergraph.getNeighbors(newId);
            const extrude = req.extrudeDrive || 0.42;
            this.physics.seedNewVertex(newId, anchor, extrude, daughter.morphogenesis.tropism);
          }
        }
        appliedRewrites = appliedCount;
      }

      // 4. Relax 3D manifold coordinates with SoA XPBD
      this.physics.syncFromFlower(this.hypergraph, this.cells, cellById);
      this.physics.step(physicsStepsPerGrow, { lightDirectionY: terraceLight, anchorCount: settledCount });

      // 5. Evaluate natural ecological fitness & seed condensation (skip redundant intermediate scans)
      const mayCondense = this.age >= config.selection.matureAge && this.age % 6 === 0 && this.seeds.length < 6;
      if (s === steps - 1 || mayCondense) {
        this.evaluateFitness(terraceLight, terraceMoisture);
        if (mayCondense) this._tryCondenseSeed();
      }
    }

    this._stateMutationRev++;
    this.lastGrowAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return this;
  }

  _transferSolutes(source, sink) {
    const srcLen = source._chemCount;
    if (srcLen === 0) return;
    const importCap = config.chemistry.maxCellSpecies - 2;
    const srcIds = source._chemIds;
    const srcAmts = source._chemAmts;
    const srcRefs = source._chemRefs;
    const sinkIds = sink._chemIds;
    const sinkAmts = sink._chemAmts;
    const rate = 0.20 * (1 + Math.max(0, source.polarPump) * 0.45);

    let moved = 0;
    let sourceChanged = false;
    let hasDepleted = false;
    let sinkChanged = false;

    for (let i = 0; i < srcLen; i++) {
      const srcAmt = srcAmts[i];
      if (srcAmt <= 0.03) continue;
      const chemId = srcIds[i];
      const chem = srcRefs[i];

      let sinkSlot = -1;
      const sinkLen = sink._chemCount;
      for (let j = 0; j < sinkLen; j++) {
        if (sinkIds[j] === chemId) {
          sinkSlot = j;
          break;
        }
      }
      if (sinkSlot < 0 && sinkLen >= importCap) continue;

      const sinkAmt = sinkSlot >= 0 ? sinkAmts[sinkSlot] : 0;
      const delta = srcAmt - sinkAmt;
      if (delta <= 0.02) continue;
      const flux = delta * chem.traits.mobility;
      if (flux <= 0.015) continue;

      let accepted;
      if (sinkSlot >= 0) {
        accepted = Math.min(12 - sinkAmt, flux * rate);
        if (accepted > 0) {
          sinkAmts[sinkSlot] = sinkAmt + accepted;
          sinkChanged = true;
        }
      } else {
        accepted = sink.importChemical(chem, flux * rate);
      }
      if (accepted > 0) {
        const rem = srcAmt - accepted;
        srcAmts[i] = rem;
        if (rem <= 1e-4) hasDepleted = true;
        sourceChanged = true;
        if (++moved >= 4) break;
      }
    }

    if (hasDepleted) {
      let w = 0;
      for (let i = 0; i < srcLen; i++) {
        if (srcAmts[i] > 1e-4) {
          srcIds[w] = srcIds[i];
          srcAmts[w] = srcAmts[i];
          srcRefs[w] = srcRefs[i];
          w++;
        }
      }
      srcRefs.length = w;
      source._chemCount = w;
      source._structureRev++;
    }
    if (sourceChanged) source._chemRevision++;
    if (sinkChanged) sink._chemRevision++;
  }

  _transportAcrossTissue(edgeTable = this.hypergraph.getUndirectedEdgeTable()) {
    // Jacobi-buffered energy diffusion eliminates vertex-ID teleportation across hops in one tick.
    const cap = this.hypergraph.maxVertexId + 2;
    if (this._energySnap.length < cap) {
      const next = Math.max(64, cap * 2);
      this._energySnap = new Float32Array(next);
      this._energyDelta = new Float32Array(next);
    }
    const eSnap = this._energySnap;
    const eDelta = this._energyDelta;
    const cellById = this._cellById;
    const ensureLookup = cellById.length < cap;
    if (ensureLookup) cellById.length = cap + 16;
    for (const [v, cell] of this.cells.entries()) {
      eSnap[v] = cell.energy;
      eDelta[v] = 0;
      if (ensureLookup) cellById[v] = cell;
    }

    const { edgePairs, edgeCount, degrees } = edgeTable;
    const reverseSoluteOrder = (this.age & 1) === 1;
    const pairEnd = edgeCount * 2;
    for (let e = 0; e < pairEnd; e += 2) {
      const v = edgePairs[e];
      const nbId = edgePairs[e + 1];
      const cell = cellById[v];
      const nb = cellById[nbId];
      if (!cell || !nb) continue;

      // Purely edge-local energy diffusion + antisymmetric polarPump differential (zero global hopArr)
      const pumpBias = (cell.polarPump - nb.polarPump) * 0.03;
      const eV = eSnap[v];
      const eNb = eSnap[nbId];
      const degV = degrees[v] || 1;
      const degNb = degrees[nbId] || 1;
      const maxOut = Math.min(eV / degV, (1 - eNb) / degNb);
      const maxIn = Math.min(eNb / degNb, (1 - eV) / degV);
      const eFlux = Math.max(-maxIn, Math.min(maxOut, (eV - eNb) * 0.14 + pumpBias));
      eDelta[v] -= eFlux;
      eDelta[nbId] += eFlux;

      // Alternate solute direction order by tick parity so neither vertex ID end is favored.
      if (reverseSoluteOrder) {
        if (nb._chemCount > 0) this._transferSolutes(nb, cell);
        if (cell._chemCount > 0) this._transferSolutes(cell, nb);
      } else {
        if (cell._chemCount > 0) this._transferSolutes(cell, nb);
        if (nb._chemCount > 0) this._transferSolutes(nb, cell);
      }
    }

    for (const [v, cell] of this.cells.entries()) {
      if (eDelta[v] !== 0) cell.energy = clamp01(eSnap[v] + eDelta[v]);
    }
  }

  /**
   * Computes clean ecological fitness metrics emerging directly from the plant's physical form,
   * solar interception, hydraulic turgor, structural support, and floral bloom!
   */
  evaluateFitness(terraceLight = 0.85, terraceMoisture = 0.85) {
    const n = this.cells.size;
    if (n === 0) return this.fitness;

    let sumEnergy = 0;
    let sumTurgor = 0;
    let sumPollen = 0;
    let sumStiff = 0;
    let sumPhoto = 0;
    let pollenCells = 0;

    let maxR = 0.1;
    let maxY = 0.1;
    let minY = 0;
    const px = this.physics.px;
    const py = this.physics.py;
    const pz = this.physics.pz;
    const idToIdx = this.physics._idToIdx;

    for (const [v, cell] of this.cells.entries()) {
      sumEnergy += cell.energy;
      sumTurgor += cell.turgor;
      const surfAmt = cell.surfacePollenAmount();
      sumPollen += surfAmt;
      sumStiff += cell.structuralMass;
      sumPhoto += cell.state8[4] * cell.lightExposure;
      if (surfAmt > 0.05) pollenCells++;

      const idx = idToIdx[v];
      const x = idx >= 0 ? px[idx] : 0;
      const y = idx >= 0 ? py[idx] : 0.2;
      const z = idx >= 0 ? pz[idx] : 0;
      const r = Math.sqrt(x * x + z * z);
      if (r > maxR) maxR = r;
      if (y > maxY) maxY = y;
      if (y < minY) minY = y;
    }

    const avgEnergy = sumEnergy / n;
    const avgTurgor = sumTurgor / n;
    const avgStiff = sumStiff / n;
    const solarCapture = clamp01((sumPhoto / n) * 1.45 + (maxR * 0.22) * terraceLight);
    const hydraulicBalance = clamp01(avgTurgor * 0.75 + terraceMoisture * 0.25);

    // Over-extended reach without commensurate structural stiffness lowers mechanical integrity
    const span = (maxY - minY) + maxR;
    const requiredStiff = clamp01(span * 0.18);
    const structuralIntegrity = clamp01(1 - Math.max(0, requiredStiff - avgStiff) * 1.3);

    const maturity = clamp01(n / 28);
    const pollenExport = clamp01((sumPollen / n) * 2.8 + (pollenCells / Math.max(4, n)) * 0.65);
    const vitality = clamp01(avgEnergy * 0.48 + hydraulicBalance * 0.32 + structuralIntegrity * 0.20);

    const score = clamp01(
      vitality * 0.32
      + solarCapture * 0.24
      + structuralIntegrity * 0.16
      + pollenExport * 0.18
      + maturity * 0.10,
    );

    this.fitness = {
      solarCapture: Number(solarCapture.toFixed(3)),
      hydraulicBalance: Number(hydraulicBalance.toFixed(3)),
      structuralIntegrity: Number(structuralIntegrity.toFixed(3)),
      pollenExport: Number(pollenExport.toFixed(3)),
      vitality: Number(vitality.toFixed(3)),
      score: Number(score.toFixed(3)),
    };
    return this.fitness;
  }

  _tryCondenseSeed() {
    if (this.age < config.selection.matureAge) return;
    if (this.seeds.length >= 6) return;
    if ((this.fitness.pollenExport || 0) < 0.16 || this.fitness.vitality < 0.35) return;
    if (this.age % 6 !== 0) return;

    const rng = new DeterministicRng(`${this.identityKey}:seed:${this.age}:${this.seeds.length}`);
    const childGenotype = this.genotype.mutate({ stride: 'explore', rng });
    this.seeds.push({
      id: `seed_${this.id}_${this.age}`,
      parentNodeId: this.id,
      createdAtAge: this.age,
      genotypeHex: childGenotype.toHexString(),
      fitnessAtBirth: this.fitness.score,
    });
  }

  // Condense a cross-pollinated seed using foreign genotype delivered by a bee.
  condenseCrossSeed(donorGenotypeHex, donorNodeId = null) {
    if (!donorGenotypeHex || this.seeds.length >= 8) return null;
    try {
      const donor = Genotype.fromHexString(donorGenotypeHex);
      const rng = new DeterministicRng(`${this.identityKey}:xpoll:${this.age}:${this.seeds.length}:${donorGenotypeHex.slice(0, 12)}`);
      const child = Genotype.crossover(this.genotype, donor, rng).mutate({ stride: 'explore', rng });
      const seed = {
        id: `xseed_${this.id}_${this.age}_${this.seeds.length}`,
        parentNodeId: this.id,
        donorNodeId,
        createdAtAge: this.age,
        genotypeHex: child.toHexString(),
        fitnessAtBirth: this.fitness.score,
        crossPollinated: true,
      };
      this.seeds.push(seed);
      return seed;
    } catch {
      return null;
    }
  }

  // Top vertices bearing emergent surface-pool molecules, ranked strictly by optical attraction.
  getPollenSites(maxSites = 6) {
    const sites = [];
    for (const [v, cell] of this.cells.entries()) {
      if (v === 0) continue;
      const amount = cell.surfacePollenAmount();
      if (amount <= 0.01) continue;
      const attraction = cell.surfacePollenAttraction();
      sites.push({ vertexId: v, amount, attraction, appearance: cell.getAppearance() });
    }
    sites.sort((a, b) => b.attraction - a.attraction);
    return sites.slice(0, maxSites);
  }

  // Withdraw mobile molecules from a vertex's surface pool (e.g. a visiting bee).
  collectSurfacePollen(vertexId, maxAmount = 0.6) {
    const cell = this.cells.get(vertexId);
    if (!cell) return [];
    const taken = cell.withdrawSurface(maxAmount);
    if (taken.length) this._stateMutationRev++;
    return taken;
  }

  // Offer surface chemicals (e.g. bee pollen load) through normal competitive uptake on exposed cells.
  // When debitEntries is true, subtracts the exact accepted amount from each input entry.
  offerChemicals(entries, { maxDose = 0.5, debitEntries = false } = {}) {
    if (!entries?.length) return 0;
    const dose = entries.map(({ chemical, amount }) => ({ chemical, amount: Math.min(amount, maxDose) }));
    const initialByEntry = dose.map((e) => e.amount);
    const initial = initialByEntry.reduce((s, a) => s + a, 0);
    if (initial <= 1e-4) return 0;
    const contracts = this.genotype.getCompiledContracts();
    const competitors = [...this.context.molecules, ...dose];
    for (const cell of this.cells.values()) {
      if (dose.every((e) => e.amount <= 0.005)) break;
      const access = 0.10 + clamp01(cell.lightExposure) * 0.24;
      cell.absorbFromReservoir(dose, access, contracts[cell.lastGeneIndex], competitors);
    }
    let accepted = 0;
    for (let k = 0; k < dose.length; k++) {
      const taken = Math.max(0, initialByEntry[k] - dose[k].amount);
      accepted += taken;
      if (debitEntries && taken > 0) {
        entries[k].amount = Math.max(0, entries[k].amount - taken);
      }
    }
    if (accepted > 0) {
      this.physics.syncFromFlower(this.hypergraph, this.cells);
      this._stateMutationRev++;
    }
    return accepted;
  }

  setEnvironmentStimulus(stimulus = {}) {
    return this.physics.setEnvironmentStimulus(stimulus);
  }

  tickIdlePhysics(dt = 1 / 60, options = undefined) {
    return this.physics.relax(dt, undefined, options);
  }

  // A finite root drench of one spring species enters basal substrate-contact cells
  // and competes against the complete mixture for receptor binding.
  offerCompound(id) {
    const source = this.context.molecules.find((entry) => entry.chemical.id === id);
    if (!source) return 0;
    const dose = { ...source };
    const contracts = this.genotype.getCompiledContracts();
    const basalFilmY = this.physics.baseEdgeLength * 1.65;
    const idToIdx = this.physics._idToIdx;
    const py = this.physics.py;
    for (const cell of this.cells.values()) {
      if (dose.amount <= 0.01) break;
      const idx = cell.id < idToIdx.length ? idToIdx[cell.id] : -1;
      const y = idx >= 0 ? py[idx] : 0.05;
      if (cell.id !== 0 && y > basalFilmY) continue;
      const contact = cell.id === 0 ? 1 : clamp01(1 - Math.max(0, y - 0.02) / basalFilmY);
      cell.absorbFromReservoir([dose], 0.28 * contact, contracts[cell.lastGeneIndex], this.context.molecules);
    }
    const accepted = source.amount - dose.amount;
    if (accepted > 0) {
      this.physics.syncFromFlower(this.hypergraph, this.cells);
      this._stateMutationRev++;
    }
    return accepted;
  }

  getTelemetrySummary() {
    const cacheKey = `${this.age}:${this.hypergraph.topologyRevision}:${this.physics._poseRevision}:${this._stateMutationRev}`;
    if (this._telemetryCache && this._telemetryCacheKey === cacheKey) {
      return this._telemetryCache;
    }

    const speciesTotals = new Map();
    let energy = 0;
    let maxY = 0.2;
    let minY = 0;
    let maxR = 0.2;

    const px = this.physics.px;
    const py = this.physics.py;
    const pz = this.physics.pz;
    const idToIdx = this.physics._idToIdx;

    for (const [v, cell] of this.cells.entries()) {
      const idx = idToIdx[v];
      const x = idx >= 0 ? px[idx] : 0;
      const y = idx >= 0 ? py[idx] : 0.2;
      const z = idx >= 0 ? pz[idx] : 0;
      if (y > maxY) maxY = y;
      if (y < minY) minY = y;
      const r = Math.sqrt(x * x + z * z);
      if (r > maxR) maxR = r;

      energy += cell.energy;
      const cCount = cell._chemCount;
      const cAmts = cell._chemAmts;
      const cRefs = cell._chemRefs;
      const cIds = cell._chemIds;
      for (let i = 0; i < cCount; i++) {
        const regId = cIds[i];
        const amt = cAmts[i];
        const existing = speciesTotals.get(regId);
        if (existing) {
          existing.amount += amt;
        } else {
          const chem = cRefs[i];
          speciesTotals.set(regId, {
            id: chem.id,
            name: chem.name,
            formula: chem.formula,
            rgb: chem.optics.rgb,
            chromophore: chem.optics.chromophore,
            luminescence: chem.optics.luminescence,
            amount: amt,
          });
        }
      }
    }

    const n = Math.max(1, this.cells.size);

    const spectrum = [...speciesTotals.values()]
      .sort((a, b) => (b.amount * (0.25 + b.chromophore)) - (a.amount * (0.25 + a.chromophore)))
      .slice(0, 6)
      .map((item) => ({
        ...item,
        amount: Number((item.amount / n).toFixed(2)),
      }));

    const formLabel = `${this.hypergraph.faceCount} faces · ${(maxY - minY).toFixed(2)} high`;

    const summary = {
      id: this.id,
      name: this.name,
      age: this.age,
      generation: this.generation,
      cellCount: this.cells.size,
      faceCount: this.hypergraph.faceCount,
      energy: energy / n,
      expressionRatio: Number((this.expressedGenes.size / Math.max(1, this.genotype.genes.length)).toFixed(2)),
      seedCount: this.seeds.length,
      formLabel,
      span: {
        height: Number((maxY - minY).toFixed(2)),
        radius: Number(maxR.toFixed(2)),
        cascade: Number(Math.max(0, -minY).toFixed(2)),
      },
      fitness: { ...this.fitness },
      spectrum,
    };
    this._telemetryCacheKey = cacheKey;
    this._telemetryCache = summary;
    return summary;
  }

  toRenderBuffers(lerp = 1.0, {
    positions: targetPos = null,
    colors: targetCol = null,
    optical: targetOpt = null,
  } = {}) {
    // Linear blend, matching tissueMotion.growthEase (no per-step pulse).
    const t = clamp01(lerp);
    const invT = 1 - t;

    if (this.physics._syncedRevision !== this.hypergraph.topologyRevision) {
      this.physics.syncFromFlower(this.hypergraph, this.cells);
    }

    const phys = this.physics;
    const vCount = phys.count;
    if (this._vPosScratch.length < vCount * 3) {
      this._vPosScratch = new Float32Array(vCount * 3);
      this._vColScratch = new Float32Array(vCount * 3);
      this._vOptScratch = new Float32Array(vCount * 4);
    }
    const vPos = this._vPosScratch;
    const vCol = this._vColScratch;
    const vOpt = this._vOptScratch;
    const { px, py, pz, prevPx, prevPy, prevPz, faceIndices } = phys;
    const cellsByIdx = phys._cellsByIndex;
    const bloomAnchors = [];

    for (let i = 0; i < vCount; i++) {
      const cell = cellsByIdx[i] || this.cells.get(phys.indexToId[i]);
      const x = prevPx[i] * invT + px[i] * t;
      const y = prevPy[i] * invT + py[i] * t;
      const z = prevPz[i] * invT + pz[i] * t;
      const o = i * 3;
      const o4 = i * 4;
      vPos[o] = x;
      vPos[o + 1] = y;
      vPos[o + 2] = z;

      if (cell) {
        const app = cell.getAppearance();
        const lift = 1 + app.luminescence * 0.35;
        const r = Math.min(1, app.r * lift);
        const g = Math.min(1, app.g * lift);
        const b = Math.min(1, app.b * lift);
        vCol[o] = r;
        vCol[o + 1] = g;
        vCol[o + 2] = b;
        const gossamer = clamp01((1 - app.opacity) / 0.68);
        vOpt[o4] = app.glow;
        vOpt[o4 + 1] = app.roughness;
        vOpt[o4 + 2] = gossamer > 0 ? 1 + gossamer : app.translucency;
        vOpt[o4 + 3] = app.reflectivity;
        if (app.glow >= 0.30) {
          bloomAnchors.push({ index: i, x, y, z, r, g, b, glow: app.glow });
        }
      } else {
        vCol[o] = 0.52;
        vCol[o + 1] = 0.52;
        vCol[o + 2] = 0.52;
        vOpt[o4] = 0;
        vOpt[o4 + 1] = 0.58;
        vOpt[o4 + 2] = 0;
        vOpt[o4 + 3] = 0.12;
      }
    }

    if (bloomAnchors.length > 16) {
      bloomAnchors.sort((a, b) => b.glow - a.glow);
      bloomAnchors.length = 16;
    }

    const fCount = phys.faceCount;
    const cornerCount = fCount * 3;
    const expectedLen = cornerCount * 3;
    const expectedOptLen = cornerCount * 4;
    const positions = targetPos && targetPos.length >= expectedLen ? targetPos : new Float32Array(expectedLen);
    const colors = targetCol && targetCol.length >= expectedLen ? targetCol : new Float32Array(expectedLen);
    const optical = targetOpt && targetOpt.length >= expectedOptLen ? targetOpt : new Float32Array(expectedOptLen);

    for (let k = 0; k < cornerCount; k++) {
      const idx = faceIndices[k];
      const vBase = idx * 3;
      const vBase4 = idx * 4;
      const dst = k * 3;
      const dst4 = k * 4;
      positions[dst] = vPos[vBase];
      positions[dst + 1] = vPos[vBase + 1];
      positions[dst + 2] = vPos[vBase + 2];
      colors[dst] = vCol[vBase];
      colors[dst + 1] = vCol[vBase + 1];
      colors[dst + 2] = vCol[vBase + 2];
      optical[dst4] = vOpt[vBase4];
      optical[dst4 + 1] = vOpt[vBase4 + 1];
      optical[dst4 + 2] = vOpt[vBase4 + 2];
      optical[dst4 + 3] = vOpt[vBase4 + 3];
    }

    return {
      faceCount: fCount,
      positions,
      colors,
      optical,
      bloomAnchors,
    };
  }

  /**
   * Writes indexed WebGL buffers (3*V vertex positions + 3*V vertex colors + 4*V optical state + 3*F Uint16 face indices)
   * directly into overallocated BufferAttribute backing arrays without 6x corner duplication.
   */
  toIndexedRenderBuffers(lerp = 1.0, {
    positions: targetPos = null,
    colors: targetCol = null,
    optical: targetOpt = null,
    indices: targetIdx = null,
    skipPositions = false,
  } = {}) {
    const t = clamp01(lerp);
    const invT = 1 - t;

    if (this.physics._syncedRevision !== this.hypergraph.topologyRevision) {
      this.physics.syncFromFlower(this.hypergraph, this.cells);
    }

    const phys = this.physics;
    const vCount = phys.count;
    const fCount = phys.faceCount;
    const vFloats = vCount * 3;
    const vOptFloats = vCount * 4;
    const indexCount = fCount * 3;

    const positions = skipPositions
      ? targetPos
      : (targetPos && targetPos.length >= vFloats ? targetPos : new Float32Array(vFloats));
    const colors = targetCol && targetCol.length >= vFloats ? targetCol : new Float32Array(vFloats);
    const optical = targetOpt && targetOpt.length >= vOptFloats ? targetOpt : new Float32Array(vOptFloats);
    const { px, py, pz, prevPx, prevPy, prevPz, faceIndices } = phys;
    const cellsByIdx = phys._cellsByIndex;
    const bloomAnchors = [];

    for (let i = 0; i < vCount; i++) {
      const cell = cellsByIdx[i] || this.cells.get(phys.indexToId[i]);
      const o = i * 3;
      const o4 = i * 4;
      const x = prevPx[i] * invT + px[i] * t;
      const y = prevPy[i] * invT + py[i] * t;
      const z = prevPz[i] * invT + pz[i] * t;
      if (!skipPositions) {
        positions[o] = x;
        positions[o + 1] = y;
        positions[o + 2] = z;
      }

      if (cell) {
        const app = cell.getAppearance();
        const lift = 1 + app.luminescence * 0.35;
        const r = Math.min(1, app.r * lift);
        const g = Math.min(1, app.g * lift);
        const b = Math.min(1, app.b * lift);
        colors[o] = r;
        colors[o + 1] = g;
        colors[o + 2] = b;
        const gossamer = clamp01((1 - app.opacity) / 0.68);
        optical[o4] = app.glow;
        optical[o4 + 1] = app.roughness;
        optical[o4 + 2] = gossamer > 0 ? 1 + gossamer : app.translucency;
        optical[o4 + 3] = app.reflectivity;
        if (app.glow >= 0.30) {
          bloomAnchors.push({ index: i, x, y, z, r, g, b, glow: app.glow });
        }
      } else {
        colors[o] = 0.52;
        colors[o + 1] = 0.52;
        colors[o + 2] = 0.52;
        optical[o4] = 0;
        optical[o4 + 1] = 0.58;
        optical[o4 + 2] = 0;
        optical[o4 + 3] = 0.12;
      }
    }

    if (bloomAnchors.length > 16) {
      bloomAnchors.sort((a, b) => b.glow - a.glow);
      bloomAnchors.length = 16;
    }

    let indices;
    if (targetIdx && targetIdx.length >= indexCount) {
      targetIdx.set(faceIndices.subarray(0, indexCount), 0);
      indices = targetIdx;
    } else {
      indices = faceIndices.slice(0, indexCount);
    }

    return {
      vertexCount: vCount,
      faceCount: fCount,
      indexCount,
      positions,
      colors,
      optical,
      indices,
      bloomAnchors,
    };
  }

  toSnapshot({ includeCoordinates = true } = {}) {
    const bioRev = `${this.age}:${this.hypergraph.topologyRevision}:${this._stateMutationRev}`;
    if (includeCoordinates) {
      const fullKey = `${bioRev}:${this.physics._poseRevision}:${this.physics.sleeping ? 1 : 0}`;
      if (this._cachedSnapFull && this._cachedSnapFullKey === fullKey) {
        return this._cachedSnapFull;
      }
      const molecules = [];
      const indexByChemical = new Map();
      const indexMolecule = (chemical) => {
        let idx = indexByChemical.get(chemical);
        if (idx === undefined) {
          idx = molecules.length;
          indexByChemical.set(chemical, idx);
          molecules.push(chemical.serialize());
        }
        return idx;
      };
      const cells = [...this.cells.values()].map((c) => c.serialize(indexMolecule));
      const snap = {
        version: 'hg-specimen-1',
        id: this.id,
        name: this.name,
        age: this.age,
        generation: this.generation,
        parentIds: [...this.parentIds],
        genotypeHex: this.genotype.toHexString(),
        context: toCanonicalContextObject(this.context),
        molecules,
        hypergraph: this.hypergraph.serialize(),
        cells,
        expressedGenes: [...this.expressedGenes],
        fitness: { ...this.fitness },
        coordinates: this.physics.exportCoordinatesById(),
        pose: this.physics.exportLivePoseById(),
        settled: this.physics.sleeping ? true : undefined,
      };
      this._cachedSnapFullKey = fullKey;
      this._cachedSnapFull = snap;
      return snap;
    }

    if (this._cachedSnapCompact && this._cachedSnapCompactKey === bioRev) {
      return this._cachedSnapCompact;
    }
    const molecules = [];
    const indexByChemical = new Map();
    const indexMolecule = (chemical) => {
      let idx = indexByChemical.get(chemical);
      if (idx === undefined) {
        idx = molecules.length;
        indexByChemical.set(chemical, idx);
        molecules.push(chemical.serialize());
      }
      return idx;
    };
    const cells = [...this.cells.values()].map((c) => c.serialize(indexMolecule));
    const compactSnap = {
      version: 'hg-specimen-1',
      id: this.id,
      name: this.name,
      age: this.age,
      generation: this.generation,
      parentIds: [...this.parentIds],
      genotypeHex: this.genotype.toHexString(),
      context: toCanonicalContextObject(this.context),
      molecules,
      hypergraph: this.hypergraph.serialize(),
      cells,
      expressedGenes: [...this.expressedGenes],
      fitness: { ...this.fitness },
      coordinates: undefined,
      pose: undefined,
      settled: undefined,
    };
    this._cachedSnapCompactKey = bioRev;
    this._cachedSnapCompact = compactSnap;
    return compactSnap;
  }

  static fromSnapshot(snapshot, options = {}) {
    const flower = new Flower({
      id: snapshot?.id,
      name: snapshot?.name || '',
      genotype: Genotype.fromHexString(snapshot.genotypeHex),
      context: snapshot?.context,
      generation: Number(snapshot?.generation) || 0,
      parentIds: snapshot?.parentIds || [],
      ...options,
    });

    const targetAge = Number(snapshot?.age) || 0;
    if (snapshot?.coordinates) {
      flower.age = targetAge;
      if (snapshot?.hypergraph) {
        flower.hypergraph = Hypergraph.deserialize(snapshot.hypergraph);
      }
      const moleculeTable = Array.isArray(snapshot?.molecules)
        ? snapshot.molecules.map((m) => Chemical.deserialize(m))
        : null;
      if (Array.isArray(snapshot?.cells) && snapshot.cells.length > 0) {
        flower.cells.clear();
        for (const cData of snapshot.cells) {
          const cell = Cell.deserialize(cData, moleculeTable);
          flower.cells.set(cell.id, cell);
        }
      }
      if (Array.isArray(snapshot?.expressedGenes)) {
        flower.expressedGenes = new Set(snapshot.expressedGenes.map((n) => Number(n)));
      }
      flower.physics.importCoordinatesById(snapshot.coordinates);
      flower.physics.syncFromFlower(flower.hypergraph, flower.cells);
      // Resume the relaxed pose the player last saw (older saves lack it).
      if (snapshot.pose) flower.physics.restoreLivePose(snapshot.pose, snapshot.settled === true);
    } else if (targetAge > 0) {
      // Compact snapshot without coordinates: re-grow deterministically from
      // the seed tetrahedron with a bounded replay budget so startup stays fast.
      const replaySteps = Math.min(targetAge, 36);
      flower.grow(replaySteps, { physicsStepsPerGrow: 2 });
      flower.age = targetAge;
      flower.physics.step(4);
    } else {
      flower.age = 0;
      flower.physics.syncFromFlower(flower.hypergraph, flower.cells);
      flower.physics.step(8);
    }
    flower._stateMutationRev++;
    flower.evaluateFitness();
    return flower;
  }
}
