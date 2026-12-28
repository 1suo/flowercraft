import { buildFounderLineages, forageWildGenotype } from '../../src/data/babylonSeeds.js';
import { describe, expect, it, vi } from 'vitest';
import { BABYLON_AQUEDUCT_PRESETS } from '../../src/flower/contextChemistry.js';
import { Flower } from '../../src/flower/flower.js';
import { Genotype } from '../../src/flower/genotype.js';
import { Hypergraph } from '../../src/flower/hypergraph.js';
import { PhysicsXPBD } from '../../src/flower/physicsXPBD.js';

describe('Closed 2-Manifold Mesh Hypergraph & Continuous XPBD Physics', () => {
  it('preserves spherical Euler characteristic (V - E + F = 2) and closed half-edges across all rewrite families', () => {
    const hg = new Hypergraph({ maxVertices: 80 });
    expect(hg.validateManifold()).toEqual({ valid: true, V: 4, E: 6, F: 4, euler: 2 });

    const families = ['tip-extrude', 'ridge-split', 'vertex-split', 'edge-flip'] as const;
    for (let step = 0; step < 30; step++) {
      const vertices = [...hg.vertexSet].filter((v) => v !== 0);
      const target = vertices[step % vertices.length];
      hg.applyRewrite(target, families[step % families.length], (step % 7) / 7);
      const check = hg.validateManifold();
      expect(check.valid).toBe(true);
      expect(check.euler).toBe(2);
    }
    expect(hg.vertexCount).toBeGreaterThan(20);

    // Link-safe apoptotic edge collapse (ΔV = -1) preserves closed genus-0 manifold & XPBD sync
    const beforeV = hg.vertexCount;
    let collapsed = 0;
    for (const v of [...hg.vertexSet]) {
      if (v <= 3 || collapsed >= 3) continue;
      const res = hg.applyEdgeCollapse(v, 0.5);
      if (res.applied) {
        collapsed++;
        const check = hg.validateManifold();
        expect(check.valid).toBe(true);
        expect(check.euler).toBe(2);
      }
    }
    expect(collapsed).toBeGreaterThan(0);
    expect(hg.vertexCount).toBe(beforeV - collapsed);
  });

  it('keeps relaxing live vertices between growth steps without changing saved coordinates', () => {
    const vine = new Flower({
      genotype: forageWildGenotype(3317),
      context: BABYLON_AQUEDUCT_PRESETS[0],
      ledgeRadius: 0.42,
    });
    vine.grow(20, { terraceLight: 0.76, terraceMoisture: 0.95, physicsStepsPerGrow: 8 });

    const manifold = vine.hypergraph.validateManifold();
    expect(manifold.valid).toBe(true);
    expect(manifold.euler).toBe(2);

    const saved = vine.toSnapshot();
    const root = vine.physics.getVertexPosition(0);
    const frameA = vine.toRenderBuffers().positions;
    for (let i = 0; i < 60; i++) vine.tickIdlePhysics();
    const firstSecond = vine.toRenderBuffers().positions;
    for (let i = 0; i < 540; i++) vine.tickIdlePhysics();
    const frameB = vine.toRenderBuffers().positions;
    for (let i = 0; i < 60; i++) vine.tickIdlePhysics();
    const frameC = vine.toRenderBuffers().positions;
    expect(frameC.every(Number.isFinite)).toBe(true);
    expect(frameB.some((x,i) => Math.abs(x-frameA[i]) > .001)).toBe(true);
    const displacement = (a: Float32Array, b: Float32Array) => Math.max(...a.map((x,i) => Math.abs(x-b[i])));
    const lateMotion = displacement(frameB,frameC);
    // Distinguish sustained deformation from tiny floating-point drift or jitter.
    expect(lateMotion).toBeGreaterThan(vine.physics.baseEdgeLength * .009);
    expect(lateMotion).toBeLessThan(displacement(frameA,firstSecond));
    let peakStep = 0;
    for (let i = 0; i < 1140; i++) {
      const previous = vine.physics.py.slice();
      vine.tickIdlePhysics();
      peakStep = Math.max(peakStep, displacement(previous, vine.physics.py));
    }
    const afterThirtySeconds = vine.toRenderBuffers().positions;
    expect(peakStep).toBeLessThan(.001);
    expect(displacement(frameC,afterThirtySeconds)).toBeGreaterThan(vine.physics.baseEdgeLength * .06);
    for (let i = 0; i < 60; i++) vine.tickIdlePhysics();
    const finalMotion = displacement(afterThirtySeconds,vine.toRenderBuffers().positions);
    expect(finalMotion).toBeGreaterThan(vine.physics.baseEdgeLength * .0015);
    expect(finalMotion).toBeLessThan(lateMotion);
    expect(vine.physics.getVertexPosition(0)).toEqual(root);
    // Relaxation only changes the saved live pose, never the growth reference or biology.
    const withoutPose = ({ pose, settled, ...rest }: any) => rest;
    expect(withoutPose(vine.toSnapshot())).toEqual(withoutPose(saved));
    expect(vine.toSnapshot().pose).not.toEqual(saved.pose);

    // Next growth step must interpolate smoothly from previous settled state -> new settled state
    vine.grow(1, { terraceLight: 0.76, terraceMoisture: 0.95, physicsStepsPerGrow: 8 });
    const startInterp = vine.toRenderBuffers(0.0).positions;
    const midInterp = vine.toRenderBuffers(0.5).positions;
    const endInterp = vine.toRenderBuffers(1.0).positions;
    expect(startInterp.length).toBe(endInterp.length);

    // Midpoint interpolation lies strictly between start and end coordinates
    for (let i = 0; i < midInterp.length; i++) {
      const lo = Math.min(startInterp[i], endInterp[i]) - 1e-5;
      const hi = Math.max(startInterp[i], endInterp[i]) + 1e-5;
      expect(midInterp[i]).toBeGreaterThanOrEqual(lo);
      expect(midInterp[i]).toBeLessThanOrEqual(hi);
    }

    const snapshot = vine.toSnapshot({ includeCoordinates: true });
    const restored = Flower.fromSnapshot(snapshot, { ledgeRadius: 0.42 });
    expect(restored.cells.size).toBe(vine.cells.size);
    expect(restored.age).toBe(vine.age);
    expect(restored.hypergraph.validateManifold().valid).toBe(true);
  });
});

it('renders exactly the oriented tissue faces with settled cell coordinates and pigments', () => {
  const flower = new Flower({ genotype: forageWildGenotype(97) });
  flower.grow(20);
  const { positions, colors, faceCount } = flower.toRenderBuffers(1);
  expect(faceCount).toBe(flower.hypergraph.faces.length);
  expect(positions.length).toBe(faceCount * 9);
  expect(colors.length).toBe(positions.length);
  flower.hypergraph.faces.flat().forEach((id, i) => {
    const { x, y, z } = flower.physics.getVertexPosition(id);
    expect(Array.from(positions.slice(i * 3, i * 3 + 3))).toEqual([x, y, z]);
    const cell = flower.cells.get(id)!;
    const { r, g, b, luminescence } = cell.getAppearance();
    [r,g,b].forEach((value,k) => expect(colors[i*3+k]).toBeCloseTo(Math.min(1,value*(1+0.35*luminescence)),5));
  });
});

it('extends a local patch without opening the surface or exceeding the vertex budget', () => {
  const hg = new Hypergraph({ maxVertices: 7 });
  const result = hg.extendPatch(1, v => v === 0 ? -Infinity : 1);
  expect(result?.newVertices.length).toBe(3);
  expect(hg.validateManifold()).toEqual({ valid: true, V: 7, E: 15, F: 10, euler: 2 });
  expect(hg.extendPatch(4, () => 1)).toBeNull();
});

it('changes tissue growth when only the spring varies and replays the same input', () => {
  const genotype = buildFounderLineages()[0].genotypeHex;
  const grow = (context: typeof BABYLON_AQUEDUCT_PRESETS[number]) => {
    const plant = new Flower({ genotype, context });
    plant.grow(16);
    expect(plant.hypergraph.validateManifold().valid).toBe(true);
    return {
      faces: plant.hypergraph.faces,
      pigment: plant.getTelemetrySummary().spectrum[0].id,
      span: plant.getTelemetrySummary().span,
    };
  };
  const outcomes = BABYLON_AQUEDUCT_PRESETS.map(grow);
  expect(grow(BABYLON_AQUEDUCT_PRESETS[0])).toEqual(outcomes[0]);
  expect(new Set(outcomes.map(o => o.faces.length)).size).toBeGreaterThan(1);
  expect(new Set(outcomes.map(o => o.pigment)).size).toBeGreaterThan(1);
});

it('streams relaxed tissue and bloom positions after unfolding, then grows reproducibly', async () => {
  const { BufferGeometry, BufferAttribute, Mesh, Points } = await import('three');
  const { growthProgress, updateTissuePositions } = await import('../../src/components/diorama/tissueMotion.js');
  const create = () => new Flower({genotype: new Genotype(null, {seed: 101}), context: BABYLON_AQUEDUCT_PRESETS[0]});
  const flower = create(), control = create();
  for (const f of [flower, control]) f.grow(18);
  const mesh = new Mesh(new BufferGeometry());
  const points = new Points(new BufferGeometry());
  const position = new BufferAttribute(flower.toRenderBuffers().positions, 3);
  mesh.geometry.setAttribute('position', position);
  points.geometry.setAttribute('position', new BufferAttribute(new Float32Array(3), 3));
  points.userData.indices = [1];
  expect(growthProgress(flower, flower.lastGrowAt + 1100)).toBeCloseTo(.5);
  expect(growthProgress(flower, flower.lastGrowAt + 900, true)).toBeCloseTo(1);
  for (let frame=0; frame<300; frame++) {
    flower.tickIdlePhysics(1/30);
    const t = growthProgress(flower, flower.lastGrowAt + frame*1000/30);
    updateTissuePositions(flower.physics, mesh, points, .04, t);
    if (frame === 33) expect(position.array).toEqual(flower.toRenderBuffers(t).positions);
  }
  expect(position.version).toBe(300);
  expect(position.array).toEqual(flower.toRenderBuffers().positions);
  expect(points.geometry.attributes.position.getY(0)).toBeCloseTo(flower.physics.py[1]+.04);
  for (const f of [flower, control]) f.grow(2);
  expect(flower.toRenderBuffers().positions).toEqual(control.toRenderBuffers().positions);
  mesh.geometry.dispose();
  points.geometry.dispose();
});

it('grows beyond the old cap and separates overlapping non-neighbors above 200 vertices', () => {
  const flower = new Flower({
    genotype: forageWildGenotype(3317),
    context: BABYLON_AQUEDUCT_PRESETS[0],
  });
  flower.grow(80,{terraceLight:.9,terraceMoisture:.95,physicsStepsPerGrow:2});
  const p = flower.physics;
  expect(p.count).toBeGreaterThan(40);
  expect(flower.hypergraph.validateManifold().valid).toBe(true);
  expect(p.adjacent.size).toBe(3*p.count-6);
  const a=1, b=p.count-1;
  if (!p.adjacent.has(a*p.count+b)) {
    p.px[a]=p.px[b]=20;
    p.py[a]=p.py[b]=1;
    p.pz[a]=p.pz[b]=0;
    p.edgeCount=p.hingeCount=0;
    p.projectConstraints(1,true,1);
    expect(Math.abs(p.px[a]-p.px[b])).toBeGreaterThan(.01);
  }
});

it('discards late GPU poses after growth and continues on CPU after device loss', async () => {
  const {createIdleCompute} = await import('../../src/flower/idleCompute.js');
  const compute = createIdleCompute();
  const worker = {postMessage: vi.fn(), terminate: vi.fn(), onmessage: vi.fn()};
  vi.stubGlobal('navigator',{gpu:{}});
  vi.stubGlobal('Worker',class { constructor(){return worker;} });
  try {
    const flower = new Flower({
      genotype: forageWildGenotype(3317),
      context: BABYLON_AQUEDUCT_PRESETS[0],
    });
    const p = flower.physics;
    // Isolate scheduling from growth cost with a full-size flat vertex buffer.
    p._ensureCapacity(512);
    p.count=512;
    p.next=new Int32Array(512);
    for(let i=4;i<512;i++) p.px[i]=i;
    p.relax(1/60,compute);
    worker.onmessage({data:{ready:true}});
    p.relax(1/60,compute);
    const state=worker.postMessage.mock.calls[1][0].init.state;
    const before=p.px[1];
    state[8]=42;
    p.solveVersion++;
    worker.onmessage({data:state});
    expect(p.px[1]).toBe(before);
    p.relax(1/60,compute);
    expect(worker.postMessage.mock.calls[2][0].init).toBeTruthy();
    worker.onmessage({data:{error:'device lost'}});
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(p.relax(1/60,compute)).toBe(true);
    expect(p.px[1]).not.toBe(before);
  } finally {
    compute.dispose();
    vi.unstubAllGlobals();
  }
});

it('uses the smaller 0.08 reference edge length and deduplicates specimen snapshot molecules while accepting legacy cell records', () => {
  const genotype = forageWildGenotype(515);
  const compact = new Flower({ genotype, context: BABYLON_AQUEDUCT_PRESETS[0] });
  const larger = new Flower({ genotype, context: BABYLON_AQUEDUCT_PRESETS[0] });
  larger.physics.baseEdgeLength = 0.24;
  larger.physics._seedBootstrapPositions();
  larger.physics.syncFromFlower(larger.hypergraph, larger.cells);

  expect(compact.physics.baseEdgeLength).toBe(0.08);
  compact.grow(18);
  larger.grow(18);
  const compactSpan = compact.getTelemetrySummary().span;
  const largerSpan = larger.getTelemetrySummary().span;
  expect(compactSpan.height + compactSpan.radius).toBeLessThan(largerSpan.height + largerSpan.radius);

  const snap = compact.toSnapshot({ includeCoordinates: true });
  expect(Array.isArray(snap.molecules)).toBe(true);
  expect(snap.molecules.length).toBeGreaterThan(0);
  expect(Array.isArray(snap.cells[0].chemicals[0])).toBe(true);

  const legacySnap = {
    ...snap,
    molecules: undefined,
    cells: [...compact.cells.values()].map((c) => c.serialize()),
  };
  expect(Flower.fromSnapshot(legacySnap).toSnapshot()).toEqual(Flower.fromSnapshot(snap).toSnapshot());
});

it('balances gravity and hydraulic head without hyper-stretching stems, preserves daughter displacement on division, and collides with environment AABBs', async () => {
  const { packTissue } = await import('../../src/flower/idleCompute.js');
  const plant = new Flower({
    genotype: buildFounderLineages()[0].genotypeHex,
    context: BABYLON_AQUEDUCT_PRESETS[0],
    ledgeRadius: 0.44,
  });
  plant.grow(48, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 8 });
  for (let i = 0; i < 120; i++) plant.tickIdlePhysics();

  const p = plant.physics;
  let maxY = -Infinity;
  let maxStretch = 0;
  let maxBasalStretch = 0;
  for (let i = 1; i < p.count; i++) {
    if (p.py[i] > maxY) maxY = p.py[i];
  }
  for (let e = 0; e < p.edgeCount; e++) {
    const a = p.edgeA[e];
    const b = p.edgeB[e];
    const dist = Math.hypot(p.px[b] - p.px[a], p.py[b] - p.py[a], p.pz[b] - p.pz[a]);
    const ratio = dist / p.edgeRest[e];
    maxStretch = Math.max(maxStretch, ratio);
    if (a === 0 || b === 0) maxBasalStretch = Math.max(maxBasalStretch, ratio);
  }
  expect(maxY).toBeLessThan(1.6);
  expect(maxBasalStretch).toBeLessThan(1.35);
  expect(maxStretch).toBeLessThan(2.1);

  // Sub-60Hz display frame immediately after division must preserve live parent displacement on daughters
  const oldCount = p.count;
  // Apply a coherent lateral sway to the live pose before growing so displacement inheritance is exercised
  for (let i = 1; i < oldCount; i++) {
    p.px[i] += 0.09;
  }
  plant.grow(2, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 6 });
  expect(p.count).toBeGreaterThan(oldCount);
  expect(p.relax(1 / 144)).toBe(true);
  expect(p.reference).toBeTruthy();
  for (let i = oldCount; i < p.count; i++) {
    expect(p.px[i] - p.reference!.x[i]).toBeGreaterThan(0.04);
  }

  // Dehydrated canopy sags downward under gravity relative to turgid pose
  const meanYBeforeWilting = Array.from({ length: p.count - 1 }, (_, k) => p.py[k + 1]).reduce((a, b) => a + b, 0) / (p.count - 1);
  for (let i = 1; i < p.count; i++) p.turgor[i] = 0.2;
  for (let f = 0; f < 90; f++) p.relax(1 / 60);
  const meanYAfterWilting = Array.from({ length: p.count - 1 }, (_, k) => p.py[k + 1]).reduce((a, b) => a + b, 0) / (p.count - 1);
  expect(meanYAfterWilting).toBeLessThan(meanYBeforeWilting);

  // Environment AABB collider deflects both growth and live relaxation and packs into WebGPU uniform layout
  const walled = new Flower({
    genotype: forageWildGenotype(3317),
    context: BABYLON_AQUEDUCT_PRESETS[0],
    ledgeRadius: 0.42,
  });
  const wallBox = new Float32Array([0.14, -1.5, -2.0, 2.0, 2.5, 2.0, 0]);
  walled.physics.setEnvironmentColliders({
    groundFloorY: -0.9,
    boxes: wallBox,
    count: 1,
    safeRadius: 0.1,
  });
  walled.grow(24, { terraceLight: 0.85, terraceMoisture: 0.92, physicsStepsPerGrow: 8 });
  for (let f = 0; f < 90; f++) walled.tickIdlePhysics();

  for (let i = 1; i < walled.physics.count; i++) {
    const inside = walled.physics.px[i] > 0.14 + 1e-5
      && walled.physics.px[i] < 2.0 - 1e-5
      && walled.physics.py[i] > -1.5 + 1e-5
      && walled.physics.py[i] < 2.5 - 1e-5
      && walled.physics.pz[i] > -2.0 + 1e-5
      && walled.physics.pz[i] < 2.0 - 1e-5;
    expect(inside).toBe(false);
    expect(walled.physics.py[i]).toBeGreaterThanOrEqual(-0.9 - 1e-5);
  }

  const packed = packTissue(walled.physics);
  expect(packed.params.length).toBe(392);
  expect(packed.params[4]).toBeCloseTo(-0.9, 5);
  expect(packed.params[5]).toBe(1);
  expect(packed.params.slice(8, 15)).toEqual(new Float32Array([0.14, -1.5, -2.0, 0, 2.0, 2.5, 2.0]));
});

it('caps idle solver steps per frame, sleeps once settled, wakes on growth and keeps the weeping rim load continuous', () => {
  const plant = new Flower({
    genotype: forageWildGenotype(3317),
    context: BABYLON_AQUEDUCT_PRESETS[0],
    ledgeRadius: 0.42,
  });
  plant.grow(30, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 6 });
  const p = plant.physics;
  p.relax(1 / 60);

  // A slow 12.5 FPS frame must not pay for a five-step backlog.
  const tropism = vi.spyOn(p, 'applyTropism');
  p.relax(0.08);
  expect(tropism).toHaveBeenCalledTimes(2);
  tropism.mockClear();
  p.relax(0.08, undefined, { maxSteps: 1 });
  expect(tropism).toHaveBeenCalledTimes(1);
  tropism.mockRestore();

  // Sub-threshold motion for 45 steps puts the tissue to sleep without moving it.
  for (let f = 0; f < 50; f++) p.relax(1 / 60, undefined, { sleepSpeed: 1 });
  expect(p.sleeping).toBe(true);
  const frozen = p.py.slice();
  expect(p.relax(1 / 60, undefined, { sleepSpeed: 1 })).toBe(false);
  expect(p.py).toEqual(frozen);

  // Growth replaces the reference pose and wakes the solver.
  plant.grow(1, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 6 });
  expect(p.relax(1 / 60)).toBe(true);
  expect(p.sleeping).toBe(false);

  // Weeping load is continuous across the rim (no chatter source).
  const probe = new PhysicsXPBD({ ledgeRadius: 0.42 });
  const rim = probe.ledgeRadius + 0.08;
  const load = (r: number) => {
    probe.px[1] = r; probe.py[1] = 0.05; probe.pz[1] = 0;
    probe.invMass[1] = 1; probe.tropism[1] = -0.2; probe.turgor[1] = 0.7;
    probe.count = 2;
    probe.applyTropism(1);
    return [probe.px[1] - r, probe.py[1] - 0.05];
  };
  const inside = load(rim - 1e-4);
  const outside = load(rim + 1e-4);
  expect(Math.abs(inside[0] - outside[0])).toBeLessThan(0.01);
  expect(Math.abs(inside[1] - outside[1])).toBeLessThan(0.01);
});

it('restores the relaxed live pose and settled state from snapshots instead of relaxing again', () => {
  const plant = new Flower({
    genotype: forageWildGenotype(3317),
    context: BABYLON_AQUEDUCT_PRESETS[0],
    ledgeRadius: 0.42,
  });
  plant.grow(30, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 6 });
  for (let f = 0; f < 600; f++) plant.tickIdlePhysics();
  for (let f = 0; f < 50; f++) plant.physics.relax(1 / 60, undefined, { sleepSpeed: 1 });
  expect(plant.physics.sleeping).toBe(true);

  const snap = JSON.parse(JSON.stringify(plant.toSnapshot()));
  expect(snap.pose).toBeTruthy();
  expect(snap.settled).toBe(true);
  const restored = Flower.fromSnapshot(snap, { ledgeRadius: 0.42 });
  const p = restored.physics, q = plant.physics;
  expect(p.sleeping).toBe(true);
  for (let i = 1; i < q.count; i++) {
    expect(Math.abs(p.px[i] - q.px[i])).toBeLessThan(2e-4);
    expect(Math.abs(p.reference!.y[i] - q.reference!.y[i])).toBeLessThan(2e-4);
  }
  expect(restored.toSnapshot().coordinates).toEqual(plant.toSnapshot().coordinates);
  // Next growth starts from the restored on-screen pose.
  restored.grow(1, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 6 });
  for (let i = 1; i < q.count; i++) expect(Math.abs(p.prevPx[i] - q.px[i])).toBeLessThan(2e-4);
});

it('keeps pre-existing tissue anchored through a growth step and continues from the drawn interpolation', () => {
  const plant = new Flower({
    genotype: forageWildGenotype(3317),
    context: BABYLON_AQUEDUCT_PRESETS[0],
    ledgeRadius: 0.42,
  });
  plant.grow(40, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 8 });
  const p = plant.physics;
  p.relax(1 / 60);
  // Simulate a view that had drawn 40% of the previous unfolding.
  const drawn = Array.from({ length: p.count }, (_, i) => p.prevPx[i] * .6 + p.px[i] * .4);
  p.displayProgress = .4;
  plant.grow(1, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 8 });
  for (let i = 1; i < drawn.length; i++) expect(p.prevPx[i]).toBeCloseTo(drawn[i], 5);
});

it('renders high-DPI gardens without MSAA at <= 1.5x and steps resolution down only under sustained slow frames', async () => {
  const { createRenderScale } = await import('../../src/components/diorama/renderScale.js');
  const hi = createRenderScale(2, '');
  expect(hi.antialias).toBe(false);
  expect(hi.ratio).toBe(1.5);
  expect(createRenderScale(1, '').antialias).toBe(true);
  expect(createRenderScale(2, '?aa=1&dpr=2').ratio).toBe(2);
  expect(createRenderScale(2, '?aa=1&dpr=2').antialias).toBe(true);

  // One slow hiccup inside a fast window changes nothing.
  for (let f = 0; f < 59; f++) expect(hi.observe(1 / 60, f * 16)).toBe(false);
  expect(hi.observe(0.05, 1000)).toBe(false);
  // A window of mostly slow frames drops one step, never below 1x.
  let changed = false;
  for (let f = 0; f < 60; f++) changed = hi.observe(0.04, 2000 + f * 40) || changed;
  expect(changed).toBe(true);
  expect(hi.ratio).toBe(1.25);
  for (let w = 0; w < 5; w++) for (let f = 0; f < 60; f++) hi.observe(0.04, 5000 + w * 3000 + f * 40);
  expect(hi.ratio).toBe(1);
  // Fast frames raise it again only after the cool-down.
  for (let f = 0; f < 60; f++) hi.observe(1 / 60, 12000 + f * 16);
  expect(hi.ratio).toBe(1);
  for (let f = 0; f < 60; f++) hi.observe(1 / 60, 60000 + f * 16);
  expect(hi.ratio).toBe(1.25);
  // Pinned resolution never adapts.
  const pinned = createRenderScale(2, '?adaptive=0');
  for (let f = 0; f < 120; f++) pinned.observe(0.05, f * 50);
  expect(pinned.ratio).toBe(1.5);
});

it('seeds edge-split daughters on their edge and keeps grown tissue from creasing into itself', () => {
  const plant = new Flower({
    genotype: forageWildGenotype(5150),
    context: BABYLON_AQUEDUCT_PRESETS[2],
    ledgeRadius: 0.42,
  });
  plant.grow(12, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 6 });
  const p = plant.physics;
  // Direct edge split placement: midpoint plus a small bulge, never far off the edge.
  const faces = plant.hypergraph.faces;
  const [a, b] = [faces[0][0], faces[0][1]];
  const id = 9000;
  const ia = p._idToIdx[a], ib = p._idToIdx[b];
  const f1 = faces.find(f => (f[0] === a && f[1] === b) || (f[1] === a && f[2] === b) || (f[2] === a && f[0] === b));
  const f2 = faces.find(f => (f[0] === b && f[1] === a) || (f[1] === b && f[2] === a) || (f[2] === b && f[0] === a));
  const c = f1!.find(v => v !== a && v !== b)!, d = f2!.find(v => v !== a && v !== b)!;
  p.seedEdgeVertex(id, a, b, c, d, 0.2);
  const iw = p._idToIdx[id];
  const mx = (p.px[ia] + p.px[ib]) / 2, my = (p.py[ia] + p.py[ib]) / 2, mz = (p.pz[ia] + p.pz[ib]) / 2;
  expect(Math.hypot(p.px[iw] - mx, p.py[iw] - my, p.pz[iw] - mz)).toBeLessThanOrEqual(p.baseEdgeLength * 0.13);

  // Grown and relaxed tissue: deep inward creases are recovered and target edge lengths hold.
  const grown = new Flower({ genotype: forageWildGenotype(3317), context: BABYLON_AQUEDUCT_PRESETS[0], ledgeRadius: 0.42 });
  grown.grow(60, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 8 });
  for (let f = 0; f < 300; f++) grown.tickIdlePhysics();
  const q = grown.physics;
  let deep = 0;
  for (let h = 0; h < q.hingeCount; h++) if (q.hingeAngle(h) < -3 * Math.PI / 4) deep++;
  expect(deep / q.hingeCount).toBeLessThan(0.01);
  let edgeErr = 0;
  for (let e = 0; e < q.edgeCount; e++) {
    const u = q.edgeA[e], v = q.edgeB[e];
    const d = Math.hypot(q.px[v] - q.px[u], q.py[v] - q.py[u], q.pz[v] - q.pz[u]);
    edgeErr += Math.abs(d - q.edgeRest[e]) / q.edgeRest[e];
  }
  expect(edgeErr / q.edgeCount).toBeLessThan(0.06);
});

it('packTissue packs only active edges and hinges without trailing zero-capacity corruption', async () => {
  const { packTissue } = await import('../../src/flower/idleCompute.js');
  const plant = new Flower({
    genotype: forageWildGenotype(5150),
    context: BABYLON_AQUEDUCT_PRESETS[2],
    ledgeRadius: 0.42,
  });
  plant.grow(35, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 4 });
  const p = plant.physics;
  p.relax(1 / 60);
  // Capacity-doubled arrays have trailing zeros beyond edgeCount / hingeCount.
  expect(p.edgeA.length).toBeGreaterThan(p.edgeCount);
  expect(p.hingeC.length).toBeGreaterThan(p.hingeCount);
  const packed = packTissue(p);
  const totalLinks = 2 * (p.edgeCount + p.hingeCount);
  expect(packed.offsets[p.count]).toBe(totalLinks);
  expect(packed.links.length).toBe(totalLinks * 4);
  for (let i = 0; i < p.count; i++) {
    for (let k = packed.offsets[i]; k < packed.offsets[i + 1]; k++) {
      const target = packed.links[k * 4];
      const rest = packed.links[k * 4 + 1];
      expect(target).not.toBe(i);
      expect(target).toBeGreaterThanOrEqual(0);
      expect(target).toBeLessThan(p.count);
      expect(rest).toBeGreaterThan(0);
    }
  }
});

it('re-grows cleanly from seed when restoring a compact snapshot without coordinates', () => {
  const plant = new Flower({
    genotype: forageWildGenotype(5150),
    context: BABYLON_AQUEDUCT_PRESETS[2],
    ledgeRadius: 0.42,
  });
  plant.grow(30, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 4 });
  const compact = JSON.parse(JSON.stringify(plant.toSnapshot({ includeCoordinates: false })));
  expect(compact.coordinates).toBeUndefined();

  const restored = Flower.fromSnapshot(compact, { ledgeRadius: 0.42 });
  const p = restored.physics;
  expect(restored.age).toBe(plant.age);
  expect(p.count).toBeGreaterThan(8);
  // Edges must be well-formed (not collapsed into an origin meatball).
  let errSum = 0;
  for (let e = 0; e < p.edgeCount; e++) {
    const a = p.edgeA[e], b = p.edgeB[e];
    const d = Math.hypot(p.px[b] - p.px[a], p.py[b] - p.py[a], p.pz[b] - p.pz[a]);
    errSum += Math.abs(d - p.edgeRest[e]) / p.edgeRest[e];
  }
  expect(errSum / p.edgeCount).toBeLessThan(0.25);
});

it('streams indexed WebGL buffers matching unindexed triangle corners at 1/6th vertex float footprint', async () => {
  const { BufferGeometry, BufferAttribute, Mesh } = await import('three');
  const { updateTissuePositions } = await import('../../src/components/diorama/tissueMotion.js');
  const plant = new Flower({
    genotype: forageWildGenotype(4242),
    context: BABYLON_AQUEDUCT_PRESETS[1],
    ledgeRadius: 0.42,
  });
  plant.grow(22, { terraceLight: 0.88, terraceMoisture: 0.9, physicsStepsPerGrow: 6 });

  const unindexed = plant.toRenderBuffers(0.65);
  const indexed = (plant as any).toIndexedRenderBuffers(0.65);
  expect(indexed.positions.length).toBe(plant.physics.count * 3);
  expect(indexed.indices.length).toBe(plant.physics.faceCount * 3);
  expect(indexed.positions.length).toBeLessThan(unindexed.positions.length / 4);

  // Expanding indexed vertices + colors through indices must match unindexed triangle buffers bit-for-bit
  for (let k = 0; k < indexed.indexCount; k++) {
    const v = indexed.indices[k] * 3;
    const c = k * 3;
    expect(indexed.positions[v]).toBe(unindexed.positions[c]);
    expect(indexed.positions[v + 1]).toBe(unindexed.positions[c + 1]);
    expect(indexed.positions[v + 2]).toBe(unindexed.positions[c + 2]);
    expect(indexed.colors[v]).toBe(unindexed.colors[c]);
  }

  const geo = new BufferGeometry();
  const posAttr = new BufferAttribute(new Float32Array(indexed.positions.length * 2), 3);
  geo.setAttribute('position', posAttr);
  geo.setIndex(new BufferAttribute(indexed.indices, 1));
  geo.setDrawRange(0, indexed.indexCount);
  const mesh = new Mesh(geo);

  plant.tickIdlePhysics(1 / 60);
  updateTissuePositions(plant.physics, mesh, null, 0.04, 0.8, 1);
  const refUnindexed = plant.toRenderBuffers(0.8).positions;
  for (let k = 0; k < indexed.indexCount; k++) {
    const v = indexed.indices[k] * 3;
    const c = k * 3;
    expect(posAttr.array[v]).toBe(refUnindexed[c]);
    expect(posAttr.array[v + 1]).toBe(refUnindexed[c + 1]);
    expect(posAttr.array[v + 2]).toBe(refUnindexed[c + 2]);
  }
  geo.dispose();
});

it('inflates closed manifold volume with turgor pressure and matches relaxation pace during rapid 24x growth', async () => {
  const { displaySmoothing } = await import('../../src/components/diorama/tissueMotion.js');
  expect(displaySmoothing(1 / 60, 24)).toBeGreaterThan(displaySmoothing(1 / 60, 1) * 1.8);

  const measureVolumeAndArea = (p: any) => {
    let vol6 = 0;
    let area2 = 0;
    for (let f = 0; f < p.faceCount; f++) {
      const i0 = p.faceIndices[f * 3];
      const i1 = p.faceIndices[f * 3 + 1];
      const i2 = p.faceIndices[f * 3 + 2];
      const x0 = p.px[i0], y0 = p.py[i0], z0 = p.pz[i0];
      const x1 = p.px[i1], y1 = p.py[i1], z1 = p.pz[i1];
      const x2 = p.px[i2], y2 = p.py[i2], z2 = p.pz[i2];
      vol6 += x0 * (y1 * z2 - z1 * y2) + y0 * (z1 * x2 - x1 * z2) + z0 * (x1 * y2 - y1 * x2);
      const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
      const bx = x2 - x0, by = y2 - y0, bz = z2 - z0;
      area2 += Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
    }
    return { vol: Math.abs(vol6) / 6, area: area2 / 2 };
  };

  // Compare recovery of a pinched/deflated closed manifold under flaccid vs turgid hydrostatic pressure
  const basePlant = new Flower({
    genotype: forageWildGenotype(5150),
    context: BABYLON_AQUEDUCT_PRESETS[2],
    ledgeRadius: 0.42,
  });
  basePlant.grow(55, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 4 });
  const snapJson = JSON.stringify(basePlant.toSnapshot());
  const turgid = Flower.fromSnapshot(JSON.parse(snapJson), { ledgeRadius: 0.42 });
  const flaccid = Flower.fromSnapshot(JSON.parse(snapJson), { ledgeRadius: 0.42 });

  // Identical vertex ordering from the same snapshot: pinch both into a deflated ribbon along Z
  for (let i = 1; i < turgid.physics.count; i++) {
    turgid.physics.pz[i] *= 0.18;
    flaccid.physics.pz[i] = turgid.physics.pz[i];
  }
  turgid.physics.turgor.fill(0.95, 0, turgid.physics.count);
  flaccid.physics.turgor.fill(0.16, 0, flaccid.physics.count);
  flaccid.physics.edgeRest.set(turgid.physics.edgeRest);
  // Solve purely with turgor inflation + edge metric (no bending assistance) to isolate hydrostatic inflation
  for (let it = 0; it < 26; it++) {
    const a = 1 - (it / 25) * 0.75;
    (turgid.physics as any)._applyTurgorInflation(a * turgid.physics.baseEdgeLength * 0.08);
    turgid.physics.projectConstraints(a, false, 1, 3, 1, false);
    (flaccid.physics as any)._applyTurgorInflation(a * flaccid.physics.baseEdgeLength * 0.08);
    flaccid.physics.projectConstraints(a, false, 1, 3, 1, false);
  }

  const mTurgid = measureVolumeAndArea(turgid.physics);
  const mFlaccid = measureVolumeAndArea(flaccid.physics);
  expect(mTurgid.vol / mTurgid.area).toBeGreaterThan((mFlaccid.vol / mFlaccid.area) * 1.15);

  // Rapid 24x growth (6 frames between ticks at rate: 24) tracks 1x relaxation without deep folds or heavy drift lag
  const rapid = new Flower({
    genotype: forageWildGenotype(3317),
    context: BABYLON_AQUEDUCT_PRESETS[0],
    ledgeRadius: 0.42,
  });
  rapid.grow(35, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 4 });
  for (let tick = 0; tick < 25; tick++) {
    rapid.grow(1, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 3 });
    for (let f = 0; f < 6; f++) rapid.physics.relax(1 / 60, undefined, { rate: 24 });
  }
  const rp = rapid.physics;
  let deepFolds = 0;
  for (let h = 0; h < rp.hingeCount; h++) {
    if (rp.hingeAngle(h) < -3 * Math.PI / 4) deepFolds++;
  }
  expect(deepFolds / rp.hingeCount).toBeLessThan(0.01);

  // WebGPU cross-hinge rest spans match smooth rest dihedrals rather than 0.72..0.92 accordion folds
  rp.ensureHingeRest();
  for (let h = 0; h < rp.hingeCount; h++) {
    expect(rp.hingeRest[h]).toBeGreaterThan(rp.baseEdgeLength * 0.8);
  }

  const snapX = rp.px.slice(0, rp.count);
  const snapY = rp.py.slice(0, rp.count);
  const snapZ = rp.pz.slice(0, rp.count);
  for (let f = 0; f < 180; f++) rp.relax(1 / 60, undefined, { rate: 1 });
  let meanPostDrift = 0;
  for (let i = 1; i < rp.count; i++) {
    meanPostDrift += Math.hypot(rp.px[i] - snapX[i], rp.py[i] - snapY[i], rp.pz[i] - snapZ[i]);
  }
  meanPostDrift /= Math.max(1, rp.count - 1);
  expect(meanPostDrift).toBeLessThan(rp.baseEdgeLength * 0.35);

  // First-principles basal substrate contact uptake: aerial cells have no teleporting reservoir straw
  // and receive solutes strictly via intercellular edge transport from substrate-touching cells.
  const spire = new Flower({
    genotype: forageWildGenotype(2026),
    context: BABYLON_AQUEDUCT_PRESETS[0],
    ledgeRadius: 0.52,
  });
  spire.grow(45, { terraceLight: 0.9, terraceMoisture: 0.9, physicsStepsPerGrow: 4 });
  expect(spire.cells.size).toBeGreaterThan(6);
  for (const [id, cell] of spire.cells.entries()) {
    expect(Number.isFinite(cell.turgor)).toBe(true);
    expect(Number.isFinite(cell.lignification)).toBe(true);
    if (id > 0) expect(spire.physics.getVertexPosition(id).y).toBeGreaterThan(-spire.physics.maxCascadeDrop - 1e-3);
  }
});

it('recovers sheared/crushed triangles via Neo-Hookean XPBD and drives phototropic/nyctinastic/pulsing muscle motion from genes, chemistry, and environment', async () => {
  const { packTissue } = await import('../../src/flower/idleCompute.js');
  const plant = new Flower({
    genotype: forageWildGenotype(5150),
    context: BABYLON_AQUEDUCT_PRESETS[2],
    ledgeRadius: 0.44,
  });
  plant.grow(40, { terraceLight: 0.9, terraceMoisture: 0.95, physicsStepsPerGrow: 6 });
  const p = plant.physics as any;

  // 1. Neo-Hookean triangle area & shear recovery on an isolated crushed sliver triangle
  const probe = new PhysicsXPBD({ baseEdgeLength: 0.1 });
  probe.count = 3;
  probe.invMass[0] = 0; probe.invMass[1] = 1; probe.invMass[2] = 1;
  probe.faceCount = 1;
  probe.faceIndices = new Uint16Array([0, 1, 2]);
  probe.edgeCount = 3;
  probe.edgeA = new Uint16Array([0, 0, 1]);
  probe.edgeB = new Uint16Array([1, 2, 2]);
  probe.edgeRest = new Float32Array([0.1, 0.1, 0.1]);
  probe.adjOffsets = new Uint32Array([0, 2, 4, 6]);
  probe.adjTargets = new Uint16Array([1, 2, 0, 2, 0, 1]);
  probe.adjEdges = new Uint32Array([0, 1, 0, 2, 1, 2]);
  (probe as any)._syncedRevision = 1;
  (probe as any)._faceEdgesResolvedRev = -1;
  (probe as any)._syncFaceRestFrames();
  // Crush & shear vertex 2 nearly onto the (0,1) edge
  probe.px[0] = 0; probe.py[0] = 0.05; probe.pz[0] = 0;
  probe.px[1] = 0.1; probe.py[1] = 0.05; probe.pz[1] = 0;
  probe.px[2] = 0.14; probe.py[2] = 0.056; probe.pz[2] = 0;

  const triMetrics = (s: any) => {
    const e1x = s.px[1] - s.px[0], e1y = s.py[1] - s.py[0], e1z = s.pz[1] - s.pz[0];
    const e2x = s.px[2] - s.px[0], e2y = s.py[2] - s.py[0], e2z = s.pz[2] - s.pz[0];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const area2 = Math.hypot(nx, ny, nz);
    const f1x = s.faceB00[0] * e1x, f1y = s.faceB00[0] * e1y, f1z = s.faceB00[0] * e1z;
    const f2x = s.faceB01[0] * e1x + s.faceB11[0] * e2x;
    const f2y = s.faceB01[0] * e1y + s.faceB11[0] * e2y;
    const f2z = s.faceB01[0] * e1z + s.faceB11[0] * e2z;
    return { J: area2 / s.faceRestArea2[0], shear: Math.abs(f1x * f2x + f1y * f2y + f1z * f2z) };
  };
  const beforeTri = triMetrics(probe);
  expect(beforeTri.J).toBeLessThan(0.15);
  expect(beforeTri.shear).toBeGreaterThan(0.5);
  for (let it = 0; it < 20; it++) (probe as any)._projectTriangles(0.22, 0.18);
  const afterTri = triMetrics(probe);
  expect(afterTri.J).toBeGreaterThan(0.85);
  expect(afterTri.shear).toBeLessThan(beforeTri.shear * 0.2);

  // 2. Gene/chemistry muscle gain is positive on soft turgid tissue and suppressed by woodiness
  let maxGain = 0;
  for (let i = 1; i < p.count; i++) maxGain = Math.max(maxGain, p.muscleGain[i]);
  expect(maxGain).toBeGreaterThan(0.05);

  // 3. Phototropic lateral sun vector bends canopy toward light via differential muscle contraction
  const snapJson = JSON.stringify(plant.toSnapshot());
  const sunRight = Flower.fromSnapshot(JSON.parse(snapJson), { ledgeRadius: 0.44 });
  const sunLeft = Flower.fromSnapshot(JSON.parse(snapJson), { ledgeRadius: 0.44 });
  sunRight.setEnvironmentStimulus({ lightX: 1.0, lightZ: 0 });
  sunLeft.setEnvironmentStimulus({ lightX: -1.0, lightZ: 0 });
  for (let f = 0; f < 120; f++) {
    sunRight.tickIdlePhysics();
    sunLeft.tickIdlePhysics();
  }
  const meanX = (flw: Flower) => {
    let s = 0;
    for (let i = 1; i < flw.physics.count; i++) s += flw.physics.px[i];
    return s / Math.max(1, flw.physics.count - 1);
  };
  expect(meanX(sunRight)).toBeGreaterThan(meanX(sunLeft) + 0.005);

  // 4. Rhythmic circumnutation pulse keeps solver active and produces finite motion, then sleeps when disabled
  sunRight.setEnvironmentStimulus({ lightX: 0, lightZ: 0, pulseAmp: 0.7, pulseFreq: 1.2 });
  for (let f = 0; f < 60; f++) sunRight.tickIdlePhysics();
  expect(sunRight.physics.sleeping).toBe(false);
  expect(sunRight.physics.px.subarray(0, sunRight.physics.count).every(Number.isFinite)).toBe(true);
  sunRight.setEnvironmentStimulus({ pulseAmp: 0 });
  for (let f = 0; f < 55; f++) sunRight.physics.relax(1 / 60, undefined, { sleepSpeed: 1 });
  expect(sunRight.physics.sleeping).toBe(true);

  // 5. WebGPU packTissue includes valid triData with muscle stimulus header & incident face records
  const packed = packTissue(sunLeft.physics);
  expect(packed.triData).toBeInstanceOf(Float32Array);
  expect(packed.triData.length).toBe((2 + sunLeft.physics.count + sunLeft.physics.faceCount * 6) * 4);
  expect(packed.triData[0]).toBeCloseTo(-1.0, 5);
  expect(packed.triData[2 * 4]).toBe(2 + sunLeft.physics.count);
});
