// Garden frame benchmark: emulates BabylonDiorama.vue's per-frame plant work
// (idle relaxation + streaming positions into Three.js buffers) plus automatic
// seasons that grow one bed per frame. Pass a project root to compare trees.
// usage: node scripts/profile-relaxation.mjs [root] [seconds] [fps] [mode=old|new] [focus=0|1]
import { performance } from 'node:perf_hooks';
import * as THREE from 'three';

const [rootArg, secArg = '30', fpsArg = '60', modeArg = 'new', focusArg = '1'] = process.argv.slice(2);
const root = rootArg || new URL('..', import.meta.url).pathname;
const { EdenicaModularEcosystem } = await import(root + '/src/world/modularEcosystem.js');
const { updateTissuePositions } = await import(root + '/src/components/diorama/tissueMotion.js');

const eco = new EdenicaModularEcosystem({ seed: 2026 });
eco.naturalSelectionEnabled = false;
eco.populateFounderGroves({ initialAge: 18 });
for (let i = 0; i < 70; i++) eco.stepSeason();

const handles = [];
for (const [tileIndex, slot] of eco.specimensByTile.entries()) {
  if (!slot.flower) continue;
  const buffers = slot.flower.toRenderBuffers(1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
  geo.computeVertexNormals();
  const blooms = new THREE.Points(new THREE.BufferGeometry());
  blooms.visible = false;
  handles.push({ tileIndex, flower: slot.flower, mesh: new THREE.Mesh(geo), blooms, relaxDt: 0, faces: slot.flower.physics.faceCount });
}
const focusTile = focusArg === '1' ? handles[0].tileIndex : -1;
const fps = Number(fpsArg), dt = 1 / fps, frames = Number(secArg) * fps;
const seasonFrames = Math.round(2.4 * fps);
const BACKGROUND_RELAX = { maxSteps: 1, sleepSpeed: 1.6e-4 };
const times = [];
let growQueue = [];
for (let f = 0; f < frames; f++) {
  const a = performance.now();
  if (f % seasonFrames === seasonFrames - 1) growQueue = handles.slice();
  const grow = growQueue.shift();
  if (grow) grow.flower.grow(1, { terraceLight: .9, terraceMoisture: .9, physicsStepsPerGrow: 8 });
  for (const h of handles) {
    let moved = false;
    if (modeArg === 'old') {
      moved = h.flower.physics.relax(dt);
    } else {
      h.relaxDt += dt;
      if (h.tileIndex === focusTile) { moved = h.flower.physics.relax(h.relaxDt); h.relaxDt = 0; }
      else if ((f + h.tileIndex) % 3 === 0) { moved = h.flower.physics.relax(h.relaxDt, undefined, BACKGROUND_RELAX); h.relaxDt = 0; }
    }
    if (h.flower.physics.faceCount !== h.faces) {
      // Topology rebuild path (same in both versions).
      const buffers = h.flower.toRenderBuffers(1);
      h.mesh.geometry.deleteAttribute('normal');
      h.mesh.geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
      h.mesh.geometry.computeVertexNormals();
      h.faces = h.flower.physics.faceCount;
    } else if (moved) {
      updateTissuePositions(h.flower.physics, h.mesh, h.blooms, .04, 1);
    }
  }
  times.push(performance.now() - a);
}
const sorted = [...times].sort((x, y) => x - y);
const verts = handles.map(h => h.flower.physics.count);
console.log(JSON.stringify({
  mode: modeArg, fps, plants: handles.length, vertices: verts.reduce((s, v) => s + v, 0), maxVertices: Math.max(...verts),
  avgFrameMs: +(times.reduce((s, v) => s + v, 0) / frames).toFixed(3),
  medianFrameMs: +sorted[Math.floor(frames * .5)].toFixed(3),
  p95FrameMs: +sorted[Math.floor(frames * .95)].toFixed(3),
  maxFrameMs: +sorted[frames - 1].toFixed(2),
  asleep: handles.filter(h => h.flower.physics.sleeping).length,
}));
