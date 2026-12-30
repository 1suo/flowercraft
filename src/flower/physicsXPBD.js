import { config } from '../config.js';
import { clamp, clamp01 } from './determinism.js';

// Margin around the live tissue bounds when culling environment boxes.
const BOX_CULL_MARGIN = 0.3;
// Verlet contact-list skin as a fraction of the separation radius.
const CONTACT_SKIN = 0.24;
const STEP_CONTACT_SKIN = 0.34;
// Non-adjacent vertex separation radius as a multiple of baseEdgeLength.
// Above ~1.25*L, adjacent triangles cannot fold past ~90 deg and non-adjacent
// petals/branches cannot slice through each other's interiors.
const SEPARATION_RADIUS_SCALE = 1.32;
// Per-iteration pull of far-field lignified basal vertices toward their previous
// growth pose (0 inside the active 4-hop division patch; decays to 0 halfway
// through step() so branches translate coherently without global drift lag).
export const GROWTH_ANCHOR = 0.035;
const ACTIVE_PATCH_HOPS = 4;
const ACTIVE_PATCH_SUBSTEPS = 8;
const TURGOR_STEP_INFLATE = 0.068;
const TURGOR_RELAX_INFLATE = 9.0;
// Deepest inward (concave) dihedral a hinge may settle at before fold recovery
// pushes it back; allows natural degree-8/9 saddle ruffles up to -90 deg
// without fighting target edge lengths, while still recovering deep self-folds.
export const FOLD_LIMIT = -Math.PI / 2;
const FOLD_STIFFNESS = 0.28;
// Rest dihedral = gentle convex bias + gene curvature (-0.9..0.9) * gain.
// Kept within physically realizable closed-manifold angles so petals unwrap
// cleanly instead of inflating into a frustrated balloon.
export const HINGE_BASE_ANGLE = 0.08;
export const HINGE_CURVE_GAIN = 0.28;
const BEND_DEADBAND = 0.01;
const DIHEDRAL_GRAD_SIGN = -1;
const HALF_PI = Math.PI * 0.5;
// Neo-Hookean 2D membrane (triangle area & shear) XPBD parameters.
const TRI_AREA_STIFF = 0.18;
const TRI_SHEAR_STIFF = 0.14;
const TRI_DEADBAND = 0.015;
// Algovivo-inspired contractile muscle max rest-length strain (+-22%).
export const MUSCLE_MAX_STRAIN = 0.22;

// Minimax 9th-degree odd polynomial atan2 (< 2e-5 rad max error, 500x tighter than BEND_DEADBAND).
function fastAtan2(y, x) {
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  if (ax === 0 && ay === 0) return 0;
  if (ax >= ay) {
    const z = y / x;
    const z2 = z * z;
    let a = z * (0.9998660 + z2 * (-0.3302995 + z2 * (0.1801410 + z2 * (-0.0851330 + z2 * 0.0208351))));
    if (x < 0) a += y < 0 ? -Math.PI : Math.PI;
    return a;
  }
  const z = x / y;
  const z2 = z * z;
  const p = z * (0.9998660 + z2 * (-0.3302995 + z2 * (0.1801410 + z2 * (-0.0851330 + z2 * 0.0208351))));
  return (y < 0 ? -HALF_PI : HALF_PI) - p;
}

// Growth solves a reproducible reference pose. Idle Verlet integration continues
// on the live coordinates with the same edge, hinge and planter constraints.
export class PhysicsXPBD {
  constructor({
    baseEdgeLength = config.hypergraph.baseEdgeLength,
    ledgeRadius = 0.52,
    maxCascadeDrop = 1.45,
  } = {}) {
    this.baseEdgeLength = baseEdgeLength;
    this.ledgeRadius = ledgeRadius;
    this.maxCascadeDrop = maxCascadeDrop;
    this.groundFloorY = -maxCascadeDrop;
    this.envBoxes = new Float32Array(0);
    this.envBoxCount = 0;
    this.envSafeRadiusSq = 0;

    this.capacity = 0;
    this.count = 0;
    this.idToIndex = new Map();
    this._idToIdx = new Int32Array(64).fill(-1);
    this.indexToId = [];

    this.px = new Float32Array(0);
    this.py = new Float32Array(0);
    this.pz = new Float32Array(0);

    // Previous settled coordinates for smooth time-lapse growth interpolation
    this.prevPx = new Float32Array(0);
    this.prevPy = new Float32Array(0);
    this.prevPz = new Float32Array(0);

    // Botanical growth target directions (tropism & phyllotaxis) + cured wood stiffness + muscle actuation
    this.invMass = new Float32Array(0);
    this.tropism = new Float32Array(0);
    this.turgor = new Float32Array(0);
    this.woody = new Float32Array(0);
    this.muscleGain = new Float32Array(0);
    this.musclePhase = new Float32Array(0);

    // Live environmental stimulus driving gene/chemistry-mapped muscle actuation:
    // lightX/Z (phototropic lateral sun vector), lightLevel (nyctinastic open/close, 0.85 neutral),
    // pulseAmp/Freq/Phase (circumnutation / turgor breathing).
    this.muscleStimulus = {
      lightX: 0,
      lightY: 1,
      lightZ: 0,
      lightLevel: 0.85,
      pulseAmp: 0,
      pulseFreq: 0.45,
      pulsePhase: 0,
    };

    this.edgeA = new Uint16Array(0);
    this.edgeB = new Uint16Array(0);
    this.edgeRest = new Float32Array(0);
    this.edgeCount = 0;

    this.hingeC = new Uint16Array(0);
    this.hingeD = new Uint16Array(0);
    this.hingeRest = new Float32Array(0);
    this.hingeCount = 0;

    this.faceIndices = new Uint16Array(0);
    this.faceCount = 0;
    this.faceE0 = new Uint32Array(0);
    this.faceE1 = new Uint32Array(0);
    this.faceE2 = new Uint32Array(0);
    this.faceRestArea2 = new Float32Array(0);
    this.faceB00 = new Float32Array(0);
    this.faceB01 = new Float32Array(0);
    this.faceB11 = new Float32Array(0);
    this.adjOffsets = new Uint32Array(0);
    this.adjTargets = new Uint16Array(0);
    this.adjEdges = new Uint32Array(0);
    this._adjacentEdgeCount = 0;
    this._cellsByIndex = [];
    this._poseRevision = 0;
    const self = this;
    this.adjacent = {
      get size() {
        return self._adjacentEdgeCount;
      },
      has(key) {
        const n = self.count;
        if (!(key >= 0) || n <= 0) return false;
        const u = Math.trunc(key / n);
        const v = key - u * n;
        if (u < 0 || u >= n || v < 0 || v >= n) return false;
        return self.isAdjacent(u, v);
      },
    };

    this._syncedRevision = -1;
    this._ensureCapacity(64);
    this._seedBootstrapPositions();
  }

  _findEdgeIndex(u, v) {
    const start = this.adjOffsets[u];
    const end = this.adjOffsets[u + 1];
    const targets = this.adjTargets;
    for (let k = start; k < end; k++) {
      if (targets[k] === v) return this.adjEdges[k];
    }
    return 0xFFFFFFFF;
  }

  _getEdgeRest(u, v, fallback) {
    const idx = this._findEdgeIndex(u, v);
    return idx < this.edgeCount ? this.edgeRest[idx] : fallback;
  }

  isAdjacent(u, v) {
    const start = this.adjOffsets[u];
    const end = this.adjOffsets[u + 1];
    const targets = this.adjTargets;
    for (let k = start; k < end; k++) {
      if (targets[k] === v) return true;
    }
    return false;
  }

  _ensureCapacity(needed) {
    if (needed <= this.capacity) return;
    let nextCap = Math.max(64, this.capacity || 64);
    while (nextCap < needed) nextCap *= 2;

    const grow = (old) => {
      const arr = new Float32Array(nextCap);
      arr.set(old);
      return arr;
    };

    this.px = grow(this.px);
    this.py = grow(this.py);
    this.pz = grow(this.pz);
    this.prevPx = grow(this.prevPx);
    this.prevPy = grow(this.prevPy);
    this.prevPz = grow(this.prevPz);
    this.invMass = grow(this.invMass);
    this.tropism = grow(this.tropism);
    this.turgor = grow(this.turgor);
    this.woody = grow(this.woody);
    this.muscleGain = grow(this.muscleGain);
    this.musclePhase = grow(this.musclePhase);
    this.capacity = nextCap;
  }

  _setIdIndex(id, idx) {
    this.idToIndex.set(id, idx);
    if (id >= this._idToIdx.length) {
      let nextLen = Math.max(64, this._idToIdx.length);
      while (nextLen <= id) nextLen *= 2;
      const grown = new Int32Array(nextLen).fill(-1);
      grown.set(this._idToIdx);
      this._idToIdx = grown;
    }
    this._idToIdx[id] = idx;
  }

  _seedBootstrapPositions() {
    const L = this.baseEdgeLength;
    const r = L * 0.56;
    const h = L * 0.72;
    const init = [
      [0, 0.02, 0],
      [r, h, 0],
      [-r * 0.5, h, r * 0.8660254],
      [-r * 0.5, h, -r * 0.8660254],
    ];
    this.idToIndex.clear();
    this._idToIdx.fill(-1);
    this.indexToId = [0, 1, 2, 3];
    this.count = 4;
    for (let i = 0; i < 4; i++) {
      this._setIdIndex(i, i);
      this.px[i] = init[i][0];
      this.py[i] = init[i][1];
      this.pz[i] = init[i][2];
      this.prevPx[i] = init[i][0];
      this.prevPy[i] = init[i][1];
      this.prevPz[i] = init[i][2];
      this.invMass[i] = i === 0 ? 0 : 1;
      this.tropism[i] = 0.25;
      this.turgor[i] = 0.75;
      this.woody[i] = 0;
      this.muscleGain[i] = 0;
      this.musclePhase[i] = 0;
    }
  }

  snapshotPreviousPositions() {
    // Animate from the currently displayed pose, but grow from the reference
    // pose so elapsed wall time cannot affect development or seed replay.
    // displayProgress is the eased interpolation weight the view last drew
    // (prev -> live). Starting from that blend keeps the mesh continuous when
    // a growth step lands before the previous unfolding finished.
    const t = this.displayProgress ?? 1;
    if (t >= 1) {
      this.prevPx.set(this.px);
      this.prevPy.set(this.py);
      this.prevPz.set(this.pz);
    } else {
      const { px, py, pz, prevPx, prevPy, prevPz } = this;
      const from = 1 - Math.max(0, t);
      for (let i = 0; i < this.count; i++) {
        prevPx[i] = prevPx[i] * from + px[i] * (1 - from);
        prevPy[i] = prevPy[i] * from + py[i] * (1 - from);
        prevPz[i] = prevPz[i] * from + pz[i] * (1 - from);
      }
    }
    this.displayProgress = undefined;
    this.previousReference = this.reference;
    if (this.reference) {
      this.px.set(this.reference.x);
      this.py.set(this.reference.y);
      this.pz.set(this.reference.z);
      this.reference = null;
      this._poseRevision++;
    }
  }

  setEnvironmentColliders({
    groundFloorY = -this.maxCascadeDrop,
    boxes = null,
    count = 0,
    safeRadius = 0,
  } = {}) {
    this.groundFloorY = Number.isFinite(groundFloorY) ? groundFloorY : -this.maxCascadeDrop;
    this.envBoxes = boxes instanceof Float32Array ? boxes : new Float32Array(0);
    this.envBoxCount = Math.min(Math.max(0, count | 0), Math.floor(this.envBoxes.length / 7));
    this.envSafeRadiusSq = safeRadius > 0 ? safeRadius * safeRadius : 0;
    this.solveVersion = (this.solveVersion ?? 0) + 1;
  }

  // Updates live environmental stimulus for gene/chemistry-mapped muscle actuation.
  // lightX/Z: horizontal phototropic sun direction; lightLevel: 0..1 (0.85 neutral);
  // pulseAmp/pulseFreq/pulsePhase: rhythmic circumnutation / turgor breathing.
  setEnvironmentStimulus({
    lightX,
    lightY,
    lightZ,
    lightLevel,
    pulseAmp,
    pulseFreq,
    pulsePhase,
  } = {}) {
    const s = this.muscleStimulus;
    let changed = false;
    if (Number.isFinite(lightX) && Math.abs(lightX - s.lightX) > 1e-5) { s.lightX = clamp(lightX, -1, 1); changed = true; }
    if (Number.isFinite(lightY) && Math.abs(lightY - s.lightY) > 1e-5) { s.lightY = clamp(lightY, -1, 1); changed = true; }
    if (Number.isFinite(lightZ) && Math.abs(lightZ - s.lightZ) > 1e-5) { s.lightZ = clamp(lightZ, -1, 1); changed = true; }
    if (Number.isFinite(lightLevel) && Math.abs(lightLevel - s.lightLevel) > 1e-5) { s.lightLevel = clamp(lightLevel, 0, 1); changed = true; }
    if (Number.isFinite(pulseAmp) && Math.abs(pulseAmp - s.pulseAmp) > 1e-5) { s.pulseAmp = clamp(pulseAmp, 0, 1); changed = true; }
    if (Number.isFinite(pulseFreq) && Math.abs(pulseFreq - s.pulseFreq) > 1e-5) { s.pulseFreq = clamp(pulseFreq, 0, 4); changed = true; }
    if (Number.isFinite(pulsePhase) && Math.abs(pulsePhase - s.pulsePhase) > 1e-5) { s.pulsePhase = pulsePhase; changed = true; }
    if (changed) {
      this.solveVersion = (this.solveVersion ?? 0) + 1;
      this.wake();
    }
    return changed;
  }

  _hasActiveMuscleStimulus() {
    const s = this.muscleStimulus;
    if (!s) return false;
    return Math.abs(s.lightX) > 1e-4
      || Math.abs(s.lightZ) > 1e-4
      || Math.abs(s.lightLevel - 0.85) > 1e-4
      || s.pulseAmp > 1e-4;
  }

  needsEnvironmentSettle() {
    const floorY = Math.min(-0.02, this.groundFloorY);
    const { px, py, pz, count, envBoxes, envBoxCount, envSafeRadiusSq, edgeA, edgeB, edgeRest, edgeCount } = this;
    for (let i = 1; i < count; i++) {
      const x = px[i], y = py[i], z = pz[i];
      if (y < floorY - 2e-3) return true;
      if (envBoxCount > 0 && !(y >= 0.09 && x * x + z * z < envSafeRadiusSq)) {
        for (let b = 0; b < envBoxCount; b++) {
          const o = b * 7;
          if (
            x > envBoxes[o] + 2e-3 && x < envBoxes[o + 3] - 2e-3
            && y > envBoxes[o + 1] + 2e-3 && y < envBoxes[o + 4] - 2e-3
            && z > envBoxes[o + 2] + 2e-3 && z < envBoxes[o + 5] - 2e-3
          ) {
            return true;
          }
        }
      }
    }
    for (let e = 0; e < edgeCount; e++) {
      const a = edgeA[e], b = edgeB[e];
      const dist = Math.hypot(px[b] - px[a], py[b] - py[a], pz[b] - pz[a]);
      if (dist > edgeRest[e] * 2.25) return true;
    }
    return false;
  }

  _clampPointToEnvironment(x, y, z, ax = x, ay = y, az = z) {
    this._clampPoint(x, y, z, ax, ay, az, this.envBoxes, this.envBoxCount);
  }

  // Same planter, floor and AABB rules against an explicit (possibly culled) box list.
  _clampPoint(x, y, z, ax, ay, az, boxes, boxCount) {
    const ledgeR = this.ledgeRadius;
    const wallR = ledgeR + 0.06;
    const floorY = Math.min(-0.02, this.groundFloorY);
    const r2 = x * x + z * z;
    if (r2 < ledgeR * ledgeR) {
      if (y < 0.03) y = 0.03;
    } else {
      if (y < floorY) y = floorY;
      if (y < 0.02 && r2 < wallR * wallR) {
        const scaleOut = wallR / Math.max(1e-4, Math.sqrt(r2));
        x *= scaleOut;
        z *= scaleOut;
      }
    }

    if (boxCount > 0 && !(y >= 0.09 && x * x + z * z < this.envSafeRadiusSq)) {
      for (let b = 0; b < boxCount; b++) {
        const o = b * 7;
        const minX = boxes[o];
        if (x <= minX) continue;
        const maxX = boxes[o + 3];
        if (x >= maxX) continue;
        const minY = boxes[o + 1];
        if (y <= minY) continue;
        const maxY = boxes[o + 4];
        if (y >= maxY) continue;
        const minZ = boxes[o + 2];
        if (z <= minZ) continue;
        const maxZ = boxes[o + 5];
        if (z >= maxZ) continue;

        const allowBottom = boxes[o + 6] > 0.5;
        // Prefer faces on which the anchor/previous point stood outside so thin walls cannot be tunneled
        let anchorAxis = -1;
        let anchorBest = Infinity;
        if (ax <= minX + 1e-4 && x - minX < anchorBest) { anchorBest = x - minX; anchorAxis = 0; }
        if (ax >= maxX - 1e-4 && maxX - x < anchorBest) { anchorBest = maxX - x; anchorAxis = 1; }
        if (allowBottom && ay <= minY + 1e-4 && y - minY < anchorBest) { anchorBest = y - minY; anchorAxis = 2; }
        if (ay >= maxY - 1e-4 && maxY - y < anchorBest) { anchorBest = maxY - y; anchorAxis = 3; }
        if (az <= minZ + 1e-4 && z - minZ < anchorBest) { anchorBest = z - minZ; anchorAxis = 4; }
        if (az >= maxZ - 1e-4 && maxZ - z < anchorBest) { anchorBest = maxZ - z; anchorAxis = 5; }

        let axis = anchorAxis;
        if (axis < 0) {
          let best = x - minX;
          axis = 0;
          const dxHi = maxX - x;
          if (dxHi < best) { best = dxHi; axis = 1; }
          if (allowBottom) {
            const dyLo = y - minY;
            if (dyLo < best) { best = dyLo; axis = 2; }
          }
          const dyHi = maxY - y;
          if (dyHi < best) { best = dyHi; axis = 3; }
          const dzLo = z - minZ;
          if (dzLo < best) { best = dzLo; axis = 4; }
          const dzHi = maxZ - z;
          if (dzHi < best) { axis = 5; }
        }

        if (axis === 0) x = minX;
        else if (axis === 1) x = maxX;
        else if (axis === 2) y = minY;
        else if (axis === 3) y = maxY;
        else if (axis === 4) z = minZ;
        else z = maxZ;
      }
    }
    this._clampedX = x;
    this._clampedY = y;
    this._clampedZ = z;
  }

  // Options: maxSteps caps 60 Hz solver steps per call (no backlog catch-up);
  // sleepSpeed is the per-step peak vertex speed below which tissue may sleep;
  // rate scales relaxation speed and damping reduction to match rapid growth (e.g. 4x / 24x).
  relax(dt, accelerator, { maxSteps = 2, sleepSpeed = this.baseEdgeLength * 5e-5, rate = 1, stimulus = null } = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return false;
    if (stimulus) this.setEnvironmentStimulus(stimulus);
    const h = 1 / 60;
    const pace = rate > 1 ? Math.min(4.8, 1 + Math.log2(rate) * 0.85) : 1;
    this._relaxPace = pace;
    if (Math.abs(pace - (this._packedPace ?? 1)) > 0.25) {
      this._packedPace = pace;
      this.solveVersion = (this.solveVersion ?? 0) + 1;
    }
    let initializedPose = false;
    if (!this.reference) {
      const x = this.px.slice(), y = this.py.slice(), z = this.pz.slice();
      const old = this.previousReference;
      if (old) {
        // Vertex slots are append-only. Preserve existing tissue displacement
        // through a growth step and propagate local tip displacement to newly
        // divided daughter vertices so budding never snaps back or tears.
        const n = this.count;
        const dx = new Float32Array(n);
        const dy = new Float32Array(n);
        const dz = new Float32Array(n);
        const existing = Math.min(old.count, n);
        for (let i = 1; i < existing; i++) {
          const ox = this.prevPx[i] - old.x[i];
          const oy = this.prevPy[i] - old.y[i];
          const oz = this.prevPz[i] - old.z[i];
          dx[i] = ox;
          dy[i] = oy;
          dz[i] = oz;
          this.px[i] += ox;
          this.py[i] += oy;
          this.pz[i] += oz;
        }
        for (let i = existing; i < n; i++) {
          const start = this.adjOffsets[i];
          const end = this.adjOffsets[i + 1];
          let sx = 0, sy = 0, sz = 0, cnt = 0;
          for (let k = start; k < end; k++) {
            const nb = this.adjTargets[k];
            if (nb < i) {
              sx += dx[nb];
              sy += dy[nb];
              sz += dz[nb];
              cnt++;
            }
          }
          if (cnt > 0) {
            const inv = 1 / cnt;
            const ox = sx * inv;
            const oy = sy * inv;
            const oz = sz * inv;
            dx[i] = ox;
            dy[i] = oy;
            dz[i] = oz;
            this.px[i] += ox;
            this.py[i] += oy;
            this.pz[i] += oz;
            this.prevPx[i] += ox;
            this.prevPy[i] += oy;
            this.prevPz[i] += oz;
          }
        }
        this.previousReference = null;
        this._poseRevision++;
        initializedPose = true;
      }
      this.reference = {
        x, y, z, count: this.count,
        lastX: this.px.slice(), lastY: this.py.slice(), lastZ: this.pz.slice(),
      };
    }
    this.accumulator = (this.accumulator ?? 0) + Math.min(dt, .08);
    if (this.accumulator < h) return initializedPose;
    const pose = this.reference;
    // Settled tissue sleeps until growth, chemistry or architecture changes
    // its reference, rest lengths or colliders.
    this._sleepSpeedSq = sleepSpeed * sleepSpeed;
    if (this.sleeping) {
      if (this._sleepPose === pose && this._sleepVersion === this.solveVersion && !(this.muscleStimulus?.pulseAmp > 1e-4)) {
        this.accumulator = 0;
        return initializedPose;
      }
      this.wake();
    }
    if (accelerator?.advance(this)) return true;
    // Never catch up a backlog: slow frames would otherwise pay for more
    // solver steps exactly when the main thread is already behind.
    const { px, py, pz, turgor, woody, count } = this;
    const effMaxSteps = count > 600 ? 1 : Math.max(1, maxSteps);
    const budget = effMaxSteps * h;
    if (this.accumulator > budget) this.accumulator = budget;
    const { x: rx, y: ry, z: rz, lastX, lastY, lastZ } = pose;
    const invL2 = 1 / (this.baseEdgeLength * this.baseEdgeLength);
    const hh = h * h;
    const edgePasses = 2;
    const carry = pace > 1 ? Math.min(0.20, 0.16 + (pace - 1) * 0.011) : 0.16;
    const projStrength = pace > 1 ? Math.min(0.46, 0.32 + (pace - 1) * 0.038) : 0.32;
    while (this.accumulator >= h) {
      this.accumulator -= h;
      // Dissipate stored strain without injecting periodic forces. Turgid and
      // secondary-lignified woody tissues hold their reference skeleton more firmly.
      let speedSq = 0;
      for (let i = 1; i < count; i++) {
        const x = px[i], y = py[i], z = pz[i];
        const vx = x - lastX[i], vy = y - lastY[i], vz = z - lastZ[i];
        const v2 = vx * vx + vy * vy + vz * vz;
        if (v2 > speedSq) speedSq = v2;
        const ox = rx[i] - x, oy = ry[i] - y, oz = rz[i] - z;
        // Strain stiffening keeps the live pose near the growth pose without freezing it.
        const strainSq = (ox * ox + oy * oy + oz * oz) * invL2;
        const wood = woody ? woody[i] : 0;
        const spring = (.18 + .35 * turgor[i] + .85 * wood + .75 * strainSq) * hh * pace;
        px[i] = x + carry * vx + spring * ox;
        py[i] = y + carry * vy + spring * oy;
        pz[i] = z + carry * vz + spring * oz;
        lastX[i] = x;
        lastY[i] = y;
        lastZ[i] = z;
      }
      // Ongoing tropism/gravity settle + gentle hydrostatic turgor pressure balanced against the restoring spring.
      this.applyTropism(this.baseEdgeLength * hh * 13 * pace);
      this._applyTurgorInflation(this.baseEdgeLength * hh * TURGOR_RELAX_INFLATE * Math.min(2.2, pace));
      if (this.muscleStimulus.pulseAmp > 1e-4) {
        this.muscleStimulus.pulsePhase += h * this.muscleStimulus.pulseFreq * Math.PI * 2;
      }
      // Run both separation (Verlet-cached) and dihedral bending every step at 1x scale
      // so contact and hinge forces never ping-pong across even/odd frames.
      this.projectConstraints(.16, true, projStrength, edgePasses, 1, true, 1, 1, true);
      this._trackMotion(speedSq, 1);
      this._carryUnfoldStart(lastX, lastY, lastZ);
    }
    this._poseRevision++;
    return true;
  }

  // Per-step peak vertex speed (squared). Sustained sub-threshold motion is
  // invisible creep, so the solver stops until something changes.
  _trackMotion(speedSq, steps) {
    if (this.muscleStimulus?.pulseAmp > 1e-4) {
      this._calmSteps = 0;
      return;
    }
    if (speedSq < (this._sleepSpeedSq ?? 0)) {
      this._calmSteps = (this._calmSteps ?? 0) + steps;
      if (this._calmSteps >= 45) {
        this.sleeping = true;
        this._sleepPose = this.reference;
        this._sleepVersion = this.solveVersion;
      }
    } else {
      this._calmSteps = 0;
    }
  }

  // The view draws prev + t * (live - prev). Shifting prev by each live
  // relaxation step keeps (prev - live) equal to the growth offset, so live
  // relaxation is shown at full speed and only the growth change itself is
  // interpolated: no per-season ramp or pause in the visible motion.
  _carryUnfoldStart(fromX, fromY, fromZ) {
    const { px, py, pz, prevPx, prevPy, prevPz, count } = this;
    for (let i = 1; i < count; i++) {
      prevPx[i] += px[i] - fromX[i];
      prevPy[i] += py[i] - fromY[i];
      prevPz[i] += pz[i] - fromZ[i];
    }
  }

  wake() {
    this.sleeping = false;
    this._calmSteps = 0;
  }

  hasVertex(id) {
    return id >= 0 && id < this._idToIdx.length && this._idToIdx[id] >= 0;
  }

  getVertexPosition(id) {
    const idx = id >= 0 && id < this._idToIdx.length ? this._idToIdx[id] : -1;
    if (idx < 0) return { x: 0, y: 0.2, z: 0 };
    return { x: this.px[idx], y: this.py[idx], z: this.pz[idx] };
  }

  // Seed the daughter from the actual parent centroid and surface normal.
  seedNewVertex(newId, parents = [], extrudeOutward = 0.42, tropismBias = 0.2) {
    if (this.hasVertex(newId)) return;
    const idx = this.count++;
    this._ensureCapacity(this.count);
    this._setIdIndex(newId, idx);
    this.indexToId[idx] = newId;

    let cx = 0;
    let cy = 0;
    let cz = 0;
    let validParents = 0;

    const idToIdx = this._idToIdx;
    for (const pid of parents) {
      const pIdx = pid >= 0 && pid < idToIdx.length ? idToIdx[pid] : -1;
      if (pIdx >= 0) {
        cx += this.px[pIdx];
        cy += this.py[pIdx];
        cz += this.pz[pIdx];
        validParents++;
      }
    }

    if (validParents > 0) {
      cx /= validParents;
      cy /= validParents;
      cz /= validParents;
    }

    // Start interpolation at the parent tissue centroid so budding looks smooth and organic
    this.prevPx[idx] = cx;
    this.prevPy[idx] = cy;
    this.prevPz[idx] = cz;

    // Outward triangle normal + golden-angle phyllotaxis spiral + tropism bias
    let outX = cx;
    let outY = 0.4 + tropismBias * 0.5;
    let outZ = cz;
    if (parents.length >= 3) {
      const i0 = parents[0] >= 0 && parents[0] < idToIdx.length ? idToIdx[parents[0]] : -1;
      const i1 = parents[1] >= 0 && parents[1] < idToIdx.length ? idToIdx[parents[1]] : -1;
      const i2 = parents[2] >= 0 && parents[2] < idToIdx.length ? idToIdx[parents[2]] : -1;
      if (i0 >= 0 && i1 >= 0 && i2 >= 0) {
        const ax = this.px[i1] - this.px[i0];
        const ay = this.py[i1] - this.py[i0];
        const az = this.pz[i1] - this.pz[i0];
        const bx = this.px[i2] - this.px[i0];
        const by = this.py[i2] - this.py[i0];
        const bz = this.pz[i2] - this.pz[i0];
        outX = ay * bz - az * by;
        outY = az * bx - ax * bz;
        outZ = ax * by - ay * bx;
      }
    }

    // Keep the oriented local face normal as the emergence direction so shoots
    // branch naturally along their meristem axis instead of collapsing into a blob.
    const normalLength = Math.sqrt(outX * outX + outY * outY + outZ * outZ) || 1;
    outY += tropismBias * normalLength * 0.65;

    const norm = Math.sqrt(outX * outX + outY * outY + outZ * outZ) || 1;
    const step = this.baseEdgeLength * extrudeOutward;
    this._clampPointToEnvironment(
      cx + (outX / norm) * step,
      cy + (outY / norm) * step,
      cz + (outZ / norm) * step,
      cx,
      cy,
      cz,
    );
    this.px[idx] = this._clampedX;
    this.py[idx] = this._clampedY;
    this.pz[idx] = this._clampedZ;
    this.invMass[idx] = newId === 0 ? 0 : 1;
    this.tropism[idx] = tropismBias;
    this.turgor[idx] = 0.75;
    this.woody[idx] = 0;
    this.muscleGain[idx] = 0;
    this.musclePhase[idx] = 0;
  }

  // Edge split (a -> b shared by oriented faces (a, b, c) and (b, a, d)): the
  // daughter starts ON the split edge, bulged slightly along the mean outward
  // normal, instead of being thrown off in a world-origin direction.
  seedEdgeVertex(newId, a, b, c, d, tropismBias = 0.2, bulge = 0.12) {
    if (this.hasVertex(newId)) return;
    const ia = this._idToIdx[a], ib = this._idToIdx[b];
    if (!(ia >= 0 && ib >= 0)) return this.seedNewVertex(newId, [a, b, c, d].filter(v => this.hasVertex(v)), 0.2, tropismBias);
    const ic = this.hasVertex(c) ? this._idToIdx[c] : -1;
    const id = this.hasVertex(d) ? this._idToIdx[d] : -1;
    const idx = this.count++;
    this._ensureCapacity(this.count);
    this._setIdIndex(newId, idx);
    this.indexToId[idx] = newId;
    const { px, py, pz } = this;
    const mx = (px[ia] + px[ib]) * .5, my = (py[ia] + py[ib]) * .5, mz = (pz[ia] + pz[ib]) * .5;
    const ex = px[ib] - px[ia], ey = py[ib] - py[ia], ez = pz[ib] - pz[ia];
    let nx = 0, ny = 0, nz = 0;
    if (ic >= 0) {
      const vx = px[ic] - px[ia], vy = py[ic] - py[ia], vz = pz[ic] - pz[ia];
      nx += ey * vz - ez * vy; ny += ez * vx - ex * vz; nz += ex * vy - ey * vx;
    }
    if (id >= 0) {
      const vx = px[id] - px[ia], vy = py[id] - py[ia], vz = pz[id] - pz[ia];
      nx += vy * ez - vz * ey; ny += vz * ex - vx * ez; nz += vx * ey - vy * ex;
    }
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const step = nl > 1e-9 ? this.baseEdgeLength * bulge / nl : 0;
    this.prevPx[idx] = mx; this.prevPy[idx] = my; this.prevPz[idx] = mz;
    this._clampPointToEnvironment(mx + nx * step, my + ny * step, mz + nz * step, mx, my, mz);
    px[idx] = this._clampedX; py[idx] = this._clampedY; pz[idx] = this._clampedZ;
    this.invMass[idx] = 1;
    this.tropism[idx] = tropismBias;
    this.turgor[idx] = 0.75;
    this.woody[idx] = 0;
    this.muscleGain[idx] = 0;
    this.musclePhase[idx] = 0;
  }

  // Vertex without a position (e.g. topology arriving before seeding): place
  // it above its one-ring centroid along the oriented ring normal.
  _seedFromRing(v, hypergraph) {
    const ring = [];
    let cx = 0, cy = 0, cz = 0, k = 0;
    const hv = hypergraph.heVert;
    for (const fi of hypergraph.getIncidentFaceIndices(v)) {
      const b = fi * 3;
      const f0 = hv ? hv[b] : hypergraph.faces[fi][0];
      const f1 = hv ? hv[b + 1] : hypergraph.faces[fi][1];
      const f2 = hv ? hv[b + 2] : hypergraph.faces[fi][2];
      const p = f0 === v ? f1 : f1 === v ? f2 : f0;
      const q = f0 === v ? f2 : f1 === v ? f0 : f1;
      if (!this.hasVertex(p) || !this.hasVertex(q)) continue;
      ring.push([this._idToIdx[p], this._idToIdx[q]]);
    }
    const nbrs = hypergraph.getNeighbors(v).filter(n => this.hasVertex(n));
    if (!ring.length) return this.seedNewVertex(v, nbrs, 0.35);
    for (const n of nbrs) { const i = this._idToIdx[n]; cx += this.px[i]; cy += this.py[i]; cz += this.pz[i]; k++; }
    cx /= k; cy /= k; cz /= k;
    let nx = 0, ny = 0, nz = 0;
    for (const [i, j] of ring) {
      const ax = this.px[i] - cx, ay = this.py[i] - cy, az = this.pz[i] - cz;
      const bx = this.px[j] - cx, by = this.py[j] - cy, bz = this.pz[j] - cz;
      nx += ay * bz - az * by; ny += az * bx - ax * bz; nz += ax * by - ay * bx;
    }
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const idx = this.count++;
    this._ensureCapacity(this.count);
    this._setIdIndex(v, idx);
    this.indexToId[idx] = v;
    const step = nl > 1e-9 ? this.baseEdgeLength * 0.2 / nl : 0;
    this.prevPx[idx] = cx; this.prevPy[idx] = cy; this.prevPz[idx] = cz;
    this._clampPointToEnvironment(cx + nx * step, cy + ny * step, cz + nz * step, cx, cy, cz);
    this.px[idx] = this._clampedX; this.py[idx] = this._clampedY; this.pz[idx] = this._clampedZ;
    this.invMass[idx] = v === 0 ? 0 : 1;
    this.tropism[idx] = 0.2;
    this.turgor[idx] = 0.75;
    this.woody[idx] = 0;
    this.muscleGain[idx] = 0;
    this.musclePhase[idx] = 0;
  }

  seedPatchVertex(id, face, corner, morph) {
    this.seedNewVertex(id, face, morph.edgeScale * morph.anisotropy, morph.tropism);
    const i = this._idToIdx[id];
    const parent = this._idToIdx[face[corner]];
    const pxParent = this.px[parent];
    const pyParent = this.py[parent];
    const pzParent = this.pz[parent];
    const nx = this.px[i] + (pxParent - this.prevPx[i]) / morph.anisotropy;
    const ny = this.py[i] + (pyParent - this.prevPy[i]) / morph.anisotropy;
    const nz = this.pz[i] + (pzParent - this.prevPz[i]) / morph.anisotropy;
    this._clampPointToEnvironment(nx, ny, nz, pxParent, pyParent, pzParent);
    this.px[i] = this._clampedX;
    this.prevPx[i] = pxParent;
    this.py[i] = this._clampedY;
    this.prevPy[i] = pyParent;
    this.pz[i] = this._clampedZ;
    this.prevPz[i] = pzParent;
  }

  seedSplitVertex(newId, parentId, pivotA, pivotB, wNeighbors = [], tropismBias = 0.2, extrude = 0.08) {
    // True tangent-plane cytokinesis: place daughter `newId` toward its half-ring arc
    // and gently recoil `parentId` opposite across the (pivotA, pivotB) cleavage plane
    // so both sealing triangles start flat and outward-oriented with zero fold/crease!
    const wArc = wNeighbors.filter((id) => id !== parentId && id !== pivotA && id !== pivotB);
    const anchor = wArc.length >= 2 ? [parentId, ...wArc] : (wNeighbors.length >= 3 ? wNeighbors : [parentId, pivotA, pivotB]);
    this.seedNewVertex(newId, anchor, extrude, tropismBias);
    const i = this._idToIdx[newId];
    const p = this._idToIdx[parentId];
    if (i >= 0 && p >= 0) {
      const pxP = this.px[p], pyP = this.py[p], pzP = this.pz[p];
      this.prevPx[i] = pxP;
      this.prevPy[i] = pyP;
      this.prevPz[i] = pzP;

      // Compute tangent vector from parent toward w's arc interior
      let ax = 0, ay = 0, az = 0, cnt = 0;
      for (const nbId of wArc) {
        const nbIdx = this._idToIdx[nbId];
        if (nbIdx >= 0) {
          ax += this.px[nbIdx] - pxP;
          ay += this.py[nbIdx] - pyP;
          az += this.pz[nbIdx] - pzP;
          cnt++;
        }
      }
      if (cnt > 0) {
        const len = Math.hypot(ax, ay, az);
        if (len > 1e-5) {
          const step = this.baseEdgeLength * 0.28 / len;
          this._clampPointToEnvironment(pxP + ax * step, pyP + ay * step, pzP + az * step, pxP, pyP, pzP);
          this.px[i] = this._clampedX;
          this.py[i] = this._clampedY;
          this.pz[i] = this._clampedZ;
          if (parentId > 3) {
            const pStep = step * 0.55;
            this._clampPointToEnvironment(pxP - ax * pStep, pyP - ay * pStep, pzP - az * pStep, pxP, pyP, pzP);
            this.px[p] = this._clampedX;
            this.py[p] = this._clampedY;
            this.pz[p] = this._clampedZ;
          }
        }
      }
    }
  }

  /**
   * Swap-removes a resorbed/collapsed non-root vertex slot while preserving live
   * and reference displacements for all surviving vertices. Returns removed slot index or -1.
   */
  removeVertex(id) {
    if (!(id > 3) || id >= this._idToIdx.length) return -1;
    const idx = this._idToIdx[id];
    if (idx < 4 || idx >= this.count) return -1;

    const last = this.count - 1;
    if (idx !== last) {
      this.px[idx] = this.px[last];
      this.py[idx] = this.py[last];
      this.pz[idx] = this.pz[last];
      this.prevPx[idx] = this.prevPx[last];
      this.prevPy[idx] = this.prevPy[last];
      this.prevPz[idx] = this.prevPz[last];
      this.invMass[idx] = this.invMass[last];
      this.tropism[idx] = this.tropism[last];
      this.turgor[idx] = this.turgor[last];
      this.woody[idx] = this.woody[last];
      this.muscleGain[idx] = this.muscleGain[last];
      this.musclePhase[idx] = this.musclePhase[last];

      if (this.reference) {
        const ref = this.reference;
        ref.x[idx] = ref.x[last];
        ref.y[idx] = ref.y[last];
        ref.z[idx] = ref.z[last];
        if (ref.lastX) {
          ref.lastX[idx] = ref.lastX[last];
          ref.lastY[idx] = ref.lastY[last];
          ref.lastZ[idx] = ref.lastZ[last];
        }
      }
      if (this.previousReference) {
        const old = this.previousReference;
        if (last < old.count) {
          old.x[idx] = old.x[last];
          old.y[idx] = old.y[last];
          old.z[idx] = old.z[last];
        } else if (idx < old.count) {
          old.x[idx] = this.prevPx[idx];
          old.y[idx] = this.prevPy[idx];
          old.z[idx] = this.prevPz[idx];
        }
      }

      const movedId = this.indexToId[last];
      this.indexToId[idx] = movedId;
      this._setIdIndex(movedId, idx);
    }

    if (this.previousReference && last < this.previousReference.count) {
      this.previousReference.count = Math.min(this.previousReference.count - 1, last);
    }
    if (this.reference) {
      this.reference.count = last;
    }

    this.indexToId.length = last;
    this.idToIndex.delete(id);
    this._idToIdx[id] = -1;
    this.count = last;
    this._cellsByIndex.length = last;
    this._syncedRevision = -1;
    this._pairTopology = -1;
    this._poseRevision++;
    this.wake();
    return idx;
  }

  /**
   * Synchronizes SoA constraint arrays with hypergraph topology & cell morphogenesis.
   */
  syncFromFlower(hypergraph, cellsById, cellArray = null) {
    this.solveVersion = (this.solveVersion ?? 0) + 1;
    for (let i = this.count - 1; i >= 4; i--) {
      const id = this.indexToId[i];
      if (!hypergraph.vertexSet.has(id)) this.removeVertex(id);
    }
    if (this.count !== hypergraph.vertexSet.size) {
      for (const v of hypergraph.vertexSet) {
        if (!this.hasVertex(v)) this._seedFromRing(v, hypergraph);
      }
    }

    const n = this.count;
    this._cellsByIndex.length = n;
    for (let i = 0; i < n; i++) {
      const id = this.indexToId[i];
      const cell = cellArray ? (cellArray[id] || cellsById.get(id)) : cellsById.get(id);
      this._cellsByIndex[i] = cell;
      // Anchor root vertex 0 firmly; derive tissue inertia & flexural woodiness from secondary lignification.
      const wallMass = cell ? cell.structuralMass : 0.3;
      const lignMass = cell ? (cell.lignification ?? wallMass) : 0.3;
      const wWood = lignMass > 0.38 ? clamp((lignMass - 0.38) * 1.62, 0, 1) : 0;
      this.woody[i] = wWood;
      this.invMass[i] = id === 0
        ? 0
        : id <= 3
          ? 0.42 / (1 + wWood * wWood * 10.0)
          : 1 / (0.85 + wallMass * 0.85 + lignMass * 1.15 + wWood * wWood * 14.0);
      this.tropism[i] = cell ? cell.morphogenesis.tropism : 0.2;
      const cellTurgor = cell ? clamp(cell.turgor * 0.55 + cell.energy * 0.45, 0.2, 1.0) : 0.7;
      this.turgor[i] = cellTurgor;
      // Algovivo-inspired contractile motor traits mapped from genes + chemistry:
      // unlignified flex × turgor/ATP fuel × genetic polarPump/curvature/photoreceptor gain.
      if (cell && id > 0) {
        const flex = (1 - wWood) * (1 - wWood);
        const fuel = cellTurgor * (0.25 + 0.75 * cell.energy);
        const polar = cell.polarPump || 0;
        const curv = cell.morphogenesis ? (cell.morphogenesis.curvature || 0) : 0;
        const chromo = cell._photoChromoNorm || 0;
        const geneMotor = clamp(Math.abs(polar) * 0.65 + Math.abs(curv) * 0.35 + chromo * 0.35, 0, 1);
        this.muscleGain[i] = flex * fuel * geneMotor;
        const epi1 = cell.epigenetic ? cell.epigenetic[1] : 0;
        this.musclePhase[i] = clamp(polar * 0.6 + epi1 * 0.4, -1, 1);
      } else {
        this.muscleGain[i] = 0;
        this.musclePhase[i] = 0;
      }
    }

    const L = this.baseEdgeLength;

    const topologyChanged = this._syncedRevision !== hypergraph.topologyRevision;
    if (topologyChanged) {
      const heVert = hypergraph.heVert;
      const heTwin = hypergraph.heTwin;
      const faces = heVert ? null : hypergraph.faces;
      const fCount = heVert ? hypergraph.faceCount : faces.length;
      const maxEdges = fCount * 3;
      if (this.edgeA.length < maxEdges) {
        let cap = Math.max(64, this.edgeA.length || 64);
        while (cap < maxEdges) cap *= 2;
        this.edgeA = new Uint16Array(cap);
        this.edgeB = new Uint16Array(cap);
        this.edgeRest = new Float32Array(cap);
        this.edgeWA = new Float32Array(cap);
        this.edgeWB = new Float32Array(cap);
      } else if (!this.edgeWA || this.edgeWA.length < this.edgeA.length) {
        this.edgeWA = new Float32Array(this.edgeA.length);
        this.edgeWB = new Float32Array(this.edgeA.length);
      }
      if (!this.hingeA || this.hingeA.length < maxEdges) {
        let cap = Math.max(64, this.hingeA?.length || 64);
        while (cap < maxEdges) cap *= 2;
        this.hingeA = new Uint16Array(cap);
        this.hingeB = new Uint16Array(cap);
        this.hingeC = new Uint16Array(cap);
        this.hingeD = new Uint16Array(cap);
        this.hingeE0 = new Uint32Array(cap);
        this.hingeE1 = new Uint32Array(cap);
        this.hingeE2 = new Uint32Array(cap);
        this.hingeE3 = new Uint32Array(cap);
        this.hingeE4 = new Uint32Array(cap);
        this.hingeRest = new Float32Array(cap);
        this.hingeTheta = new Float32Array(cap);
      }
      const tmpEA = this.edgeA;
      const tmpEB = this.edgeB;
      const tmpHA = this.hingeA;
      const tmpHB = this.hingeB;
      const tmpHC = this.hingeC;
      const tmpHD = this.hingeD;
      const tmpHE0 = this.hingeE0;
      let eCount = 0;
      let hCount = 0;

      this.faceCount = fCount;
      const neededFaceIdx = fCount * 3;
      if (!this._faceIndicesBuf || this._faceIndicesBuf.length < neededFaceIdx) {
        let cap = Math.max(192, this._faceIndicesBuf?.length || 192);
        while (cap < neededFaceIdx) cap *= 2;
        this._faceIndicesBuf = new Uint16Array(cap);
      }
      this.faceIndices = this._faceIndicesBuf.subarray(0, neededFaceIdx);

      const idToIdx = this._idToIdx;
      const faceIndices = this.faceIndices;
      if (heVert && heTwin) {
        for (let f1Idx = 0; f1Idx < fCount; f1Idx++) {
          const fBase = f1Idx * 3;
          const v0 = heVert[fBase];
          const v1 = heVert[fBase + 1];
          const v2 = heVert[fBase + 2];
          const i0 = idToIdx[v0];
          const i1 = idToIdx[v1];
          const i2 = idToIdx[v2];
          faceIndices[fBase] = i0;
          faceIndices[fBase + 1] = i1;
          faceIndices[fBase + 2] = i2;

          for (let k = 0; k < 3; k++) {
            const a = k === 0 ? v0 : k === 1 ? v1 : v2;
            const b = k === 0 ? v1 : k === 1 ? v2 : v0;
            const twin = heTwin[fBase + k];
            if (a > b && twin >= 0) continue;
            const ia = k === 0 ? i0 : k === 1 ? i1 : i2;
            const ib = k === 0 ? i1 : k === 1 ? i2 : i0;
            const edgeIdx = eCount++;
            tmpEA[edgeIdx] = ia;
            tmpEB[edgeIdx] = ib;
            if (twin >= 0) {
              const oppIdx = (twin / 3) | 0;
              if (oppIdx !== f1Idx) {
                const ic = k === 0 ? i2 : k === 1 ? i0 : i1;
                const c = k === 0 ? v2 : k === 1 ? v0 : v1;
                const prevTwin = twin % 3 === 0 ? twin + 2 : twin - 1;
                const d = heVert[prevTwin];
                if (c !== d) {
                  tmpHA[hCount] = ia;
                  tmpHB[hCount] = ib;
                  tmpHC[hCount] = ic;
                  tmpHD[hCount] = idToIdx[d];
                  tmpHE0[hCount] = edgeIdx;
                  hCount++;
                }
              }
            }
          }
        }
      } else {
        const halfEdges = hypergraph.halfEdgeToFace;
        for (let f1Idx = 0; f1Idx < fCount; f1Idx++) {
          const f1 = faces[f1Idx];
          const v0 = f1[0], v1 = f1[1], v2 = f1[2];
          const i0 = idToIdx[v0], i1 = idToIdx[v1], i2 = idToIdx[v2];
          const fBase = f1Idx * 3;
          faceIndices[fBase] = i0;
          faceIndices[fBase + 1] = i1;
          faceIndices[fBase + 2] = i2;
          for (let k = 0; k < 3; k++) {
            const a = k === 0 ? v0 : k === 1 ? v1 : v2;
            const b = k === 0 ? v1 : k === 1 ? v2 : v0;
            const m = halfEdges.get(b * 65536 + a);
            const oppIdx = m === undefined ? -1 : m;
            if (a > b && oppIdx >= 0) continue;
            const ia = k === 0 ? i0 : k === 1 ? i1 : i2;
            const ib = k === 0 ? i1 : k === 1 ? i2 : i0;
            const edgeIdx = eCount++;
            tmpEA[edgeIdx] = ia;
            tmpEB[edgeIdx] = ib;
            if (oppIdx >= 0 && oppIdx !== f1Idx) {
              const ic = k === 0 ? i2 : k === 1 ? i0 : i1;
              const c = k === 0 ? v2 : k === 1 ? v0 : v1;
              const f2 = faces[oppIdx];
              const d = f2[0] !== a && f2[0] !== b ? f2[0] : f2[1] !== a && f2[1] !== b ? f2[1] : f2[2];
              if (c !== d) {
                tmpHA[hCount] = ia;
                tmpHB[hCount] = ib;
                tmpHC[hCount] = ic;
                tmpHD[hCount] = idToIdx[d];
                tmpHE0[hCount] = edgeIdx;
                hCount++;
              }
            }
          }
        }
      }

      this.edgeCount = eCount;
      this.hingeCount = hCount;

      // Build compact CSR vertex adjacency for O(degree) contact exclusion and edge length lookup
      this._adjacentEdgeCount = eCount;
      if (this.adjOffsets.length < n + 1) {
        this.adjOffsets = new Uint32Array(Math.max(n + 1, this.capacity + 1));
      } else {
        this.adjOffsets.fill(0, 0, n + 1);
      }
      for (let e = 0; e < eCount; e++) {
        this.adjOffsets[this.edgeA[e] + 1]++;
        this.adjOffsets[this.edgeB[e] + 1]++;
      }
      for (let i = 0; i < n; i++) {
        this.adjOffsets[i + 1] += this.adjOffsets[i];
      }
      const totalLinks = eCount * 2;
      if (this.adjTargets.length < totalLinks) {
        let cap = Math.max(128, this.adjTargets.length || 128);
        while (cap < totalLinks) cap *= 2;
        this.adjTargets = new Uint16Array(cap);
        this.adjEdges = new Uint32Array(cap);
      }
      if (!this._adjCursor || this._adjCursor.length < n) {
        this._adjCursor = new Uint32Array(this.capacity);
      }
      const cursor = this._adjCursor;
      cursor.set(this.adjOffsets.subarray(0, n));
      for (let e = 0; e < eCount; e++) {
        const ia = this.edgeA[e];
        const ib = this.edgeB[e];
        const ca = cursor[ia]++;
        this.adjTargets[ca] = ib;
        this.adjEdges[ca] = e;
        const cb = cursor[ib]++;
        this.adjTargets[cb] = ia;
        this.adjEdges[cb] = e;
      }

      this._hingeEdgesResolvedRev = -1;
      this._faceEdgesResolvedRev = -1;
      this._syncedRevision = hypergraph.topologyRevision;
    }

    // Cell-local polarity difference across each edge defines local bond anisotropy
    // without any global root-distance BFS.
    const cellsByIdx = this._cellsByIndex;
    const turgor = this.turgor;
    const edgeA = this.edgeA;
    const edgeB = this.edgeB;
    const edgeRest = this.edgeRest;
    const edgeWA = this.edgeWA;
    const edgeWB = this.edgeWB;
    const invMass = this.invMass;
    const edgeCount = this.edgeCount;
    for (let e = 0; e < edgeCount; e++) {
      const ia = edgeA[e];
      const ib = edgeB[e];
      const cA = cellsByIdx[ia];
      const cB = cellsByIdx[ib];
      const scaleA = cA ? cA.morphogenesis.edgeScale : 1.0;
      const scaleB = cB ? cB.morphogenesis.edgeScale : 1.0;
      const polA = cA ? (cA.epigenetic[0] + cA.polarPump * 0.55) : 0;
      const polB = cB ? (cB.epigenetic[0] + cB.polarPump * 0.55) : 0;
      const polarBlend = clamp01(Math.abs(polA - polB) * 1.5);
      const ratio = ((cA ? cA.morphogenesis.anisotropy : 1) + (cB ? cB.morphogenesis.anisotropy : 1)) * 0.5;
      const anisoFactor = (1 / ratio) * (1 - polarBlend) + ratio * polarBlend;
      const swelling = 0.65 + 0.175 * (turgor[ia] + turgor[ib]);
      edgeRest[e] = L * swelling * (scaleA + scaleB) * 0.5 * anisoFactor;
      const wA = invMass[ia];
      const wB = invMass[ib];
      const wSum = wA + wB;
      if (wSum > 0) {
        const invW = 1 / wSum;
        edgeWA[e] = wA * invW;
        edgeWB[e] = wB * invW;
      } else {
        edgeWA[e] = 0;
        edgeWB[e] = 0;
      }
    }

    // 2. Signed rest dihedral for CPU bending; cross-hinge flatSpan (hingeRest) is computed lazily for WebGPU
    const hingeC = this.hingeC;
    const hingeD = this.hingeD;
    if (!this.hingeTheta || this.hingeTheta.length < this.hingeCount) this.hingeTheta = new Float32Array(this.hingeCount);
    const hingeTheta = this.hingeTheta;
    for (let h = 0; h < this.hingeCount; h++) {
      const cC = cellsByIdx[hingeC[h]];
      const cD = cellsByIdx[hingeD[h]];
      const curve = cC && cD ? (cC.morphogenesis.curvature + cD.morphogenesis.curvature) * 0.5 : 0;
      hingeTheta[h] = HINGE_BASE_ANGLE + curve * HINGE_CURVE_GAIN;
    }
    this._hingeRestDirty = true;
    this._syncFaceRestFrames();
  }

  // Precomputes per-face 2D rest material inverse Dm^-1 (b00, b01, b11) and 2*A0
  // from edgeRest so Neo-Hookean area & shear projection is O(1) per triangle.
  _syncFaceRestFrames() {
    const fCount = this.faceCount;
    if (fCount <= 0) return;
    if (!this.faceE0 || this.faceE0.length < fCount) {
      let cap = Math.max(64, this.faceE0?.length || 64);
      while (cap < fCount) cap *= 2;
      this.faceE0 = new Uint32Array(cap);
      this.faceE1 = new Uint32Array(cap);
      this.faceE2 = new Uint32Array(cap);
      this.faceRestArea2 = new Float32Array(cap);
      this.faceB00 = new Float32Array(cap);
      this.faceB01 = new Float32Array(cap);
      this.faceB11 = new Float32Array(cap);
    }
    const faceIndices = this.faceIndices;
    const faceE0 = this.faceE0;
    const faceE1 = this.faceE1;
    const faceE2 = this.faceE2;
    if (this._faceEdgesResolvedRev !== this._syncedRevision) {
      for (let f = 0; f < fCount; f++) {
        const b = f * 3;
        const i0 = faceIndices[b], i1 = faceIndices[b + 1], i2 = faceIndices[b + 2];
        faceE0[f] = this._findEdgeIndex(i0, i1);
        faceE1[f] = this._findEdgeIndex(i0, i2);
        faceE2[f] = this._findEdgeIndex(i1, i2);
      }
      this._faceEdgesResolvedRev = this._syncedRevision;
    }
    const L = this.baseEdgeLength;
    const minLen = L * 0.2;
    const edgeRest = this.edgeRest;
    const edgeCount = this.edgeCount;
    const restArea2 = this.faceRestArea2;
    const b00Arr = this.faceB00;
    const b01Arr = this.faceB01;
    const b11Arr = this.faceB11;
    for (let f = 0; f < fCount; f++) {
      const e0 = faceE0[f], e1 = faceE1[f], e2 = faceE2[f];
      const a = Math.max(minLen, e0 < edgeCount ? edgeRest[e0] : L);
      const b = Math.max(minLen, e1 < edgeCount ? edgeRest[e1] : L);
      const c = Math.max(minLen, e2 < edgeCount ? edgeRest[e2] : L);
      // Clamp rest angle cosine to [-0.92, 0.92] so every rest triangle is strictly well-conditioned
      const cos0 = clamp((a * a + b * b - c * c) / (2 * a * b), -0.92, 0.92);
      const u2 = b * cos0;
      const v2 = b * Math.sqrt(1 - cos0 * cos0);
      const area2 = a * v2;
      restArea2[f] = area2;
      b00Arr[f] = 1 / a;
      b01Arr[f] = -u2 / area2;
      b11Arr[f] = 1 / v2;
    }
  }

  ensureHingeRest() {
    if (!this._hingeRestDirty) return;
    if (this._hingeEdgesResolvedRev !== this._syncedRevision) {
      const tmpHA = this.hingeA, tmpHB = this.hingeB, tmpHC = this.hingeC, tmpHD = this.hingeD;
      const tmpHE1 = this.hingeE1, tmpHE2 = this.hingeE2, tmpHE3 = this.hingeE3, tmpHE4 = this.hingeE4;
      for (let h = 0; h < this.hingeCount; h++) {
        const a = tmpHA[h], b = tmpHB[h], c = tmpHC[h], d = tmpHD[h];
        tmpHE1[h] = this._findEdgeIndex(a, c);
        tmpHE2[h] = this._findEdgeIndex(b, c);
        tmpHE3[h] = this._findEdgeIndex(a, d);
        tmpHE4[h] = this._findEdgeIndex(b, d);
      }
      this._hingeEdgesResolvedRev = this._syncedRevision;
    }
    const L = this.baseEdgeLength;
    const minBase = L * 0.2;
    const cellsByIdx = this._cellsByIndex;
    const edgeRest = this.edgeRest;
    const edgeCount = this.edgeCount;
    const hingeC = this.hingeC;
    const hingeD = this.hingeD;
    const hingeE0 = this.hingeE0;
    const hingeE1 = this.hingeE1;
    const hingeE2 = this.hingeE2;
    const hingeE3 = this.hingeE3;
    const hingeE4 = this.hingeE4;
    const hingeRest = this.hingeRest;
    for (let h = 0; h < this.hingeCount; h++) {
      const e0 = hingeE0[h];
      const e1 = hingeE1[h];
      const e2 = hingeE2[h];
      const e3 = hingeE3[h];
      const e4 = hingeE4[h];
      const base = Math.max(minBase, e0 < edgeCount ? edgeRest[e0] : L);
      const ac = e1 < edgeCount ? edgeRest[e1] : L;
      const bc = e2 < edgeCount ? edgeRest[e2] : L;
      const ad = e3 < edgeCount ? edgeRest[e3] : L;
      const bd = e4 < edgeCount ? edgeRest[e4] : L;

      const inv2Base = 0.5 / base;
      const alongC = (base * base + ac * ac - bc * bc) * inv2Base;
      const alongD = (base * base + ad * ad - bd * bd) * inv2Base;
      const hC = Math.sqrt(Math.max(0, ac * ac - alongC * alongC));
      const hD = Math.sqrt(Math.max(0, ad * ad - alongD * alongD));
      const dAlong = alongC - alongD;
      const cC = cellsByIdx[hingeC[h]];
      const cD = cellsByIdx[hingeD[h]];
      // Exact 3D cross-hinge chord at rest dihedral theta0 (matching CPU hingeTheta
      // so WebGPU >= 512v canopies hold smooth curvature instead of accordion-creasing).
      const theta0 = this.hingeTheta
        ? this.hingeTheta[h]
        : HINGE_BASE_ANGLE + (cC && cD ? (cC.morphogenesis.curvature + cD.morphogenesis.curvature) * 0.5 : 0) * HINGE_CURVE_GAIN;
      const chordSq = dAlong * dAlong + hC * hC + hD * hD + 2 * hC * hD * Math.cos(theta0);
      hingeRest[h] = Math.sqrt(Math.max(minBase * minBase, chordSq));
    }
    this._hingeRestDirty = false;
  }

  // Hydrostatic internal turgor pressure across the closed orientable 2-manifold.
  // For each outward triangle (i0, i1, i2), dV/dp_k = (1/6) ((p1 - p0) x (p2 - p0)).
  // Jacobi accumulation preserves Gauss's divergence theorem (zero parasitic drift for
  // uniform pressure) while volumetrically inflating closed tubes, hoods, pitchers,
  // and lobes and popping inward buckles outward before edge projection.
  _applyTurgorInflation(pressureScale) {
    const fCount = this.faceCount;
    const n = this.count;
    if (fCount <= 0 || n <= 1 || !(pressureScale > 0)) return;
    if (!this._infX || this._infX.length < n) {
      const cap = Math.max(n, this.capacity || 64);
      this._infX = new Float32Array(cap);
      this._infY = new Float32Array(cap);
      this._infZ = new Float32Array(cap);
    }
    const infX = this._infX;
    const infY = this._infY;
    const infZ = this._infZ;
    infX.fill(0, 0, n);
    infY.fill(0, 0, n);
    infZ.fill(0, 0, n);

    const { px, py, pz, turgor, invMass, faceIndices } = this;
    const L2 = this.baseEdgeLength * this.baseEdgeLength;
    const maxN = 2.0 * L2;
    const maxN2 = maxN * maxN;
    const normScale = pressureScale / (3 * 1.7320508 * L2);

    for (let f = 0; f < fCount; f++) {
      const b = f * 3;
      const i0 = faceIndices[b];
      const i1 = faceIndices[b + 1];
      const i2 = faceIndices[b + 2];
      const gauge = (turgor[i0] + turgor[i1] + turgor[i2]) * 0.33333334 - 0.16;
      if (gauge <= 0) continue;

      const x0 = px[i0], y0 = py[i0], z0 = pz[i0];
      const ax = px[i1] - x0, ay = py[i1] - y0, az = pz[i1] - z0;
      const bx = px[i2] - x0, by = py[i2] - y0, bz = pz[i2] - z0;
      const nx = ay * bz - az * by;
      const ny = az * bx - ax * bz;
      const nz = ax * by - ay * bx;
      const n2 = nx * nx + ny * ny + nz * nz;
      if (n2 < 1e-18) continue;
      let s = gauge * normScale;
      if (n2 > maxN2) s *= maxN / Math.sqrt(n2);

      const fx = nx * s, fy = ny * s, fz = nz * s;
      infX[i0] += fx; infY[i0] += fy; infZ[i0] += fz;
      infX[i1] += fx; infY[i1] += fy; infZ[i1] += fz;
      infX[i2] += fx; infY[i2] += fy; infZ[i2] += fz;
    }

    const maxStep = this.baseEdgeLength * 0.14;
    const maxStepSq = maxStep * maxStep;
    for (let i = 1; i < n; i++) {
      const w = invMass[i];
      if (w <= 0) continue;
      const effW = w > 1.15 ? 1.15 : w;
      let dx = infX[i] * effW;
      let dy = infY[i] * effW;
      let dz = infZ[i] * effW;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > maxStepSq) {
        const sc = maxStep / Math.sqrt(d2);
        dx *= sc; dy *= sc; dz *= sc;
      }
      px[i] += dx;
      py[i] += dy;
      pz[i] += dz;
    }
  }

  // O(1) bounded active-patch unfolding around newly divided cells (indices anchored..n-1).
  // Expands daughter bonds, unfolds acute division dihedrals, and inflates local normals
  // before the global wave-propagation sweep, returning the BFS vertex count in _patchQueue.
  _prepareAndRelaxActivePatch(anchored) {
    const n = this.count;
    if (!(anchored > 1 && anchored < n) || this._syncedRevision === -1 || this.adjOffsets.length <= n) return 0;

    const cap = Math.max(n, this.capacity || 64);
    if (!this._patchHop || this._patchHop.length < cap) {
      this._patchHop = new Uint8Array(cap).fill(255);
      this._patchQueue = new Uint16Array(cap);
    }
    const patchHop = this._patchHop;
    const patchQueue = this._patchQueue;
    const { adjOffsets, adjTargets, adjEdges, edgeCount, faceCount, hingeCount } = this;

    let qHead = 0;
    let qTail = 0;
    for (let i = anchored; i < n; i++) {
      patchHop[i] = 0;
      patchQueue[qTail++] = i;
    }
    while (qHead < qTail) {
      const u = patchQueue[qHead++];
      const nextH = patchHop[u] + 1;
      if (nextH > ACTIVE_PATCH_HOPS) continue;
      const start = adjOffsets[u], end = adjOffsets[u + 1];
      for (let k = start; k < end; k++) {
        const v = adjTargets[k];
        if (patchHop[v] === 255) {
          patchHop[v] = nextH;
          patchQueue[qTail++] = v;
        }
      }
    }

    if (n <= 96 || edgeCount === 0) return qTail;

    if (!this._patchEdgeStamp || this._patchEdgeStamp.length < edgeCount) {
      this._patchEdgeStamp = new Uint32Array(Math.max(256, edgeCount * 2));
      this._patchEdgeGen = 0;
    }
    let stamp = (this._patchEdgeGen = (this._patchEdgeGen || 0) + 1);
    if (stamp >= 0x7fffffff) {
      this._patchEdgeStamp.fill(0);
      stamp = this._patchEdgeGen = 1;
    }
    const edgeStamp = this._patchEdgeStamp;
    if (!this._patchEdges || this._patchEdges.length < edgeCount) {
      const maxPatch = Math.max(512, Math.max(edgeCount, Math.max(faceCount, hingeCount)));
      this._patchEdges = new Uint32Array(maxPatch);
      this._patchFaces = new Uint32Array(maxPatch);
      this._patchHinges = new Uint32Array(maxPatch);
    }
    const patchEdges = this._patchEdges;
    const patchFaces = this._patchFaces;
    const patchHinges = this._patchHinges;

    let pEdgeCount = 0;
    for (let q = 0; q < qTail; q++) {
      const u = patchQueue[q];
      if (patchHop[u] >= ACTIVE_PATCH_HOPS) continue;
      const start = adjOffsets[u], end = adjOffsets[u + 1];
      for (let k = start; k < end; k++) {
        const e = adjEdges[k];
        if (edgeStamp[e] !== stamp) {
          edgeStamp[e] = stamp;
          patchEdges[pEdgeCount++] = e;
        }
      }
    }

    const { faceIndices, hingeA, hingeB, hingeC, hingeD, hingeTheta, px, py, pz, invMass, turgor, edgeA, edgeB, edgeRest, edgeWA, edgeWB } = this;
    let pFaceCount = 0;
    for (let f = 0; f < faceCount; f++) {
      const b = f * 3;
      if (patchHop[faceIndices[b]] < ACTIVE_PATCH_HOPS || patchHop[faceIndices[b + 1]] < ACTIVE_PATCH_HOPS || patchHop[faceIndices[b + 2]] < ACTIVE_PATCH_HOPS) {
        patchFaces[pFaceCount++] = f;
      }
    }
    let pHingeCount = 0;
    for (let h = 0; h < hingeCount; h++) {
      if (patchHop[hingeA[h]] < ACTIVE_PATCH_HOPS || patchHop[hingeB[h]] < ACTIVE_PATCH_HOPS) {
        patchHinges[pHingeCount++] = h;
      }
    }

    const L = this.baseEdgeLength;
    const L2 = L * L;
    const maxN = 2.0 * L2;
    const maxN2 = maxN * maxN;
    const maxBendDisp = L * 0.12;
    const maxBendDispSq = maxBendDisp * maxBendDisp;
    const ledgeR2 = this.ledgeRadius * this.ledgeRadius;
    const wallR = this.ledgeRadius + 0.06;
    const wallR2 = wallR * wallR;
    const floorY = Math.min(-0.02, this.groundFloorY);

    for (let sub = 0; sub < ACTIVE_PATCH_SUBSTEPS; sub++) {
      const localAlpha = 1 - (sub / ACTIVE_PATCH_SUBSTEPS) * 0.65;
      const normScale = (L * 0.055 * localAlpha) / (3 * 1.7320508 * L2);

      // 1. Local turgor normal inflation on active division faces (hop == ACTIVE_PATCH_HOPS pinned as boundary)
      if (sub < ACTIVE_PATCH_SUBSTEPS - 1) {
        for (let pf = 0; pf < pFaceCount; pf++) {
          const b = patchFaces[pf] * 3;
          const i0 = faceIndices[b], i1 = faceIndices[b + 1], i2 = faceIndices[b + 2];
          const gauge = (turgor[i0] + turgor[i1] + turgor[i2]) * 0.33333334 - 0.16;
          if (gauge <= 0) continue;
          const x0 = px[i0], y0 = py[i0], z0 = pz[i0];
          const ax = px[i1] - x0, ay = py[i1] - y0, az = pz[i1] - z0;
          const bx = px[i2] - x0, by = py[i2] - y0, bz = pz[i2] - z0;
          const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
          const n2 = nx * nx + ny * ny + nz * nz;
          if (n2 < 1e-18) continue;
          let s = gauge * normScale;
          if (n2 > maxN2) s *= maxN / Math.sqrt(n2);
          const fx = nx * s, fy = ny * s, fz = nz * s;
          const w0 = patchHop[i0] < ACTIVE_PATCH_HOPS ? invMass[i0] : 0;
          const w1 = patchHop[i1] < ACTIVE_PATCH_HOPS ? invMass[i1] : 0;
          const w2 = patchHop[i2] < ACTIVE_PATCH_HOPS ? invMass[i2] : 0;
          if (w0 > 0) { px[i0] += fx * w0; py[i0] += fy * w0; pz[i0] += fz * w0; }
          if (w1 > 0) { px[i1] += fx * w1; py[i1] += fy * w1; pz[i1] += fz * w1; }
          if (w2 > 0) { px[i2] += fx * w2; py[i2] += fy * w2; pz[i2] += fz * w2; }
        }
      }

      // 2. Local signed dihedral unfolding on active hinges
      if (hingeTheta) {
        const bendStiff = 0.075;
        const foldStiff = 0.34;
        for (let ph = 0; ph < pHingeCount; ph++) {
          const h = patchHinges[ph];
          const x3 = hingeA[h], x4 = hingeB[h], x1 = hingeC[h], x2 = hingeD[h];
          const w1 = patchHop[x1] < ACTIVE_PATCH_HOPS ? invMass[x1] : 0;
          const w2 = patchHop[x2] < ACTIVE_PATCH_HOPS ? invMass[x2] : 0;
          const w3 = patchHop[x3] < ACTIVE_PATCH_HOPS ? invMass[x3] : 0;
          const w4 = patchHop[x4] < ACTIVE_PATCH_HOPS ? invMass[x4] : 0;
          if ((w1 + w2 + w3 + w4) === 0) continue;
          const x3x = px[x3], x3y = py[x3], x3z = pz[x3];
          const ex = px[x4] - x3x, ey = py[x4] - x3y, ez = pz[x4] - x3z;
          const el2 = ex * ex + ey * ey + ez * ez;
          if (el2 < 1e-12) continue;
          const a1x = px[x1] - x3x, a1y = py[x1] - x3y, a1z = pz[x1] - x3z;
          const b2x = px[x2] - x3x, b2y = py[x2] - x3y, b2z = pz[x2] - x3z;
          const N1x = ey * a1z - ez * a1y, N1y = ez * a1x - ex * a1z, N1z = ex * a1y - ey * a1x;
          const N2x = b2y * ez - b2z * ey, N2y = b2z * ex - b2x * ez, N2z = b2x * ey - b2y * ex;
          const n1sq = N1x * N1x + N1y * N1y + N1z * N1z;
          const n2sq = N2x * N2x + N2y * N2y + N2z * N2z;
          if (n1sq < 1e-14 || n2sq < 1e-14) continue;
          const el = Math.sqrt(el2);
          const cx = N1y * N2z - N1z * N2y, cy = N1z * N2x - N1x * N2z, cz = N1x * N2y - N1y * N2x;
          const theta = fastAtan2((cx * ex + cy * ey + cz * ez) / el, N1x * N2x + N1y * N2y + N1z * N2z);
          let drive = 0;
          const err = theta - hingeTheta[h];
          if (err > BEND_DEADBAND || err < -BEND_DEADBAND) drive -= bendStiff * err;
          if (theta < FOLD_LIMIT) drive -= foldStiff * (theta - FOLD_LIMIT);
          if (drive === 0) continue;
          if (drive > 0.35) drive = 0.35;
          else if (drive < -0.35) drive = -0.35;
          const i1 = 1 / n1sq, i2 = 1 / n2sq;
          const s1 = el * i1, s2 = el * i2;
          const b1x = a1x - ex, b1y = a1y - ey, b1z = a1z - ez;
          const a2x = b2x - ex, a2y = b2y - ey, a2z = b2z - ez;
          const invEl = 1 / el;
          const t13 = (b1x * ex + b1y * ey + b1z * ez) * invEl;
          const t23 = (a2x * ex + a2y * ey + a2z * ez) * invEl;
          const t14 = (a1x * ex + a1y * ey + a1z * ez) * invEl;
          const t24 = (b2x * ex + b2y * ey + b2z * ez) * invEl;
          const u1x = N1x * s1, u1y = N1y * s1, u1z = N1z * s1;
          const u2x = N2x * s2, u2y = N2y * s2, u2z = N2z * s2;
          const u3x = t13 * N1x * i1 + t23 * N2x * i2, u3y = t13 * N1y * i1 + t23 * N2y * i2, u3z = t13 * N1z * i1 + t23 * N2z * i2;
          const u4x = -t14 * N1x * i1 - t24 * N2x * i2, u4y = -t14 * N1y * i1 - t24 * N2y * i2, u4z = -t14 * N1z * i1 - t24 * N2z * i2;
          const u1sq = u1x * u1x + u1y * u1y + u1z * u1z, u2sq = u2x * u2x + u2y * u2y + u2z * u2z;
          const u3sq = u3x * u3x + u3y * u3y + u3z * u3z, u4sq = u4x * u4x + u4y * u4y + u4z * u4z;
          const denom = w1 * u1sq + w2 * u2sq + w3 * u3sq + w4 * u4sq;
          if (!(denom > 1e-12)) continue;
          let lambda = (drive / denom) * DIHEDRAL_GRAD_SIGN;
          const g1 = w1 * w1 * u1sq, g2 = w2 * w2 * u2sq, g3 = w3 * w3 * u3sq, g4 = w4 * w4 * u4sq;
          const max12 = g1 > g2 ? g1 : g2, max34 = g3 > g4 ? g3 : g4;
          const maxGradSq = max12 > max34 ? max12 : max34;
          if (maxGradSq > 1e-24 && lambda * lambda * maxGradSq > maxBendDispSq) {
            lambda = (lambda < 0 ? -maxBendDisp : maxBendDisp) / Math.sqrt(maxGradSq);
          }
          const l1 = lambda * w1, l2 = lambda * w2, l3 = lambda * w3, l4 = lambda * w4;
          px[x1] += l1 * u1x; py[x1] += l1 * u1y; pz[x1] += l1 * u1z;
          px[x2] += l2 * u2x; py[x2] += l2 * u2y; pz[x2] += l2 * u2z;
          px[x3] += l3 * u3x; py[x3] += l3 * u3y; pz[x3] += l3 * u3z;
          px[x4] += l4 * u4x; py[x4] += l4 * u4y; pz[x4] += l4 * u4z;
        }
      }

      // 3. 2-pass local edge rest-length expansion across the 4-hop active patch (outer ring pinned)
      for (let pass = 0; pass < 2; pass++) {
        for (let pe = 0; pe < pEdgeCount; pe++) {
          const e = patchEdges[pe];
          const a = edgeA[e], b = edgeB[e];
          const wA = patchHop[a] < ACTIVE_PATCH_HOPS ? invMass[a] : 0;
          const wB = patchHop[b] < ACTIVE_PATCH_HOPS ? invMass[b] : 0;
          const wSum = wA + wB;
          if (wSum === 0) continue;
          const dx = px[b] - px[a], dy = py[b] - py[a], dz = pz[b] - pz[a];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 1e-12) continue;
          const dist = Math.sqrt(d2);
          const corr = ((dist - edgeRest[e]) / dist) * (0.90 / wSum);
          const cA = corr * wA, cB = corr * wB;
          px[a] += dx * cA; py[a] += dy * cA; pz[a] += dz * cA;
          px[b] -= dx * cB; py[b] -= dy * cB; pz[b] -= dz * cB;
        }
      }

      // 4. Keep root fixed and patch vertices above planter/floor
      px[0] = 0; py[0] = 0.02; pz[0] = 0;
      if (this.envBoxCount === 0) {
        for (let q = 0; q < qTail; q++) {
          const i = patchQueue[q];
          if (i === 0) continue;
          const x = px[i], z = pz[i];
          let y = py[i];
          const r2 = x * x + z * z;
          if (r2 < ledgeR2) {
            if (y < 0.03) py[i] = 0.03;
          } else {
            if (y < floorY) { y = floorY; py[i] = floorY; }
            if (y < 0.02 && r2 < wallR2) {
              const sc = wallR / Math.max(1e-4, Math.sqrt(r2));
              px[i] = x * sc; pz[i] = z * sc;
            }
          }
        }
      } else {
        for (let q = 0; q < qTail; q++) {
          const i = patchQueue[q];
          if (i === 0) continue;
          this._clampPointToEnvironment(px[i], py[i], pz[i], this.prevPx[i], this.prevPy[i], this.prevPz[i]);
          px[i] = this._clampedX; py[i] = this._clampedY; pz[i] = this._clampedZ;
        }
      }
    }
    return qTail;
  }

  // Establish the next developmental pose before resuming idle integration.
  // anchorCount: vertices that already existed before this growth step. The
  // 4-hop active division patch is completely unpinned and unfolded first in O(1),
  // while far-field anchoring is weighted by basal lignification and decays to 0
  // halfway through step() so distal branches translate coherently without lag.
  step(iterations = 14, { lightDirectionY = 1.0, anchorCount = 0, anchorStrength = GROWTH_ANCHOR } = {}) {
    const n = this.count;
    if (n <= 1) return;

    this.lightDirectionY = lightDirectionY;
    const anchored = Math.min(anchorCount, n);
    let ax = null, ay = null, az = null;
    if (anchored > 1 && anchorStrength > 0) {
      if (!this._anchorX || this._anchorX.length < anchored) {
        this._anchorX = new Float32Array(this.capacity);
        this._anchorY = new Float32Array(this.capacity);
        this._anchorZ = new Float32Array(this.capacity);
      }
      this._anchorX.set(this.px.subarray(0, anchored));
      this._anchorY.set(this.py.subarray(0, anchored));
      this._anchorZ.set(this.pz.subarray(0, anchored));
      ax = this._anchorX;
      ay = this._anchorY;
      az = this._anchorZ;
    }
    const { px, py, pz, invMass } = this;
    const rawIters = Math.max(4, iterations * 3);
    this._inGrowthStep = true;
    this._growthStepBuiltContacts = false;
    let patchVertCount = 0;
    try {
      patchVertCount = this._prepareAndRelaxActivePatch(anchored);
      const patchHop = this._patchHop;
      const minLargeIters = patchVertCount > 0 ? 10 : 6;
      const totalIters = n <= 320
        ? rawIters
        : Math.max(minLargeIters, Math.round(Math.max(18, rawIters) * Math.sqrt(360 / n)));

      for (let iter = 0; iter < totalIters; iter++) {
        const progress = iter / Math.max(1, totalIters - 1);
        const alpha = 1.0 - progress * 0.88;

        this.applyTropism(alpha * this.baseEdgeLength / 30);
        this._applyTurgorInflation(alpha * this.baseEdgeLength * TURGOR_STEP_INFLATE);
        if (ax) {
          // Decay far-field basal anchor to 0 by the midpoint so global coordinates settle cleanly.
          const pull = anchorStrength * Math.max(0, 1 - progress * 2.0);
          if (pull > 1e-4) {
            for (let i = 1; i < anchored; i++) {
              if (patchVertCount > 0 && patchHop[i] <= ACTIVE_PATCH_HOPS) continue;
              const w = invMass[i];
              const basalPull = pull * (1.05 - (w > 1 ? 1 : w) * 0.72);
              px[i] += (ax[i] - px[i]) * basalPull;
              py[i] += (ay[i] - py[i]) * basalPull;
              pz[i] += (az[i] - pz[i]) * basalPull;
            }
          }
        }
        const slowPass = n <= 600
          ? (iter % 2 === 0 || iter === totalIters - 1)
          : (iter === 0 || iter === (totalIters >> 1) || iter === totalIters - 1);
        const bendPass = iter % 2 === 0 || iter >= totalIters - 2;
        const edgePasses = iter >= totalIters - 2 ? 3 : 2;
        const overRelax = iter < totalIters - 3 ? 1.18 : 1.0;
        this.projectConstraints(alpha, slowPass, 1, edgePasses, 1, bendPass, 1, overRelax);
      }
    } finally {
      if (patchVertCount > 0 && this._patchHop && this._patchQueue) {
        const patchHop = this._patchHop;
        const patchQueue = this._patchQueue;
        for (let k = 0; k < patchVertCount; k++) patchHop[patchQueue[k]] = 255;
      }
      this._inGrowthStep = false;
    }
    this._poseRevision++;
  }

  applyTropism(forceScale) {
    const lightDirectionY = this.lightDirectionY ?? 1;
    const { px, py, pz, invMass, tropism, turgor, woody, count } = this;
    for (let i = 1; i < count; i++) {
      const w = invMass[i];
      if (w === 0) continue;
      const trop = tropism[i];
      const turg = turgor[i];
      const wood = woody ? woody[i] : 0;
      const x = px[i];
      const y = py[i];
      const z = pz[i];
      const r = Math.sqrt(x * x + z * z);

      // Single continuous force law across all space: cell-local tropism & turgor
      // versus bounded radial-cantilever gravity so turgid canopies stand upright
      // instead of collapsing onto the floor at large radius, while dehydrated tissue sags.
      const flex = 1 - wood * 0.80;
      const rLoad = r / (1 + r * 1.25);
      const grav = (0.084 + 0.15 * (1 - turg) + 0.065 * rLoad) * flex;
      const head = 1 / (1 + Math.max(0, y) * 0.42);
      const tropGain = Math.max(-0.06, 0.36 + trop * 0.95);
      const tropDrive = tropGain * lightDirectionY * (0.38 + 0.62 * turg) * Math.min(1.12, w) * head;

      py[i] = y + forceScale * (tropDrive - grav);
      if (r > 1e-4) {
        const negSplay = (Math.max(0, -trop) * 0.30) / (1 + r * 0.85);
        const lateral = (forceScale * (0.12 + negSplay) * flex / (1 + r * 1.18)) / r;
        px[i] = x + x * lateral;
        pz[i] = z + z * lateral;
      }

      // Heliotropic lateral tracking driven by gene/chemistry muscleGain when sun is off-zenith
      if (!this._inGrowthStep && this.muscleStimulus && this.muscleGain) {
        const mg = this.muscleGain[i];
        if (mg > 1e-4) {
          const slx = this.muscleStimulus.lightX;
          const slz = this.muscleStimulus.lightZ;
          if (slx !== 0 || slz !== 0) {
            const hScale = forceScale * 0.55 * mg;
            px[i] += slx * hScale;
            pz[i] += slz * hScale;
          }
        }
      }
    }
  }

  projectConstraints(alpha, separate, strength, edgePasses = 2, separationScale = 1, bend = true, bendScale = 1, overRelax = 1, applyMuscles = false) {
    const n = this.count;
    const { px, py, pz, invMass, edgeA, edgeB, edgeRest, edgeCount, hingeCount } = this;

    // 2. Signed dihedral bending + deep-fold recovery FIRST (soft enough not to
    // fight target edge lengths on high-valence biological saddles/ruffles).
    if (bend && hingeCount) this._bendHinges(strength * 0.05 * bendScale, strength * FOLD_STIFFNESS);

    // 3. Non-adjacent vertex separation (keeps leaves, branches, and petals open and volumetric)
    if (separate && this._syncedRevision !== -1) {
      this._separate(strength * .32 * (.35 + alpha * .65) * separationScale);
    }

    // 3b. Neo-Hookean 2D membrane triangle area & shear resistance (prevents skinny/inverted
    // triangles on thin petals and during rapid growth or contractile muscle flexing).
    if (this.faceCount > 0 && this.faceRestArea2 && this.faceRestArea2.length >= this.faceCount) {
      this._projectTriangles(strength * TRI_AREA_STIFF, strength * TRI_SHEAR_STIFF);
    }

    // 4. Structural edge distance constraints AFTER bending/separation/membrane so target
    // edge length (modulated by live muscle actuation when active) has final authority.
    const edgeStiff = Math.min(0.95, strength * 0.92);
    const sorStiff = overRelax > 1 ? Math.min(1.16, edgeStiff * overRelax) : edgeStiff;
    const edgeWA = this.edgeWA;
    const edgeWB = this.edgeWB;
    const useMuscles = applyMuscles && this._hasActiveMuscleStimulus();
    const mGain = useMuscles ? this.muscleGain : null;
    const mPhase = useMuscles ? this.musclePhase : null;
    const stim = useMuscles ? this.muscleStimulus : null;
    const sLightX = stim ? stim.lightX : 0;
    const sLightZ = stim ? stim.lightZ : 0;
    const sLightDelta = stim ? (stim.lightLevel - 0.85) * 1.4 : 0;
    const sPulseAmp = stim ? stim.pulseAmp : 0;
    const sPulsePhase = stim ? stim.pulsePhase : 0;
    if (edgeWA && edgeWA.length >= edgeCount) {
      for (let pass = 0; pass < edgePasses; pass++) {
        const passStiff = pass < edgePasses - 1 ? sorStiff : edgeStiff;
        for (let e = 0; e < edgeCount; e++) {
          const rA = edgeWA[e];
          const rB = edgeWB[e];
          if (rA + rB === 0) continue;
          const a = edgeA[e];
          const b = edgeB[e];
          const dx = px[b] - px[a];
          const dy = py[b] - py[a];
          const dz = pz[b] - pz[a];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 1e-12) continue;
          const dist = Math.sqrt(d2);
          let targetRest = edgeRest[e];
          if (useMuscles) {
            const gain = (mGain[a] + mGain[b]) * 0.5;
            if (gain > 1e-4) {
              const phase = (mPhase[a] + mPhase[b]) * 0.5;
              const mx = (px[a] + px[b]) * 0.5;
              const mz = (pz[a] + pz[b]) * 0.5;
              // Weight phototropic differential contraction by axial/vertical alignment |dy|/dist
              // (beam bending: sunward axial fibers contract, shaded fibers elongate -> bends toward sun).
              const axial = (dy < 0 ? -dy : dy) / dist;
              let act = -(mx * sLightX + mz * sLightZ) * 2.6 * axial + phase * sLightDelta;
              if (sPulseAmp > 1e-4) act += sPulseAmp * Math.sin(sPulsePhase + phase * Math.PI);
              if (act > 1) act = 1;
              else if (act < -1) act = -1;
              targetRest *= 1 + MUSCLE_MAX_STRAIN * gain * act;
            }
          }
          const corr = ((dist - targetRest) / dist) * passStiff;
          const cA = corr * rA;
          const cB = corr * rB;
          px[a] += dx * cA;
          py[a] += dy * cA;
          pz[a] += dz * cA;
          px[b] -= dx * cB;
          py[b] -= dy * cB;
          pz[b] -= dz * cB;
        }
      }
    } else {
      for (let pass = 0; pass < edgePasses; pass++) {
        for (let e = 0; e < edgeCount; e++) {
          const a = edgeA[e];
          const b = edgeB[e];
          const wA = invMass[a];
          const wB = invMass[b];
          const wSum = wA + wB;
          if (wSum === 0) continue;

          const dx = px[b] - px[a];
          const dy = py[b] - py[a];
          const dz = pz[b] - pz[a];
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist < 1e-6) continue;

          let targetRest = edgeRest[e];
          if (useMuscles) {
            const gain = (mGain[a] + mGain[b]) * 0.5;
            if (gain > 1e-4) {
              const phase = (mPhase[a] + mPhase[b]) * 0.5;
              const mx = (px[a] + px[b]) * 0.5;
              const mz = (pz[a] + pz[b]) * 0.5;
              // Weight phototropic differential contraction by axial/vertical alignment |dy|/dist
              // (beam bending: sunward axial fibers contract, shaded fibers elongate -> bends toward sun).
              const axial = (dy < 0 ? -dy : dy) / dist;
              let act = -(mx * sLightX + mz * sLightZ) * 2.6 * axial + phase * sLightDelta;
              if (sPulseAmp > 1e-4) act += sPulseAmp * Math.sin(sPulsePhase + phase * Math.PI);
              if (act > 1) act = 1;
              else if (act < -1) act = -1;
              targetRest *= 1 + MUSCLE_MAX_STRAIN * gain * act;
            }
          }

          const corr = ((dist - targetRest) / dist) * (edgeStiff / wSum);
          const cA = corr * wA;
          const cB = corr * wB;
          px[a] += dx * cA;
          py[a] += dy * cA;
          pz[a] += dz * cA;
          px[b] -= dx * cB;
          py[b] -= dy * cB;
          pz[b] -= dz * cB;
        }
      }
    }

    // 5. Root anchor & surrounding 3D architectural colliders
    px[0] = 0;
    py[0] = 0.02;
    pz[0] = 0;
    const boxCount = this._cullEnvironmentBoxes();
    const boxes = this._localBoxes;
    if (boxCount === 0) {
      const ledgeR = this.ledgeRadius;
      const ledgeR2 = ledgeR * ledgeR;
      const wallR = ledgeR + 0.06;
      const wallR2 = wallR * wallR;
      const floorY = Math.min(-0.02, this.groundFloorY);
      for (let i = 1; i < n; i++) {
        const x = px[i], z = pz[i];
        let y = py[i];
        const r2 = x * x + z * z;
        if (r2 < ledgeR2) {
          if (y < 0.03) py[i] = 0.03;
        } else {
          if (y < floorY) {
            y = floorY;
            py[i] = floorY;
          }
          if (y < 0.02 && r2 < wallR2) {
            const scaleOut = wallR / Math.max(1e-4, Math.sqrt(r2));
            px[i] = x * scaleOut;
            pz[i] = z * scaleOut;
          }
        }
      }
    } else {
      const anchorX = this.reference ? this.reference.lastX : this.prevPx;
      const anchorY = this.reference ? this.reference.lastY : this.prevPy;
      const anchorZ = this.reference ? this.reference.lastZ : this.prevPz;
      for (let i = 1; i < n; i++) {
        this._clampPoint(px[i], py[i], pz[i], anchorX[i], anchorY[i], anchorZ[i], boxes, boxCount);
        px[i] = this._clampedX;
        py[i] = this._clampedY;
        pz[i] = this._clampedZ;
      }
    }

    // 5b. Structural edge-span collision pushout so triangles drape over stone corners, curbs, and roofs
    if (boxCount > 0) {
      const safeR2 = this.envSafeRadiusSq;
      const sampleCount = strength > 0.5 ? 3 : 1;
      for (let e = 0; e < edgeCount; e++) {
        const a = edgeA[e];
        const b = edgeB[e];
        if (a === 0 || b === 0) continue;
        const wA = invMass[a];
        const wB = invMass[b];
        if (wA + wB === 0) continue;
        // The safe crown cylinder is convex: spans with both ends inside it
        // cannot sample a collider.
        const ax = px[a], ay = py[a], az = pz[a];
        const bx = px[b], by = py[b], bz = pz[b];
        if (ay >= 0.09 && by >= 0.09 && ax * ax + az * az < safeR2 && bx * bx + bz * bz < safeR2) continue;
        // Samples lie inside the span's bounds: skip spans touching no box.
        const sMinX = ax < bx ? ax : bx, sMaxX = ax < bx ? bx : ax;
        const sMinY = ay < by ? ay : by, sMaxY = ay < by ? by : ay;
        const sMinZ = az < bz ? az : bz, sMaxZ = az < bz ? bz : az;
        let touches = false;
        for (let k = 0; k < boxCount; k++) {
          const o = k * 7;
          if (sMaxX > boxes[o] && sMinX < boxes[o + 3] && sMaxY > boxes[o + 1] && sMinY < boxes[o + 4]
            && sMaxZ > boxes[o + 2] && sMinZ < boxes[o + 5]) { touches = true; break; }
        }
        if (!touches) continue;

        for (let sIdx = 0; sIdx < sampleCount; sIdx++) {
          const t = sampleCount === 1 ? 0.5 : (sIdx + 1) * 0.25;
          const mx = px[a] + (px[b] - px[a]) * t;
          const my = py[a] + (py[b] - py[a]) * t;
          const mz = pz[a] + (pz[b] - pz[a]) * t;
          if (my >= 0.09 && mx * mx + mz * mz < safeR2) continue;

          for (let k = 0; k < boxCount; k++) {
            const o = k * 7;
            const minX = boxes[o];
            if (mx <= minX) continue;
            const maxX = boxes[o + 3];
            if (mx >= maxX) continue;
            const minY = boxes[o + 1];
            if (my <= minY) continue;
            const maxY = boxes[o + 4];
            if (my >= maxY) continue;
            const minZ = boxes[o + 2];
            if (mz <= minZ) continue;
            const maxZ = boxes[o + 5];
            if (mz >= maxZ) continue;

            let best = mx - minX;
            let axis = 0;
            const dxHi = maxX - mx;
            if (dxHi < best) { best = dxHi; axis = 1; }
            if (boxes[o + 6] > 0.5) {
              const dyLo = my - minY;
              if (dyLo < best) { best = dyLo; axis = 2; }
            }
            const dyHi = maxY - my;
            if (dyHi < best) { best = dyHi; axis = 3; }
            const dzLo = mz - minZ;
            if (dzLo < best) { best = dzLo; axis = 4; }
            const dzHi = maxZ - mz;
            if (dzHi < best) { best = dzHi; axis = 5; }

            let ox = 0, oy = 0, oz = 0;
            if (axis === 0) ox = -best;
            else if (axis === 1) ox = best;
            else if (axis === 2) oy = -best;
            else if (axis === 3) oy = best;
            else if (axis === 4) oz = -best;
            else oz = best;

            const bA = 1 - t;
            const bB = t;
            if (wA > 0) { px[a] += ox * bA; py[a] += oy * bA; pz[a] += oz * bA; }
            if (wB > 0) { px[b] += ox * bB; py[b] += oy * bB; pz[b] += oz * bB; }
          }
        }
      }
    }
  }

  // Keep only architectural boxes near the live tissue, preserving their order.
  // Returns 0 when every vertex sits inside the safe crown cylinder, since
  // neither vertices nor spans between them can then be tested against boxes.
  _cullEnvironmentBoxes() {
    const total = this.envBoxCount;
    if (total === 0) return 0;
    const { px, py, pz, count, envBoxes, envSafeRadiusSq } = this;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let exposed = false;
    for (let i = 1; i < count; i++) {
      const x = px[i], y = py[i], z = pz[i];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      if (!exposed && !(y >= 0.09 && x * x + z * z < envSafeRadiusSq)) exposed = true;
    }
    if (!exposed) return 0;
    const m = BOX_CULL_MARGIN;
    minX -= m; minY -= m; minZ -= m;
    maxX += m; maxY += m; maxZ += m;
    if (!this._localBoxes || this._localBoxes.length < total * 7) this._localBoxes = new Float32Array(total * 7);
    const out = this._localBoxes;
    let kept = 0;
    for (let b = 0; b < total; b++) {
      const o = b * 7;
      if (envBoxes[o] >= maxX || envBoxes[o + 3] <= minX
        || envBoxes[o + 1] >= maxY || envBoxes[o + 4] <= minY
        || envBoxes[o + 2] >= maxZ || envBoxes[o + 5] <= minZ) continue;
      const d = kept * 7;
      for (let k = 0; k < 7; k++) out[d + k] = envBoxes[o + k];
      kept++;
    }
    return kept;
  }

  // Signed dihedral of hinge h: positive = convex (outward fold), negative =
  // inward crease. Faces are (a, b, c) and (b, a, d), both outward-oriented.
  hingeAngle(h) {
    const a = this.hingeA[h], b = this.hingeB[h], c = this.hingeC[h], d = this.hingeD[h];
    const { px, py, pz } = this;
    const ex = px[b] - px[a], ey = py[b] - py[a], ez = pz[b] - pz[a];
    const acx = px[c] - px[a], acy = py[c] - py[a], acz = pz[c] - pz[a];
    const adx = px[d] - px[a], ady = py[d] - py[a], adz = pz[d] - pz[a];
    // n1 = e x ac, n2 = ad x e (outward for (a,b,c) and (b,a,d))
    const n1x = ey * acz - ez * acy, n1y = ez * acx - ex * acz, n1z = ex * acy - ey * acx;
    const n2x = ady * ez - adz * ey, n2y = adz * ex - adx * ez, n2z = adx * ey - ady * ex;
    const cx = n1y * n2z - n1z * n2y, cy = n1z * n2x - n1x * n2z, cz = n1x * n2y - n1y * n2x;
    const el = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
    return Math.atan2((cx * ex + cy * ey + cz * ez) / el, n1x * n2x + n1y * n2y + n1z * n2z);
  }

  // Fused signed dihedral bending (Bridson et al. 2003 gradients).
  // Computes edge, face normals and dihedral angle ONCE per hinge, then skips
  // hinges inside the dead-band (and above FOLD_LIMIT). Combines bending and
  // fold recovery in a single projection when a hinge is creased inward.
  _bendHinges(stiffness, foldStiffness) {
    const { px, py, pz, invMass, woody, hingeA, hingeB, hingeC, hingeD, hingeTheta, hingeCount } = this;
    if (!hingeA || !hingeTheta || (stiffness <= 0 && foldStiffness <= 0)) return;
    const maxDisp = this.baseEdgeLength * 0.12;
    const maxDispSq = maxDisp * maxDisp;
    for (let h = 0; h < hingeCount; h++) {
      const x3 = hingeA[h], x4 = hingeB[h], x1 = hingeC[h], x2 = hingeD[h];
      const w1 = invMass[x1], w2 = invMass[x2], w3 = invMass[x3], w4 = invMass[x4];
      if ((w1 + w2 + w3 + w4) === 0) continue;

      const x3x = px[x3], x3y = py[x3], x3z = pz[x3];
      const ex = px[x4] - x3x, ey = py[x4] - x3y, ez = pz[x4] - x3z;
      const el2 = ex * ex + ey * ey + ez * ez;
      if (el2 < 1e-12) continue;

      const a1x = px[x1] - x3x, a1y = py[x1] - x3y, a1z = pz[x1] - x3z;
      const b2x = px[x2] - x3x, b2y = py[x2] - x3y, b2z = pz[x2] - x3z;
      // N1 = e x a1 (= (x1-x3) x (x1-x4)), N2 = b2 x e (= (x2-x4) x (x2-x3))
      const N1x = ey * a1z - ez * a1y, N1y = ez * a1x - ex * a1z, N1z = ex * a1y - ey * a1x;
      const N2x = b2y * ez - b2z * ey, N2y = b2z * ex - b2x * ez, N2z = b2x * ey - b2y * ex;
      const n1sq = N1x * N1x + N1y * N1y + N1z * N1z;
      const n2sq = N2x * N2x + N2y * N2y + N2z * N2z;
      if (n1sq < 1e-14 || n2sq < 1e-14) continue;

      const el = Math.sqrt(el2);
      const cx = N1y * N2z - N1z * N2y, cy = N1z * N2x - N1x * N2z, cz = N1x * N2y - N1y * N2x;
      const theta = fastAtan2((cx * ex + cy * ey + cz * ez) / el, N1x * N2x + N1y * N2y + N1z * N2z);

      const hWood = woody ? (woody[x1] + woody[x2] + woody[x3] + woody[x4]) * 0.25 : 0;
      let drive = 0;
      if (stiffness > 0) {
        const err = theta - hingeTheta[h];
        if (err > BEND_DEADBAND || err < -BEND_DEADBAND) {
          drive -= Math.min(0.16, stiffness * (1 + hWood * 1.8)) * err;
        }
      }
      if (foldStiffness > 0 && theta < FOLD_LIMIT) {
        drive -= Math.min(0.36, foldStiffness * (1 + hWood * 0.6)) * (theta - FOLD_LIMIT);
      }
      if (drive === 0) continue;
      if (drive > 0.35) drive = 0.35;
      else if (drive < -0.35) drive = -0.35;

      const i1 = 1 / n1sq, i2 = 1 / n2sq;
      const s1 = el * i1, s2 = el * i2;
      const b1x = a1x - ex, b1y = a1y - ey, b1z = a1z - ez;
      const a2x = b2x - ex, a2y = b2y - ey, a2z = b2z - ez;
      const invEl = 1 / el;
      const t13 = (b1x * ex + b1y * ey + b1z * ez) * invEl;
      const t23 = (a2x * ex + a2y * ey + a2z * ez) * invEl;
      const t14 = (a1x * ex + a1y * ey + a1z * ez) * invEl;
      const t24 = (b2x * ex + b2y * ey + b2z * ez) * invEl;
      const u1x = N1x * s1, u1y = N1y * s1, u1z = N1z * s1;
      const u2x = N2x * s2, u2y = N2y * s2, u2z = N2z * s2;
      const u3x = t13 * N1x * i1 + t23 * N2x * i2;
      const u3y = t13 * N1y * i1 + t23 * N2y * i2;
      const u3z = t13 * N1z * i1 + t23 * N2z * i2;
      const u4x = -t14 * N1x * i1 - t24 * N2x * i2;
      const u4y = -t14 * N1y * i1 - t24 * N2y * i2;
      const u4z = -t14 * N1z * i1 - t24 * N2z * i2;
      const u1sq = u1x * u1x + u1y * u1y + u1z * u1z;
      const u2sq = u2x * u2x + u2y * u2y + u2z * u2z;
      const u3sq = u3x * u3x + u3y * u3y + u3z * u3z;
      const u4sq = u4x * u4x + u4y * u4y + u4z * u4z;
      const denom = w1 * u1sq + w2 * u2sq + w3 * u3sq + w4 * u4sq;
      if (!(denom > 1e-12)) continue;

      let lambda = (drive / denom) * DIHEDRAL_GRAD_SIGN;
      // Cap per-hinge vertex displacement so sliver triangles never kick/oscillate.
      const g1 = w1 * w1 * u1sq, g2 = w2 * w2 * u2sq, g3 = w3 * w3 * u3sq, g4 = w4 * w4 * u4sq;
      const max12 = g1 > g2 ? g1 : g2;
      const max34 = g3 > g4 ? g3 : g4;
      const maxGradSq = max12 > max34 ? max12 : max34;
      if (maxGradSq > 1e-24 && lambda * lambda * maxGradSq > maxDispSq) {
        lambda = (lambda < 0 ? -maxDisp : maxDisp) / Math.sqrt(maxGradSq);
      }
      const l1 = lambda * w1, l2 = lambda * w2, l3 = lambda * w3, l4 = lambda * w4;
      px[x1] += l1 * u1x; py[x1] += l1 * u1y; pz[x1] += l1 * u1z;
      px[x2] += l2 * u2x; py[x2] += l2 * u2y; pz[x2] += l2 * u2z;
      px[x3] += l3 * u3x; py[x3] += l3 * u3y; pz[x3] += l3 * u3z;
      px[x4] += l4 * u4x; py[x4] += l4 * u4y; pz[x4] += l4 * u4z;
    }
  }

  // Neo-Hookean-inspired 2D membrane triangle constraint in 3D:
  // 1) Area / hydrostatic invariant C_A = J - 1 (with 1/J anti-collapse stiffening when J < 1)
  // 2) Pure shear invariant C_S = f1 . f2 (keeps triangles from shearing into skinny slivers)
  // Both gradients lie strictly in the triangle plane and sum to zero (momentum-conserving).
  _projectTriangles(areaStiff, shearStiff) {
    const fCount = this.faceCount;
    if (fCount <= 0 || (areaStiff <= 0 && shearStiff <= 0)) return;
    const {
      px, py, pz, invMass, woody, faceIndices,
      faceRestArea2, faceB00, faceB01, faceB11,
    } = this;
    const maxDisp = this.baseEdgeLength * 0.12;
    const maxDispSq = maxDisp * maxDisp;

    for (let f = 0; f < fCount; f++) {
      const b = f * 3;
      const i0 = faceIndices[b];
      const i1 = faceIndices[b + 1];
      const i2 = faceIndices[b + 2];
      const w0 = invMass[i0], w1 = invMass[i1], w2 = invMass[i2];
      if ((w0 + w1 + w2) === 0) continue;

      const restA2 = faceRestArea2[f];
      if (!(restA2 > 1e-12)) continue;

      let x0 = px[i0], y0 = py[i0], z0 = pz[i0];
      let e1x = px[i1] - x0, e1y = py[i1] - y0, e1z = pz[i1] - z0;
      let e2x = px[i2] - x0, e2y = py[i2] - y0, e2z = pz[i2] - z0;

      // 1. Area / anti-collapse constraint: C_A = (||e1 x e2|| / (2 A0)) - 1
      if (areaStiff > 0) {
        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        const n2 = nx * nx + ny * ny + nz * nz;
        if (n2 > 1e-18) {
          const nLen = Math.sqrt(n2);
          const invA2 = 1 / restA2;
          const J = nLen * invA2;
          const cA = J - 1;
          if (cA < -TRI_DEADBAND || cA > TRI_DEADBAND) {
            const invN = 1 / nLen;
            const ux = nx * invN, uy = ny * invN, uz = nz * invN;
            // dJ/dp1 = (e2 x u) / (2 A0), dJ/dp2 = (u x e1) / (2 A0), dJ/dp0 = -(dJ/dp1 + dJ/dp2)
            const g1x = (e2y * uz - e2z * uy) * invA2;
            const g1y = (e2z * ux - e2x * uz) * invA2;
            const g1z = (e2x * uy - e2y * ux) * invA2;
            const g2x = (uy * e1z - uz * e1y) * invA2;
            const g2y = (uz * e1x - ux * e1z) * invA2;
            const g2z = (ux * e1y - uy * e1x) * invA2;
            const g0x = -(g1x + g2x), g0y = -(g1y + g2y), g0z = -(g1z + g2z);
            const g0sq = g0x * g0x + g0y * g0y + g0z * g0z;
            const g1sq = g1x * g1x + g1y * g1y + g1z * g1z;
            const g2sq = g2x * g2x + g2y * g2y + g2z * g2z;
            const denom = w0 * g0sq + w1 * g1sq + w2 * g2sq;
            if (denom > 1e-12) {
              // Neo-Hookean -ln(J) anti-collapse boost when J < 1; gentler when J > 1
              const effArea = cA < 0
                ? Math.min(0.45, areaStiff / Math.max(0.35, J))
                : areaStiff * 0.65;
              let lambda = -(effArea * cA) / denom;
              const m0 = w0 * w0 * g0sq, m1 = w1 * w1 * g1sq, m2 = w2 * w2 * g2sq;
              const maxG = m0 > m1 ? (m0 > m2 ? m0 : m2) : (m1 > m2 ? m1 : m2);
              if (maxG > 1e-24 && lambda * lambda * maxG > maxDispSq) {
                lambda = (lambda < 0 ? -maxDisp : maxDisp) / Math.sqrt(maxG);
              }
              const l0 = lambda * w0, l1 = lambda * w1, l2 = lambda * w2;
              px[i0] += l0 * g0x; py[i0] += l0 * g0y; pz[i0] += l0 * g0z;
              px[i1] += l1 * g1x; py[i1] += l1 * g1y; pz[i1] += l1 * g1z;
              px[i2] += l2 * g2x; py[i2] += l2 * g2y; pz[i2] += l2 * g2z;
              x0 = px[i0]; y0 = py[i0]; z0 = pz[i0];
              e1x = px[i1] - x0; e1y = py[i1] - y0; e1z = pz[i1] - z0;
              e2x = px[i2] - x0; e2y = py[i2] - y0; e2z = pz[i2] - z0;
            }
          }
        }
      }

      // 2. Pure shear constraint: C_S = f1 . f2, where F = [e1, e2] * Dm^-1
      if (shearStiff > 0) {
        const b00 = faceB00[f], b01 = faceB01[f], b11 = faceB11[f];
        const f1x = b00 * e1x, f1y = b00 * e1y, f1z = b00 * e1z;
        const f2x = b01 * e1x + b11 * e2x;
        const f2y = b01 * e1y + b11 * e2y;
        const f2z = b01 * e1z + b11 * e2z;
        const cS = f1x * f2x + f1y * f2y + f1z * f2z;
        if (cS < -TRI_DEADBAND || cS > TRI_DEADBAND) {
          const g1x = b00 * f2x + b01 * f1x;
          const g1y = b00 * f2y + b01 * f1y;
          const g1z = b00 * f2z + b01 * f1z;
          const g2x = b11 * f1x;
          const g2y = b11 * f1y;
          const g2z = b11 * f1z;
          const g0x = -(g1x + g2x), g0y = -(g1y + g2y), g0z = -(g1z + g2z);
          const g0sq = g0x * g0x + g0y * g0y + g0z * g0z;
          const g1sq = g1x * g1x + g1y * g1y + g1z * g1z;
          const g2sq = g2x * g2x + g2y * g2y + g2z * g2z;
          const denom = w0 * g0sq + w1 * g1sq + w2 * g2sq;
          if (denom > 1e-12) {
            const fWood = woody ? (woody[i0] + woody[i1] + woody[i2]) * 0.33333334 : 0;
            const effShear = Math.min(0.32, shearStiff * (1 + fWood * 0.8));
            let lambda = -(effShear * cS) / denom;
            const m0 = w0 * w0 * g0sq, m1 = w1 * w1 * g1sq, m2 = w2 * w2 * g2sq;
            const maxG = m0 > m1 ? (m0 > m2 ? m0 : m2) : (m1 > m2 ? m1 : m2);
            if (maxG > 1e-24 && lambda * lambda * maxG > maxDispSq) {
              lambda = (lambda < 0 ? -maxDisp : maxDisp) / Math.sqrt(maxG);
            }
            const l0 = lambda * w0, l1 = lambda * w1, l2 = lambda * w2;
            px[i0] += l0 * g0x; py[i0] += l0 * g0y; pz[i0] += l0 * g0z;
            px[i1] += l1 * g1x; py[i1] += l1 * g1y; pz[i1] += l1 * g1z;
            px[i2] += l2 * g2x; py[i2] += l2 * g2y; pz[i2] += l2 * g2z;
          }
        }
      }
    }
  }

  // Non-adjacent separation. Small meshes scan pairs directly. Larger meshes
  // keep a Verlet contact list (non-adjacent pairs within R + skin) built with
  // a spatial hash and reused until a vertex has moved half the skin, so idle
  // steps touch only near-contact pairs instead of 27 hash cells per vertex.
  _separate(pushScale) {
    const n = this.count;
    const { px, py, pz } = this;
    const repulseR = this.baseEdgeLength * SEPARATION_RADIUS_SCALE;
    const repulseR2 = repulseR * repulseR;
    if (n <= 56) {
      for (let i = 1; i < n; i++) {
        for (let j = 0; j < i; j++) {
          const dx = px[i] - px[j];
          if (dx >= repulseR || dx <= -repulseR) continue;
          const dy = py[i] - py[j];
          if (dy >= repulseR || dy <= -repulseR) continue;
          const dz = pz[i] - pz[j];
          if (dz >= repulseR || dz <= -repulseR) continue;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= repulseR2 || this.isAdjacent(i, j)) continue;
          const d = Math.sqrt(d2);
          const push = (repulseR - d) * pushScale;
          const sx = d ? dx / d * push : push;
          const sy = d ? dy / d * push : 0;
          const sz = d ? dz / d * push : 0;
          px[i] += sx; py[i] += sy; pz[i] += sz;
          if (j) { px[j] -= sx; py[j] -= sy; pz[j] -= sz; }
        }
      }
      return;
    }
    if (this._inGrowthStep) {
      if (!this._growthStepBuiltContacts) {
        this._buildContacts(n, repulseR * (1 + STEP_CONTACT_SKIN), STEP_CONTACT_SKIN);
        this._growthStepBuiltContacts = true;
      }
    } else {
      const relaxSkin = n > 400 ? STEP_CONTACT_SKIN : CONTACT_SKIN;
      const validSkin = this._pairSkin || CONTACT_SKIN;
      if (!this._contactsValid(n, repulseR * validSkin * 0.5)) {
        this._buildContacts(n, repulseR * (1 + relaxSkin), relaxSkin);
      }
    }
    const pairI = this._pairI, pairJ = this._pairJ, pairCount = this._pairCount;
    for (let k = 0; k < pairCount; k++) {
      const i = pairI[k];
      const j = pairJ[k];
      const dx = px[i] - px[j];
      if (dx >= repulseR || dx <= -repulseR) continue;
      const dy = py[i] - py[j];
      if (dy >= repulseR || dy <= -repulseR) continue;
      const dz = pz[i] - pz[j];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= repulseR2) continue;
      const d = Math.sqrt(d2);
      const push = (repulseR - d) * pushScale;
      const sx = d ? dx / d * push : push;
      const sy = d ? dy / d * push : 0;
      const sz = d ? dz / d * push : 0;
      px[i] += sx; py[i] += sy; pz[i] += sz;
      if (j) { px[j] -= sx; py[j] -= sy; pz[j] -= sz; }
    }
  }

  _contactsValid(n, halfSkin) {
    if (this._pairTopology !== this._syncedRevision || this._pairVertices !== n || !this._pairX) return false;
    const { px, py, pz } = this;
    const bx = this._pairX, by = this._pairY, bz = this._pairZ;
    const limit = halfSkin * halfSkin;
    for (let i = 0; i < n; i++) {
      const dx = px[i] - bx[i], dy = py[i] - by[i], dz = pz[i] - bz[i];
      if (dx * dx + dy * dy + dz * dz > limit) return false;
    }
    return true;
  }

  // Spatial grid / hash with insertion after querying: pairs come out once,
  // ordered by the later vertex, matching the Gauss-Seidel order of a direct scan.
  _buildContacts(n, radius, skin = CONTACT_SKIN) {
    const { px, py, pz } = this;
    const radius2 = radius * radius;
    if (!this._next || this._next.length < n) {
      this._next = new Int32Array(this.capacity);
      this._bins = new Int32Array(this.capacity * 3);
      this._cellOf = new Int32Array(this.capacity);
      this._adjStamp = new Int32Array(this.capacity).fill(-1);
    } else if (!this._adjStamp || this._adjStamp.length < n) {
      this._adjStamp = new Int32Array(this.capacity).fill(-1);
    } else {
      this._adjStamp.fill(-1, 0, n);
    }
    if (!this._pairX || this._pairX.length < n) {
      this._pairX = new Float32Array(this.capacity);
      this._pairY = new Float32Array(this.capacity);
      this._pairZ = new Float32Array(this.capacity);
    }
    if (!this._pairI) {
      this._pairI = new Uint16Array(1024);
      this._pairJ = new Uint16Array(1024);
    }
    const next = this._next, bins = this._bins, adjStamp = this._adjStamp;
    const adjOffsets = this.adjOffsets, adjTargets = this.adjTargets;
    const hasCsr = adjOffsets.length >= n + 1;
    const inv = 1 / radius;
    let minX = 0x7fffffff, minY = 0x7fffffff, minZ = 0x7fffffff;
    let maxX = -0x7fffffff, maxY = -0x7fffffff, maxZ = -0x7fffffff;
    for (let i = 0; i < n; i++) {
      const bx = Math.floor(px[i] * inv);
      const by = Math.floor(py[i] * inv);
      const bz = Math.floor(pz[i] * inv);
      bins[3 * i] = bx;
      bins[3 * i + 1] = by;
      bins[3 * i + 2] = bz;
      if (bx < minX) minX = bx;
      if (bx > maxX) maxX = bx;
      if (by < minY) minY = by;
      if (by > maxY) maxY = by;
      if (bz < minZ) minZ = bz;
      if (bz > maxZ) maxZ = bz;
    }

    const nx = maxX - minX + 3;
    const ny = maxY - minY + 3;
    const nz = maxZ - minZ + 3;
    const gridSize = nx * ny * nz;
    let pairI = this._pairI, pairJ = this._pairJ, count = 0;

    if (gridSize > 0 && gridSize <= 32768) {
      if (!this._gridHeads) {
        this._gridHeads = new Int32Array(32768).fill(-1);
        this._offsets27 = new Int32Array(27);
      }
      const gridHeads = this._gridHeads;
      const offsets27 = this._offsets27;
      const cellOf = this._cellOf;
      const ox = minX - 1, oy = minY - 1, oz = minZ - 1;
      const strideX = ny * nz;
      let oi = 0;
      for (let du = -strideX; du <= strideX; du += strideX) {
        for (let dv = -nz; dv <= nz; dv += nz) {
          for (let dw = -1; dw <= 1; dw++) {
            offsets27[oi++] = du + dv + dw;
          }
        }
      }

      for (let i = 0; i < n; i++) {
        if (hasCsr) {
          const s = adjOffsets[i], e = adjOffsets[i + 1];
          for (let m = s; m < e; m++) adjStamp[adjTargets[m]] = i;
        }
        const xi = px[i], yi = py[i], zi = pz[i];
        const cx = bins[3 * i] - ox;
        const cy = bins[3 * i + 1] - oy;
        const cz = bins[3 * i + 2] - oz;
        const baseCell = cx * strideX + cy * nz + cz;
        cellOf[i] = baseCell;

        for (let m = 0; m < 27; m++) {
          for (let j = gridHeads[baseCell + offsets27[m]]; j >= 0; j = next[j]) {
            if (adjStamp[j] === i) continue;
            const dx = xi - px[j];
            if (dx >= radius || dx <= -radius) continue;
            const dy = yi - py[j];
            if (dy >= radius || dy <= -radius) continue;
            const dz = zi - pz[j];
            if (dx * dx + dy * dy + dz * dz >= radius2) continue;
            if (!hasCsr && this.isAdjacent(i, j)) continue;
            if (count === pairI.length) {
              const gi = new Uint16Array(count * 2); gi.set(pairI); pairI = gi;
              const gj = new Uint16Array(count * 2); gj.set(pairJ); pairJ = gj;
            }
            pairI[count] = i;
            pairJ[count] = j;
            count++;
          }
        }
        next[i] = gridHeads[baseCell];
        gridHeads[baseCell] = i;
      }
      for (let i = 0; i < n; i++) gridHeads[cellOf[i]] = -1;
    } else {
      const desiredHeads = 2 ** Math.ceil(Math.log2(Math.max(4, 4 * n)));
      if (!this._heads || this._heads.length !== desiredHeads) this._heads = new Int32Array(desiredHeads);
      const heads = this._heads;
      const mask = heads.length - 1;
      heads.fill(-1);
      for (let i = 0; i < n; i++) {
        if (hasCsr) {
          const s = adjOffsets[i], e = adjOffsets[i + 1];
          for (let m = s; m < e; m++) adjStamp[adjTargets[m]] = i;
        }
        const x = bins[3 * i];
        const y = bins[3 * i + 1];
        const z = bins[3 * i + 2];
        for (let u = x - 1; u <= x + 1; u++) {
          const hu = Math.imul(u, 73856093);
          for (let v = y - 1; v <= y + 1; v++) {
            const huv = hu ^ Math.imul(v, 19349663);
            for (let w = z - 1; w <= z + 1; w++) {
              for (let j = heads[(huv ^ Math.imul(w, 83492791)) & mask]; j >= 0; j = next[j]) {
                if (adjStamp[j] === i) continue;
                if (bins[3 * j] !== u || bins[3 * j + 1] !== v || bins[3 * j + 2] !== w) continue;
                const dx = px[i] - px[j];
                if (dx >= radius || dx <= -radius) continue;
                const dy = py[i] - py[j];
                if (dy >= radius || dy <= -radius) continue;
                const dz = pz[i] - pz[j];
                if (dx * dx + dy * dy + dz * dz >= radius2) continue;
                if (!hasCsr && this.isAdjacent(i, j)) continue;
                if (count === pairI.length) {
                  const gi = new Uint16Array(count * 2); gi.set(pairI); pairI = gi;
                  const gj = new Uint16Array(count * 2); gj.set(pairJ); pairJ = gj;
                }
                pairI[count] = i;
                pairJ[count] = j;
                count++;
              }
            }
          }
        }
        const key = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
        next[i] = heads[key];
        heads[key] = i;
      }
    }
    this._pairI = pairI;
    this._pairJ = pairJ;
    this._pairCount = count;
    this._pairX.set(px.subarray(0, n));
    this._pairY.set(py.subarray(0, n));
    this._pairZ.set(pz.subarray(0, n));
    this._pairTopology = this._syncedRevision;
    this._pairVertices = n;
    this._pairSkin = skin;
  }

  exportCoordinatesById() {
    const out = {};
    for (let i = 0; i < this.count; i++) {
      out[this.indexToId[i]] = [
        Math.round((this.reference?.x ?? this.px)[i] * 10000) / 10000,
        Math.round((this.reference?.y ?? this.py)[i] * 10000) / 10000,
        Math.round((this.reference?.z ?? this.pz)[i] * 10000) / 10000,
      ];
    }
    return out;
  }

  // Relaxed live pose (what the player sees) when it differs from the growth
  // reference. Saved next to the reference so a reload resumes the settled
  // shape instead of relaxing again from the growth pose.
  exportLivePoseById() {
    if (!this.reference) return undefined;
    const out = {};
    for (let i = 0; i < this.count; i++) {
      out[this.indexToId[i]] = [
        Math.round(this.px[i] * 10000) / 10000,
        Math.round(this.py[i] * 10000) / 10000,
        Math.round(this.pz[i] * 10000) / 10000,
      ];
    }
    return out;
  }

  // Call after importCoordinatesById + syncFromFlower. The imported positions
  // become the growth reference; the live pose resumes at rest (zero velocity)
  // and, if it was settled when saved, starts asleep.
  restoreLivePose(coords, settled = false) {
    if (!coords || typeof coords !== 'object') return false;
    const n = this.count;
    const ref = {
      x: this.px.slice(), y: this.py.slice(), z: this.pz.slice(), count: n,
      lastX: null, lastY: null, lastZ: null,
    };
    let restored = 0;
    for (const [key, vec] of Object.entries(coords)) {
      const id = Number(key);
      const idx = Number.isInteger(id) && id >= 0 && id < this._idToIdx.length ? this._idToIdx[id] : -1;
      if (idx < 1 || idx >= n || !Array.isArray(vec) || vec.length < 3) continue;
      const x = Number(vec[0]), y = Number(vec[1]), z = Number(vec[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      this.px[idx] = x; this.py[idx] = y; this.pz[idx] = z;
      restored++;
    }
    if (!restored) return false;
    this.prevPx.set(this.px);
    this.prevPy.set(this.py);
    this.prevPz.set(this.pz);
    ref.lastX = this.px.slice();
    ref.lastY = this.py.slice();
    ref.lastZ = this.pz.slice();
    this.reference = ref;
    this.previousReference = null;
    this.accumulator = 0;
    this.wake();
    if (settled) {
      this.sleeping = true;
      this._sleepPose = ref;
      this._sleepVersion = this.solveVersion;
    }
    this._poseRevision++;
    return true;
  }

  // Return to the growth reference (e.g. before re-settling legacy saves).
  discardLivePose() {
    if (!this.reference) return;
    this.px.set(this.reference.x);
    this.py.set(this.reference.y);
    this.pz.set(this.reference.z);
    this.prevPx.set(this.px);
    this.prevPy.set(this.py);
    this.prevPz.set(this.pz);
    this.reference = null;
    this.previousReference = null;
    this.wake();
    this._poseRevision++;
  }

  importCoordinatesById(coords = {}) {
    for (const [key, vec] of Object.entries(coords)) {
      const id = Number(key);
      if (!Number.isInteger(id) || !Array.isArray(vec) || vec.length < 3) continue;
      let idx = id >= 0 && id < this._idToIdx.length ? this._idToIdx[id] : -1;
      if (idx < 0) {
        idx = this.count++;
        this._ensureCapacity(this.count);
        this._setIdIndex(id, idx);
        this.indexToId[idx] = id;
        this.invMass[idx] = id === 0 ? 0 : 1;
      }
      const x = Number(vec[0]) || 0;
      const y = Number(vec[1]) || 0;
      const z = Number(vec[2]) || 0;
      this.px[idx] = x;
      this.py[idx] = y;
      this.pz[idx] = z;
      this.prevPx[idx] = x;
      this.prevPy[idx] = y;
      this.prevPz[idx] = z;
    }
    this._poseRevision++;
    this.wake();
  }
}
