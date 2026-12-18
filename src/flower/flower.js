import { config } from '../config.js';
import { Cell } from './cell.js';
import { normalizeContext, serializeCanonicalContext } from './contextChemistry.js';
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
    this.physics = new PhysicsXPBD({ ledgeRadius });
    this.vm = new GeneVM();
    this._intentScratch = createEmptyIntent();

    this.cells = new Map();
    this.basinReservoir = new Map();
    this.exudateBuffer = new Map(); // Leached secondary metabolites flowing downstream!
    this.expressedGenes = new Set();
    this.seeds = [];
    this.lastGrowAt = 0;

    this.fitness = {
      solarCapture: 0.65,
      hydraulicBalance: 0.75,
      structuralIntegrity: 0.85,
      reproductiveBloom: 0.0,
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
        moisture: 0.8,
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
      this.age++;
      this.expressedGenes.clear();
      this._refillBasin(terraceMoisture, s === 0 ? upstreamCascade : null);

      const rootDistances = this.hypergraph.computeRootDistances();
      let maxHop = 1;
      for (const d of rootDistances.values()) {
        if (d > maxHop) maxHop = d;
      }

      // Compute current vertical height span for canopy light shading
      let minY = 0;
      let maxY = this.physics.baseEdgeLength;
      for (const v of this.hypergraph.vertexSet) {
        const pos = this.physics.getVertexPosition(v);
        if (pos.y < minY) minY = pos.y;
        if (pos.y > maxY) maxY = pos.y;
      }
      const heightSpan = maxY - minY;

      const rewriteRequests = [];

      // 1. Cellular uptake, sensing, GeneVM execution, and molecular reactions
      for (const [v, cell] of this.cells.entries()) {
        const hop = rootDistances.get(v) || 0;
        const apexSignal = maxHop > 0 ? hop / maxHop : 0;
        const pos = this.physics.getVertexPosition(v);
        const canopyNorm = clamp01((pos.y - minY) / heightSpan);
        const radialOut = clamp01(Math.hypot(pos.x, pos.z) / (this.physics.baseEdgeLength * 2.6));

        // Canopy & outward leaves capture peak sunlight; inner shaded stems receive filtered light
        cell.lightExposure = clamp01(terraceLight * (0.34 + canopyNorm * 0.44 + radialOut * 0.28));

        // Root-proximal cells drink heavily from the stone basin; distal cells rely on vascular transport
        const rootProximity = 1 / (1 + hop * 0.65);
        cell.absorbFromReservoir(this.basinReservoir, 0.24 * rootProximity * terraceMoisture, compiled[cell.lastGeneIndex] ?? null);

        const degree = this.hypergraph.degree(v);
        const state8 = cell.updateStateVector(apexSignal, degree);
        const intent = this.vm.execute(compiled, state8, cell.epigenetic, cell.age, this.generation, this._intentScratch, cell.ligands);

        if (intent.primaryGene >= 0) this.expressedGenes.add(intent.primaryGene);
        if (intent.secondaryGene >= 0) this.expressedGenes.add(intent.secondaryGene);

        cell.metabolize(intent, this.exudateBuffer);

        if (intent.rewriteFamily !== 'none' && intent.rewriteWeight > 0.18 && cell.canDivide(0.36)) {
          const priority = intent.rewriteWeight * (0.18 + apexSignal ** 2)
            * (0.55 + cell.state8[4] + cell.polarPump * 0.2);
          if (priority > 0.14) {
            rewriteRequests.push({
              vertexId: v,
              family: intent.rewriteFamily,
              priority,
              selectorBias: clamp01(cell.epigenetic[1] * 0.5 + 0.5),
            });
          }
        }
      }

      // 2. Vascular chemical & hydraulic transport across hypergraph edges
      this._transportAcrossTissue(rootDistances);

      // 3. Apply top meristematic closed-manifold hypergraph rewrites
      if (rewriteRequests.length > 0 && this.hypergraph.vertexCount < this.hypergraph.maxVertices) {
        // Compare peers at the same tick boundary. Earlier cells must not
        // compete with neighbors that have yet to absorb or metabolize.
        for (const request of rewriteRequests) {
          const energy = this.cells.get(request.vertexId).energy;
          let stronger = 0;
          for (const id of this.hypergraph.getNeighbors(request.vertexId)) {
            if (this.cells.get(id).energy > energy + 0.04) stronger++;
          }
          request.priority /= 1 + stronger * 0.65;
        }
        rewriteRequests.sort((a, b) => b.priority - a.priority);
        const usedNeighborhood = new Set();
        let appliedCount = 0;

        for (const req of rewriteRequests) {
          if (req.priority <= 0.14 || appliedCount >= maxRewritesPerTick) break;
          if (this.hypergraph.vertexCount >= this.hypergraph.maxVertices) break;
          if (usedNeighborhood.has(req.vertexId)) continue;

          const parentCell = this.cells.get(req.vertexId);
          if (!parentCell || !parentCell.canDivide(0.36)) continue;

          // A contiguous patch can divide together only when all three cells
          // can pay. Otherwise the initiating cell performs its own local edit.
          const patch = req.family === 'tip-extrude' && this.hypergraph.extendPatch(req.vertexId, id => {
            const cell = this.cells.get(id);
            if (usedNeighborhood.has(id) || !cell.canDivide(0.36)) return -Infinity;
            return (rootDistances.get(id) || 0) + cell.energy + cell.state8[4] + cell.polarPump;
          });
          const res = patch || this.hypergraph.applyRewrite(req.vertexId, req.family, req.selectorBias);
          if (!res.applied) continue;

          appliedCount++;
          usedNeighborhood.add(req.vertexId);
          for (const nb of this.hypergraph.getNeighbors(req.vertexId)) {
            usedNeighborhood.add(nb);
          }

          if (patch) for (const id of patch.sources) usedNeighborhood.add(id);
          for (let k = 0; k < res.newVertices.length; k++) {
            const newId = res.newVertices[k];
            const source = patch ? this.cells.get(patch.sources[k]) : parentCell;
            const daughter = source.spawnDaughter(newId, patch ? 1 : res.newVertices.length - k, Boolean(patch) || k === 0);
            this.cells.set(newId, daughter);
            if (patch) {
              this.physics.seedPatchVertex(newId, patch.sources, k, source.morphogenesis);
              continue;
            }
            const anchor = res.anchorTriangles?.[k]
              || res.anchorEdges?.[0]?.slice(0, 2)
              || this.hypergraph.getNeighbors(newId);
            const extrude = res.family === 'petal-fan' ? 0.52 : res.family === 'tip-extrude' ? 0.48 : 0.32;
            this.physics.seedNewVertex(newId, anchor, extrude, daughter.morphogenesis.tropism);
          }
        }
      }

      // 4. Relax 3D manifold coordinates with SoA XPBD
      this.physics.syncFromFlower(this.hypergraph, this.cells);
      this.physics.step(physicsStepsPerGrow, { lightDirectionY: terraceLight });

      // 5. Evaluate natural ecological fitness & seed condensation
      this.evaluateFitness(terraceLight, terraceMoisture);
      this._tryCondenseSeed();
    }

    this.lastGrowAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return this;
  }

  _transportAcrossTissue(rootDistances) {
    // Deterministic acropetal water/nutrient transport + down-gradient metabolite sharing
    for (const [v, cell] of this.cells.entries()) {
      const hopV = rootDistances.get(v) || 0;
      const nbrs = this.hypergraph.getNeighbors(v);
      if (!nbrs.length) continue;

      for (const nbId of nbrs) {
        if (nbId <= v) continue; // Process each undirected edge once
        const nb = this.cells.get(nbId);
        if (!nb) continue;
        const hopNb = rootDistances.get(nbId) || 0;

        // Hydraulic moisture & energy vascular equilibration (biased upward from root -> tips)
        const upSign = hopNb > hopV ? 1 : hopNb < hopV ? -1 : 0;
        const pumpBias = (cell.polarPump + nb.polarPump) * 0.03 * upSign;
        const mFlux = Math.max(-nb.moisture, cell.moisture-1,
          Math.min(cell.moisture, 1-nb.moisture, (cell.moisture - nb.moisture) * 0.16 + upSign * 0.025));
        cell.moisture = clamp01(cell.moisture - mFlux);
        nb.moisture = clamp01(nb.moisture + mFlux);

        const eFlux = Math.max(-nb.energy, cell.energy-1,
          Math.min(cell.energy, 1-nb.energy, (cell.energy - nb.energy) * 0.12 + pumpBias));
        cell.energy = clamp01(cell.energy - eFlux);
        nb.energy = clamp01(nb.energy + eFlux);

        // Transport follows the chemical gradient in either direction. A cell
        // number only determines which end visits an edge first.
        for (const [source, sink] of [[cell, nb], [nb, cell]]) {
          let mobile;
          let flux = 0;
          for (const [key, entry] of source.chemicals) {
            const delta = entry.amount - (sink.chemicals.get(key)?.amount || 0);
            const rate = delta * entry.chemical.traits.mobility;
            if (rate > flux) { mobile = entry; flux = rate; }
          }
          if (flux > 0.05) {
            const transfer = flux * 0.12;
            mobile.amount -= sink.importChemical(mobile.chemical, transfer);
            source._chemRevision++;
          }
        }
      }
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
    let sumMoisture = 0;
    let sumBloom = 0;
    let sumStiff = 0;
    let sumPhoto = 0;
    let bloomCells = 0;

    let maxR = 0.1;
    let maxY = 0.1;
    let minY = 0;

    for (const [v, cell] of this.cells.entries()) {
      sumEnergy += cell.energy;
      sumMoisture += cell.moisture;
      sumBloom += cell.bloom;
      sumStiff += cell.structuralMass;
      sumPhoto += cell.state8[4] * cell.lightExposure;
      if (cell.bloom > 0.3) bloomCells++;

      const pos = this.physics.getVertexPosition(v);
      const r = Math.hypot(pos.x, pos.z);
      if (r > maxR) maxR = r;
      if (pos.y > maxY) maxY = pos.y;
      if (pos.y < minY) minY = pos.y;
    }

    const avgEnergy = sumEnergy / n;
    const avgMoisture = sumMoisture / n;
    const avgStiff = sumStiff / n;
    const solarCapture = clamp01((sumPhoto / n) * 1.45 + (maxR * 0.22) * terraceLight);
    const hydraulicBalance = clamp01(avgMoisture * 0.75 + terraceMoisture * 0.25);

    // Over-extended reach without commensurate structural stiffness lowers mechanical integrity
    const span = (maxY - minY) + maxR;
    const requiredStiff = clamp01(span * 0.18);
    const structuralIntegrity = clamp01(1 - Math.max(0, requiredStiff - avgStiff) * 1.3);

    const maturity = clamp01(n / 28);
    const reproductiveBloom = clamp01((sumBloom / n) * 2.2 + (bloomCells / Math.max(4, n)) * 0.85);
    const vitality = clamp01(avgEnergy * 0.48 + hydraulicBalance * 0.32 + structuralIntegrity * 0.20);

    const score = clamp01(
      vitality * 0.32
      + solarCapture * 0.24
      + structuralIntegrity * 0.16
      + reproductiveBloom * 0.18
      + maturity * 0.10,
    );

    this.fitness = {
      solarCapture: Number(solarCapture.toFixed(3)),
      hydraulicBalance: Number(hydraulicBalance.toFixed(3)),
      structuralIntegrity: Number(structuralIntegrity.toFixed(3)),
      reproductiveBloom: Number(reproductiveBloom.toFixed(3)),
      vitality: Number(vitality.toFixed(3)),
      score: Number(score.toFixed(3)),
    };
    return this.fitness;
  }

  _tryCondenseSeed() {
    if (this.age < config.selection.matureAge) return;
    if (this.seeds.length >= 6) return;
    if (this.fitness.reproductiveBloom < 0.24 || this.fitness.vitality < 0.35) return;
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
    if (accepted > 0) this.physics.syncFromFlower(this.hypergraph, this.cells);
    return accepted;
  }

  getTelemetrySummary() {
    const speciesTotals = new Map();
    let energy = 0;
    let maxY = 0.2;
    let minY = 0;
    let maxR = 0.2;


    for (const [v, cell] of this.cells.entries()) {
      const pos = this.physics.getVertexPosition(v);
      if (pos.y > maxY) maxY = pos.y;
      if (pos.y < minY) minY = pos.y;
      const r = Math.hypot(pos.x, pos.z);
      if (r > maxR) maxR = r;


      energy += cell.energy;
      for (const [sk, entry] of cell.chemicals.entries()) {
        const existing = speciesTotals.get(sk);
        if (existing) {
          existing.amount += entry.amount;
        } else {
          speciesTotals.set(sk, {
            id: entry.chemical.id,
            name: entry.chemical.name,
            formula: entry.chemical.formula,
            rgb: entry.chemical.optics.rgb,
            chromophore: entry.chemical.optics.chromophore,
            luminescence: entry.chemical.optics.luminescence,
            amount: entry.amount,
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

    return {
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
  }

  toRenderBuffers(lerp = 1.0) {
    const tRaw = clamp01(lerp);
    // Smoothstep easing for graceful unfolding of new leaves, stems, and petals
    const t = tRaw * tRaw * (3 - 2 * tRaw);
    const invT = 1 - t;

    const faces = this.hypergraph.faces;
    const fCount = faces.length;
    const positions = new Float32Array(fCount * 9);
    const colors = new Float32Array(fCount * 9);
    const bloomAnchors = [];

    for (let f = 0; f < fCount; f++) {
      const [a, b, c] = faces[f];
      const base = f * 9;
      const verts = [a, b, c];

      for (let k = 0; k < 3; k++) {
        const vid = verts[k];
        const idx = this.physics.idToIndex.get(vid) ?? 0;
        const cell = this.cells.get(vid);
        const app = cell.getAppearance();

        const o = base + k * 3;
        positions[o] = this.physics.prevPx[idx] * invT + this.physics.px[idx] * t;
        positions[o + 1] = this.physics.prevPy[idx] * invT + this.physics.py[idx] * t;
        positions[o + 2] = this.physics.prevPz[idx] * invT + this.physics.pz[idx] * t;

        const lift = 1 + app.luminescence * 0.35;
        colors[o] = Math.min(1, app.r * lift);
        colors[o + 1] = Math.min(1, app.g * lift);
        colors[o + 2] = Math.min(1, app.b * lift);
      }
    }

    for (const [vid, cell] of this.cells.entries()) {
      if (vid === 0) continue;
      if (cell.bloom > 0.34) {
        const idx = this.physics.idToIndex.get(vid) ?? 0;
        const app = cell.getAppearance();
        bloomAnchors.push({
          index: idx,
          x: this.physics.prevPx[idx] * invT + this.physics.px[idx] * t,
          y: this.physics.prevPy[idx] * invT + this.physics.py[idx] * t,
          z: this.physics.prevPz[idx] * invT + this.physics.pz[idx] * t,
          r: app.r,
          g: app.g,
          b: app.b,
          strength: cell.bloom,
        });
      }
    }

    return {
      faceCount: fCount,
      positions,
      colors,
      bloomAnchors,
    };
  }

  toSnapshot({ includeCoordinates = true } = {}) {
    return {
      version: 'hg-specimen-1',
      id: this.id,
      name: this.name,
      age: this.age,
      generation: this.generation,
      parentIds: [...this.parentIds],
      genotypeHex: this.genotype.toHexString(),
      context: JSON.parse(serializeCanonicalContext(this.context)),
      hypergraph: this.hypergraph.serialize(),
      cells: [...this.cells.values()].map((c) => c.serialize()),
      expressedGenes: [...this.expressedGenes],
      fitness: { ...this.fitness },
      coordinates: includeCoordinates ? this.physics.exportCoordinatesById() : undefined,
    };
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

    flower.age = Number(snapshot?.age) || 0;
    if (snapshot?.hypergraph) {
      flower.hypergraph = Hypergraph.deserialize(snapshot.hypergraph);
    }
    if (Array.isArray(snapshot?.cells) && snapshot.cells.length > 0) {
      flower.cells.clear();
      for (const cData of snapshot.cells) {
        const cell = Cell.deserialize(cData);
        flower.cells.set(cell.id, cell);
      }
    }
    if (Array.isArray(snapshot?.expressedGenes)) {
      flower.expressedGenes = new Set(snapshot.expressedGenes.map((n) => Number(n)));
    }
    if (snapshot?.coordinates) {
      flower.physics.importCoordinatesById(snapshot.coordinates);
      flower.physics.syncFromFlower(flower.hypergraph, flower.cells);
    } else {
      flower.physics.syncFromFlower(flower.hypergraph, flower.cells);
      flower.physics.step(8);
    }
    flower.evaluateFitness();
    return flower;
  }
}
