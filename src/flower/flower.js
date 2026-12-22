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
    this._energySnap = new Float32Array(0);
    this._energyDelta = new Float32Array(0);
    this._usedStamp = new Uint32Array(0);
    this._usedStampGen = 0;
    this._cellById = [];
    this._pipeLoad = new Float32Array(0);
    this._hopCounts = new Uint32Array(0);
    this._hopOffsets = new Uint32Array(0);
    this._hopOrder = new Uint32Array(0);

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
  } = {}) {
    const compiled = this.genotype.getCompiledContracts();
    this.exudateBuffer.clear();
    this.physics.snapshotPreviousPositions();

    for (let s = 0; s < steps; s++) {
      // Vertices present before this step's divisions keep their growth pose
      // anchored during the solve (see PhysicsXPBD.step anchorCount).
      let settledCount = this.physics.count;
      this.age++;
      this.expressedGenes.clear();
      this._refillBasin(terraceMoisture, s === 0 ? upstreamCascade : null);

      const hopArr = this.hypergraph.computeRootDistanceArray();
      const edgeTable = this.hypergraph.getUndirectedEdgeTable();
      const degrees = edgeTable.degrees;
      let maxHop = 1;

      // Compute current vertical height span for canopy light shading & index cells by ID
      const px = this.physics.px;
      const py = this.physics.py;
      const pz = this.physics.pz;
      const idToIdx = this.physics._idToIdx;
      const cellById = this._cellById;
      if (cellById.length <= this.hypergraph.maxVertexId + 1) {
        cellById.length = this.hypergraph.maxVertexId + 32;
      }
      let minY = 0;
      let maxY = this.physics.baseEdgeLength;
      for (const [v, cell] of this.cells.entries()) {
        cellById[v] = cell;
        const d = hopArr[v];
        if (d > maxHop) maxHop = d;
        const idx = idToIdx[v];
        const y = idx >= 0 ? py[idx] : 0.2;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const heightSpan = maxY - minY;
      const invRadialSpan = 1 / (this.physics.baseEdgeLength * 2.6);
      this._computeVascularPipeLoad(hopArr, maxHop, edgeTable, cellById);

      const rewriteRequests = [];

      // 1. Cellular uptake, sensing, GeneVM execution, and molecular reactions
      for (const [v, cell] of this.cells.entries()) {
        const hop = hopArr[v] > 0 ? hopArr[v] : 0;
        const apexSignal = maxHop > 0 ? hop / maxHop : 0;
        const idx = idToIdx[v];
        const x = idx >= 0 ? px[idx] : 0;
        const y = idx >= 0 ? py[idx] : 0.2;
        const z = idx >= 0 ? pz[idx] : 0;
        const canopyNorm = clamp01((y - minY) / heightSpan);
        const radialOut = clamp01(Math.sqrt(x * x + z * z) * invRadialSpan);

        // Canopy & outward leaves capture peak sunlight; inner shaded stems receive filtered light
        cell.lightExposure = clamp01(terraceLight * (0.34 + canopyNorm * 0.44 + radialOut * 0.28));

        // Root-proximal cells drink heavily from the stone basin; distal cells rely on vascular transport
        const rootProximity = 1 / (1 + hop * 0.65);
        cell.absorbFromReservoir(this.basinReservoir, 0.24 * rootProximity * terraceMoisture, compiled[cell.lastGeneIndex] ?? null);

        const degree = degrees[v];
        const state8 = cell.updateStateVector(apexSignal, degree);
        const intent = this.vm.execute(compiled, state8, cell.epigenetic, cell.age, this.generation, this._intentScratch, cell.ligands);

        for (let g = 0; g < (intent.activeGeneCount || 0); g++) {
          this.expressedGenes.add(this.vm._topIdx[g]);
        }

        cell.metabolize(intent, this.exudateBuffer, compiled[intent.primaryGene] ?? null);

        if (intent.rewriteFamily !== 'none' && intent.rewriteWeight > 0.18 && cell.canDivide(0.36)) {
          const apicalFactor = 0.18 + apexSignal ** 2 + Math.max(0, -cell.polarPump) * (1 - apexSignal) * 0.45;
          const priority = intent.rewriteWeight * apicalFactor
            * (0.55 + cell.state8[4] + cell.polarPump * 0.2);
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
          // Purely vertex-local apoptotic resorption of starved shaded cells
          rewriteRequests.push({
            vertexId: v,
            family: 'collapse',
            priority: 0.16 + intent.apoptosisDrive * 0.45,
            selectorBias: intent.cleavageAngle ?? 0.5,
            extrudeDrive: 0,
          });
        } else if (v > 0 && degree >= 5 && (intent.intercalateDrive || 0) > 0.44 && cell.energy >= 0.18 && ((this.age + v) & 3) === 0) {
          // Vertex-local T1 neighbor intercalation (convergent extension without division)
          rewriteRequests.push({
            vertexId: v,
            family: 'edge-flip',
            priority: 0.15 + intent.intercalateDrive * 0.22,
            selectorBias: intent.cleavageAngle ?? 0.5,
            extrudeDrive: 0,
          });
        }
      }

      // 2. Vascular chemical & energy transport across hypergraph edges
      this._transportAcrossTissue(hopArr, edgeTable);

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
            const extrude = res.family === 'petal-fan' ? 0.52 : (req.extrudeDrive || 0.42);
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

  // O(V + E) reverse-hop Pipe-Model vascular drainage: sums downstream cellular
  // transpiration/metabolic demand through lower-hop vascular conduits so trunks and
  // primary boughs naturally thicken into wood while terminal organs remain soft.
  _computeVascularPipeLoad(hopArr, maxHop, edgeTable, cellById) {
    const nCells = this.cells.size;
    if (nCells <= 16) {
      for (const cell of this.cells.values()) cell._pipeLoad = 0;
      return;
    }
    const maxId = this.hypergraph.maxVertexId + 2;
    if (this._pipeLoad.length < maxId) {
      this._pipeLoad = new Float32Array(Math.max(128, maxId * 2));
    }
    if (this._hopCounts.length <= maxHop + 2) {
      const hCap = Math.max(64, (maxHop + 4) * 2);
      this._hopCounts = new Uint32Array(hCap);
      this._hopOffsets = new Uint32Array(hCap);
    }
    if (this._hopOrder.length < nCells) {
      this._hopOrder = new Uint32Array(Math.max(128, nCells * 2));
    }
    const pipeLoad = this._pipeLoad;
    const hopCounts = this._hopCounts;
    const hopOffsets = this._hopOffsets;
    const hopOrder = this._hopOrder;
    hopCounts.fill(0, 0, maxHop + 2);

    for (const [v, cell] of this.cells.entries()) {
      const h = hopArr[v] > 0 ? hopArr[v] : 0;
      hopCounts[h]++;
      pipeLoad[v] = 0.16 + cell.energy * 0.34;
    }
    let sum = 0;
    for (let h = 0; h <= maxHop; h++) {
      hopOffsets[h] = sum;
      sum += hopCounts[h];
    }
    for (const v of this.cells.keys()) {
      const h = hopArr[v] > 0 ? hopArr[v] : 0;
      hopOrder[hopOffsets[h]++] = v;
    }

    const { adjOffsets, adjTargets } = edgeTable;
    for (let idx = sum - 1; idx >= 0; idx--) {
      const v = hopOrder[idx];
      const h = hopArr[v];
      if (!(h > 0)) continue;
      const start = adjOffsets[v];
      const end = adjOffsets[v + 1];
      let parentCount = 0;
      for (let m = start; m < end; m++) {
        const u = adjTargets[m];
        if (hopArr[u] === h - 1 && cellById[u]) parentCount++;
      }
      if (parentCount > 0) {
        const share = pipeLoad[v] / parentCount;
        for (let m = start; m < end; m++) {
          const u = adjTargets[m];
          if (hopArr[u] === h - 1 && cellById[u]) pipeLoad[u] += share;
        }
      }
    }
    for (const [v, cell] of this.cells.entries()) {
      cell._pipeLoad = pipeLoad[v];
    }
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

    let moved = 0;
    let sourceChanged = false;
    let hasDepleted = false;
    let sinkChanged = false;

    for (let i = 0; i < srcLen; i++) {
      const srcAmt = srcAmts[i];
      if (srcAmt <= 0.04) continue;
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
      if (delta <= 0.03) continue;
      const flux = delta * chem.traits.mobility;
      if (flux <= 0.025) continue;

      let accepted;
      if (sinkSlot >= 0) {
        accepted = Math.min(12 - sinkAmt, flux * 0.12);
        if (accepted > 0) {
          sinkAmts[sinkSlot] = sinkAmt + accepted;
          sinkChanged = true;
        }
      } else {
        accepted = sink.importChemical(chem, flux * 0.12);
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

  _transportAcrossTissue(hopArr, edgeTable = this.hypergraph.getUndirectedEdgeTable()) {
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
      const hopV = hopArr[v] > 0 ? hopArr[v] : 0;
      const hopNb = hopArr[nbId] > 0 ? hopArr[nbId] : 0;

      // Vascular energy equilibration (biased upward from root -> tips),
      // bounded by per-edge share so Jacobi accumulation strictly conserves energy in [0, 1].
      const upSign = hopNb > hopV ? 1 : hopNb < hopV ? -1 : 0;
      const pumpBias = (cell.polarPump + nb.polarPump) * 0.03 * upSign;
      const eV = eSnap[v];
      const eNb = eSnap[nbId];
      const degV = degrees[v] || 1;
      const degNb = degrees[nbId] || 1;
      const maxOut = Math.min(eV / degV, (1 - eNb) / degNb);
      const maxIn = Math.min(eNb / degNb, (1 - eV) / degV);
      const eFlux = Math.max(-maxIn, Math.min(maxOut, (eV - eNb) * 0.12 + pumpBias));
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

  // Top vertices bearing emergent surface-pool molecules, ranked by optical attraction.
  getPollenSites(maxSites = 6) {
    const sites = [];
    const hops = this.hypergraph.computeRootDistances();
    for (const [v, cell] of this.cells.entries()) {
      if (v === 0) continue;
      const amount = cell.surfacePollenAmount();
      if (amount <= 0.01) continue;
      const hop = hops.get(v) || 0;
      const attraction = cell.surfacePollenAttraction() * (1 + hop * 0.08);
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

  // Offer arbitrary chemicals (e.g. bee pollen load) through normal competitive uptake.
  // When debitEntries is true, subtracts the exact accepted amount from each input entry.
  offerChemicals(entries, { maxDose = 0.5, debitEntries = false } = {}) {
    if (!entries?.length) return 0;
    const dose = entries.map(({ chemical, amount }) => ({ chemical, amount: Math.min(amount, maxDose) }));
    const initialByEntry = dose.map((e) => e.amount);
    const initial = initialByEntry.reduce((s, a) => s + a, 0);
    if (initial <= 1e-4) return 0;
    const contracts = this.genotype.getCompiledContracts();
    const hops = this.hypergraph.computeRootDistanceArray();
    let maxHop = 1;
    for (const v of this.hypergraph.vertexSet) if (hops[v] > maxHop) maxHop = hops[v];
    const competitors = [...this.context.molecules, ...dose];
    for (const cell of this.cells.values()) {
      if (dose.every(e => e.amount <= 0.005)) break;
      const apical = (hops[cell.id] > 0 ? hops[cell.id] : 0) / maxHop;
      const access = 0.14 + apical * 0.22;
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

  tickIdlePhysics(dt = 1 / 60) {
    return this.physics.relax(dt);
  }

  // A finite dose of one spring species competes against the complete
  // mixture for binding. Only accepted material enters cell inventories.
  offerCompound(id) {
    const source = this.context.molecules.find(entry => entry.chemical.id === id);
    if (!source) return 0;
    const dose = { ...source };
    const contracts = this.genotype.getCompiledContracts();
    const hops = this.hypergraph.computeRootDistances();
    for (const cell of this.cells.values()) {
      if (dose.amount <= .01) break;
      const access = .24 / (1 + (hops.get(cell.id) || 0)*.65);
      cell.absorbFromReservoir([dose], access, contracts[cell.lastGeneIndex], this.context.molecules);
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

  toRenderBuffers(lerp = 1.0, { positions: targetPos = null, colors: targetCol = null } = {}) {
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
    }
    const vPos = this._vPosScratch;
    const vCol = this._vColScratch;
    const { px, py, pz, prevPx, prevPy, prevPz, faceIndices } = phys;
    const cellsByIdx = phys._cellsByIndex;
    const bloomAnchors = [];

    for (let i = 0; i < vCount; i++) {
      const cell = cellsByIdx[i] || this.cells.get(phys.indexToId[i]);
      const x = prevPx[i] * invT + px[i] * t;
      const y = prevPy[i] * invT + py[i] * t;
      const z = prevPz[i] * invT + pz[i] * t;
      const o = i * 3;
      vPos[o] = x;
      vPos[o + 1] = y;
      vPos[o + 2] = z;

      if (cell) {
        const app = cell.getAppearance();
        const lift = 1 + app.luminescence * 0.35;
        vCol[o] = Math.min(1, app.r * lift);
        vCol[o + 1] = Math.min(1, app.g * lift);
        vCol[o + 2] = Math.min(1, app.b * lift);
      } else {
        vCol[o] = 0.52;
        vCol[o + 1] = 0.52;
        vCol[o + 2] = 0.52;
      }
    }

    const fCount = phys.faceCount;
    const cornerCount = fCount * 3;
    const expectedLen = cornerCount * 3;
    const positions = targetPos && targetPos.length >= expectedLen ? targetPos : new Float32Array(expectedLen);
    const colors = targetCol && targetCol.length >= expectedLen ? targetCol : new Float32Array(expectedLen);

    for (let k = 0; k < cornerCount; k++) {
      const vBase = faceIndices[k] * 3;
      const dst = k * 3;
      positions[dst] = vPos[vBase];
      positions[dst + 1] = vPos[vBase + 1];
      positions[dst + 2] = vPos[vBase + 2];
      colors[dst] = vCol[vBase];
      colors[dst + 1] = vCol[vBase + 1];
      colors[dst + 2] = vCol[vBase + 2];
    }

    return {
      faceCount: fCount,
      positions,
      colors,
      bloomAnchors,
    };
  }

  /**
   * Writes indexed WebGL buffers (3*V vertex positions + 3*V vertex colors + 3*F Uint16 face indices)
   * directly into overallocated BufferAttribute backing arrays without 6x corner duplication.
   */
  toIndexedRenderBuffers(lerp = 1.0, {
    positions: targetPos = null,
    colors: targetCol = null,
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
    const indexCount = fCount * 3;

    const positions = skipPositions
      ? targetPos
      : (targetPos && targetPos.length >= vFloats ? targetPos : new Float32Array(vFloats));
    const colors = targetCol && targetCol.length >= vFloats ? targetCol : new Float32Array(vFloats);
    const { px, py, pz, prevPx, prevPy, prevPz, faceIndices } = phys;
    const cellsByIdx = phys._cellsByIndex;
    const bloomAnchors = [];

    for (let i = 0; i < vCount; i++) {
      const cell = cellsByIdx[i] || this.cells.get(phys.indexToId[i]);
      const o = i * 3;
      if (!skipPositions) {
        positions[o] = prevPx[i] * invT + px[i] * t;
        positions[o + 1] = prevPy[i] * invT + py[i] * t;
        positions[o + 2] = prevPz[i] * invT + pz[i] * t;
      }

      if (cell) {
        const app = cell.getAppearance();
        const lift = 1 + app.luminescence * 0.35;
        colors[o] = Math.min(1, app.r * lift);
        colors[o + 1] = Math.min(1, app.g * lift);
        colors[o + 2] = Math.min(1, app.b * lift);
      } else {
        colors[o] = 0.52;
        colors[o + 1] = 0.52;
        colors[o + 2] = 0.52;
      }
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
