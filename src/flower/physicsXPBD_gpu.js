import { PHYSICS_CONFIG } from './physicsConfig.js';
import { orientTriangleIndices } from './triangleOrientation.js';
import {
  computeMorphogeneticEdgeRestLength,
  computeMorphogeneticHingeRest,
  computeMorphogeneticTriangleRestArea,
  computeMorphogeneticVolumeRelief,
} from './topologyHandoff.js';

function edgeKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

const floatBitsBuffer = new ArrayBuffer(4);
const floatBitsF32 = new Float32Array(floatBitsBuffer);
const floatBitsU32 = new Uint32Array(floatBitsBuffer);

function floatToBits(value) {
  floatBitsF32[0] = finite(value);
  return floatBitsU32[0];
}

function triangleAreaTarget() {
  return (Math.sqrt(3) / 4) * PHYSICS_CONFIG.linkDistance * PHYSICS_CONFIG.linkDistance;
}

function topologySignature(nodeCount, links, triangles) {
  const linkSig = links.map((link) => `${link.source}-${link.target}`).join(',');
  const triSig = triangles.map((tri) => tri.join('-')).join(',');
  return `${nodeCount}|${linkSig}|${triSig}`;
}

function pointFromFlat(pos, index) {
  return {
    x: pos[index * 4],
    y: pos[index * 4 + 1],
    z: pos[index * 4 + 2],
  };
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function length3(v) {
  return Math.hypot(v.x, v.y, v.z);
}

function normalize3(v, fallback = { x: 0, y: 1, z: 0 }) {
  const len = length3(v);
  if (len > 1e-8) return { x: v.x / len, y: v.y / len, z: v.z / len };
  return fallback;
}

function clampVec3(v, maxLength) {
  const len = length3(v);
  if (len <= maxLength || len <= 1e-8) return v;
  const scale = maxLength / len;
  return { x: v.x * scale, y: v.y * scale, z: v.z * scale };
}

function flatCenter(pos, nodeCount) {
  if (!nodeCount) return { x: 0, y: 0, z: 0 };
  let x = 0;
  let y = 0;
  let z = 0;
  for (let i = 0; i < nodeCount; i++) {
    x += pos[i * 4];
    y += pos[i * 4 + 1];
    z += pos[i * 4 + 2];
  }
  return { x: x / nodeCount, y: y / nodeCount, z: z / nodeCount };
}

function triangleArea(a, b, c) {
  return length3(cross(sub(b, a), sub(c, a))) * 0.5;
}

function closestPointOnTriangle(p, a, b, c) {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return addPoint(a, scalePoint(ab, d1 / (d1 - d3)));
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return addPoint(a, scalePoint(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    return addPoint(b, scalePoint(sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6))));
  }
  const denom = 1 / (va + vb + vc);
  return addPoint(a, addPoint(scalePoint(ab, vb * denom), scalePoint(ac, vc * denom)));
}

function surfaceAreaFromTriangles(pos, triangles) {
  let area = 0;
  for (const tri of triangles) {
    area += triangleArea(pointFromFlat(pos, tri[0]), pointFromFlat(pos, tri[1]), pointFromFlat(pos, tri[2]));
  }
  return area;
}

function signedVolumeFromFlat(pos, triangles) {
  let total = 0;
  for (let i = 0; i < triangles.length; i++) {
    const tri = triangles[i];
    const ia = tri[0] * 4;
    const ib = tri[1] * 4;
    const ic = tri[2] * 4;
    const ax = pos[ia], ay = pos[ia + 1], az = pos[ia + 2];
    const bx = pos[ib], by = pos[ib + 1], bz = pos[ib + 2];
    const cx = pos[ic], cy = pos[ic + 1], cz = pos[ic + 2];
    total += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  return total;
}

function signedVolumeFromNodes(nodes, triangles) {
  let total = 0;
  for (const tri of triangles) {
    const a = nodes[tri[0]];
    const b = nodes[tri[1]];
    const c = nodes[tri[2]];
    if (!a || !b || !c) continue;
    total += dot(a, cross(b, c)) / 6;
  }
  return total;
}

function segmentDistanceSq(p1, q1, p2, q2) {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;
  if (a <= 1e-12 && e <= 1e-12) return dot(r, r);
  if (a <= 1e-12) {
    t = Math.max(0, Math.min(1, f / e));
  } else {
    const c = dot(d1, r);
    if (e <= 1e-12) {
      s = Math.max(0, Math.min(1, -c / a));
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      if (denom !== 0) s = Math.max(0, Math.min(1, (b * f - c * e) / denom));
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.max(0, Math.min(1, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.max(0, Math.min(1, (b - c) / a));
      }
    }
  }
  const p = addPoint(p1, scalePoint(d1, s));
  const q = addPoint(p2, scalePoint(d2, t));
  return dot(sub(p, q), sub(p, q));
}

function addPoint(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scalePoint(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function segmentTriangleHit(p0, p1, a, b, c) {
  const epsilon = 1e-7;
  const direction = sub(p1, p0);
  const edge1 = sub(b, a);
  const edge2 = sub(c, a);
  const h = cross(direction, edge2);
  const det = dot(edge1, h);
  if (Math.abs(det) < epsilon) return false;
  const invDet = 1 / det;
  const s = sub(p0, a);
  const u = invDet * dot(s, h);
  if (u <= epsilon || u >= 1 - epsilon) return false;
  const q = cross(s, edge1);
  const v = invDet * dot(direction, q);
  if (v <= epsilon || u + v >= 1 - epsilon) return false;
  const t = invDet * dot(edge2, q);
  return t > epsilon && t < 1 - epsilon;
}

export class PhysicsXPBDGPU {
  constructor(device, options = {}) {
    this.device = device;
    this.options = {
      mode: 'live',
      ...PHYSICS_CONFIG.xpbd,
      gravityStrength: PHYSICS_CONFIG.xpbd.gpuGravityStrength ?? PHYSICS_CONFIG.xpbd.gravityStrength,
      alphaDecay: PHYSICS_CONFIG.xpbd.gpuAlphaDecay ?? PHYSICS_CONFIG.xpbd.alphaDecay,
      ...options,
    };
    this.nodes = [];
    this.links = [];
    this.triangles = [];
    this.hinges = [];
    this.referenceTriangles = [];
    this.triangleIndexes = new Map();
    this.nodeCount = 0;
    this.morphogeneticVolumeRelief = 0;
    this.restVolume = 0;
    this.currentVolume = 0;
    this.graphDistances = [];
    this.alpha = this.options.initialAlpha;
    this.tickCount = 0;
    this.topologySignature = '';
    this.setupPipeline();
  }

  dispose() {
    this.destroyBuffers();
  }

  destroyBuffers() {
    for (const buffer of [
      this.positionBuffer,
      this.nextPositionBuffer,
      this.velocityBuffer,
      this.fixedPositionBuffer,
      this.neighborItemsBuffer,
      this.topologyMetaBuffer,
      this.triangleItemsBuffer,
      this.hingeItemsBuffer,
      this.paramsBuffer,
      this.hashCountsBuffer,
      this.hashEntriesBuffer,
      this.stagingPositionBuffer,
      this.stagingVelocityBuffer,
    ]) {
      try { buffer?.destroy?.(); } catch (error) {}
    }
    this.bindGroup = null;
    this.bindGroupA = null;
    this.bindGroupB = null;
    this.hashBindGroupA = null;
    this.hashBindGroupB = null;
    this.activeBufferIndex = 0;
  }

  setupPipeline() {
    const shader = `
      struct Params {
        nodeCount: u32,
        triangleCount: u32,
        edgeCount: u32,
        hingeCount: u32,
        alpha: f32,
        dtScale: f32,
        linkDistance: f32,
        edgeStrength: f32,
        areaTarget: f32,
        areaStrength: f32,
        hingeStrength: f32,
        gravityY: f32,
        gravityBase: f32,
        gravityMassInfluence: f32,
        velocityDamping: f32,
        maxVelocity: f32,
        gravityPositionBias: f32,
        collisionThickness: f32,
        collisionStrength: f32,
        angularDampingAroundRoot: f32,
        center: vec4f,
        restVolume: f32,
        currentVolume: f32,
        volumeStrength: f32,
        liveCollisionStrength: f32,
        solverTick: f32,
        edgeMaturationTicks: f32,
        growthAnchorStrength: f32,
        growthAnchorTicks: f32,
      }

      @group(0) @binding(0) var<storage, read_write> positions: array<vec4f>;
      @group(0) @binding(1) var<storage, read_write> nextPositions: array<vec4f>;
      @group(0) @binding(2) var<storage, read_write> velocities: array<vec4f>;
      @group(0) @binding(3) var<storage, read> fixedPositions: array<vec4f>;
      @group(0) @binding(4) var<storage, read> neighborItems: array<vec2u>;
      @group(0) @binding(5) var<storage, read_write> topologyMeta: array<vec4u>;
      @group(0) @binding(6) var<storage, read> triangleItems: array<vec4u>;
      @group(0) @binding(7) var<storage, read> hingeItems: array<vec4f>;
      @group(0) @binding(8) var<uniform> params: Params;

      fn isFixed(i: u32) -> bool {
        return fixedPositions[i].w > 0.5;
      }

      fn safeNormalize(v: vec3f, fallbackSeed: f32) -> vec3f {
        let len = length(v);
        if (len > 0.00001) { return v / len; }
        return normalize(vec3f(
          fract(sin(fallbackSeed + 1.0) * 43758.5453) - 0.5,
          fract(sin(fallbackSeed + 7.0) * 24634.6345) - 0.5,
          fract(sin(fallbackSeed + 13.0) * 13421.8465) - 0.5
        ));
      }

      fn previousPosition(i: u32) -> vec3f {
        let packed = topologyMeta[i * 4u + 3u];
        return vec3f(bitcast<f32>(packed.x), bitcast<f32>(packed.y), bitcast<f32>(packed.z));
      }

      fn closestPointOnTriangle(p: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec3f {
        let ab = b - a;
        let ac = c - a;
        let ap = p - a;
        let d1 = dot(ab, ap);
        let d2 = dot(ac, ap);
        if (d1 <= 0.0 && d2 <= 0.0) { return a; }
        let bp = p - b;
        let d3 = dot(ab, bp);
        let d4 = dot(ac, bp);
        if (d3 >= 0.0 && d4 <= d3) { return b; }
        let vc = d1 * d4 - d3 * d2;
        if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) {
          let v = d1 / (d1 - d3);
          return a + ab * v;
        }
        let cp = p - c;
        let d5 = dot(ab, cp);
        let d6 = dot(ac, cp);
        if (d6 >= 0.0 && d5 <= d6) { return c; }
        let vb = d5 * d2 - d1 * d6;
        if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) {
          let w = d2 / (d2 - d6);
          return a + ac * w;
        }
        let va = d3 * d6 - d5 * d4;
        if (va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0) {
          let w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
          return b + (c - b) * w;
        }
        let denom = 1.0 / (va + vb + vc);
        let v = vb * denom;
        let w = vc * denom;
        return a + ab * v + ac * w;
      }

      fn segmentTriangleIntersection(p0: vec3f, p1: vec3f, a: vec3f, b: vec3f, c: vec3f) -> bool {
        let epsilon = 0.000001;
        let direction = p1 - p0;
        let edge1 = b - a;
        let edge2 = c - a;
        let h = cross(direction, edge2);
        let det = dot(edge1, h);
        if (abs(det) < epsilon) { return false; }
        let invDet = 1.0 / det;
        let s = p0 - a;
        let u = invDet * dot(s, h);
        if (u <= epsilon || u >= 1.0 - epsilon) { return false; }
        let q = cross(s, edge1);
        let v = invDet * dot(direction, q);
        if (v <= epsilon || u + v >= 1.0 - epsilon) { return false; }
        let t = invDet * dot(edge2, q);
        return t > epsilon && t < 1.0 - epsilon;
      }

      fn closestSegmentParameters(p1: vec3f, q1: vec3f, p2: vec3f, q2: vec3f) -> vec2f {
        let d1 = q1 - p1;
        let d2 = q2 - p2;
        let r = p1 - p2;
        let a = dot(d1, d1);
        let e = dot(d2, d2);
        let f = dot(d2, r);
        var s = 0.0;
        var t = 0.0;
        if (a <= 0.000000000001 && e <= 0.000000000001) {
          return vec2f(0.0, 0.0);
        }
        if (a <= 0.000000000001) {
          t = clamp(f / e, 0.0, 1.0);
        } else {
          let c = dot(d1, r);
          if (e <= 0.000000000001) {
            s = clamp(-c / a, 0.0, 1.0);
          } else {
            let b = dot(d1, d2);
            let denom = a * e - b * b;
            if (denom != 0.0) {
              s = clamp((b * f - c * e) / denom, 0.0, 1.0);
            }
            t = (b * s + f) / e;
            if (t < 0.0) {
              t = 0.0;
              s = clamp(-c / a, 0.0, 1.0);
            } else if (t > 1.0) {
              t = 1.0;
              s = clamp((b - c) / a, 0.0, 1.0);
            }
          }
        }
        return vec2f(s, t);
      }

      @compute @workgroup_size(64)
      fn integrate(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        let previous = positions[i].xyz;
        topologyMeta[i * 4u + 3u] = vec4u(
          bitcast<u32>(previous.x),
          bitcast<u32>(previous.y),
          bitcast<u32>(previous.z),
          0u
        );
        if (isFixed(i)) {
          positions[i] = vec4f(fixedPositions[i].xyz, 1.0);
          nextPositions[i] = positions[i];
          velocities[i] = vec4f(0.0, 0.0, 0.0, velocities[i].w);
          return;
        }
        let mass = max(1.0, velocities[i].w);
        var velocity = velocities[i].xyz;
        velocity.y += (params.gravityY - positions[i].y) * (params.gravityBase + mass * params.gravityMassInfluence) * params.alpha;
        let radialFromRoot = positions[i].xyz - fixedPositions[0].xyz;
        let radius2 = dot(radialFromRoot, radialFromRoot);
        if (radius2 > 0.000001 && params.angularDampingAroundRoot > 0.0) {
          let radialVelocity = radialFromRoot * (dot(velocity, radialFromRoot) / radius2);
          let tangentialVelocity = velocity - radialVelocity;
          velocity = radialVelocity + tangentialVelocity * (1.0 - clamp(params.angularDampingAroundRoot, 0.0, 1.0));
        }
        let speed = length(velocity);
        if (speed > params.maxVelocity) {
          velocity *= params.maxVelocity / speed;
        }
        var next = positions[i].xyz + velocity * params.dtScale;
        let growthMeta = topologyMeta[i * 4u + 2u];
        if (growthMeta.z > 0u && params.solverTick < params.growthAnchorTicks) {
          let fade = 1.0 - clamp(params.solverTick / max(1.0, params.growthAnchorTicks), 0.0, 1.0);
          next = mix(next, fixedPositions[i].xyz, params.growthAnchorStrength * fade);
          velocity *= 1.0 - params.growthAnchorStrength * fade;
        }
        positions[i] = vec4f(next, 0.0);
        nextPositions[i] = positions[i];
        velocities[i] = vec4f(velocity, mass);
      }

      @compute @workgroup_size(64)
      fn solveEdges(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        let top = topologyMeta[i * 4u];
        let start = top.x;
        let count = top.y;
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let itemIndex = start + k * 2u;
          let edge = neighborItems[itemIndex];
          let edgeMeta = neighborItems[itemIndex + 1u];
          let j = edge.x;
          let startLength = bitcast<f32>(edge.y);
          let targetRestLength = bitcast<f32>(edgeMeta.x);
          let maturity = clamp(params.solverTick / max(1.0, params.edgeMaturationTicks), 0.0, 1.0);
          let matureLength = mix(startLength, targetRestLength, maturity * maturity * (3.0 - 2.0 * maturity));
          let delta = p - positions[j].xyz;
          let n = safeNormalize(delta, f32(i + j));
          let dist = max(length(delta), 0.0001);
          let tolerance = targetRestLength * 0.15;
          let targetLength = clamp(dist, max(0.001, matureLength - tolerance), matureLength + tolerance);
          let mass = max(1.0, velocities[i].w);
          let mobility = 1.0 / (1.0 + max(0.0, mass - 1.0) * 0.04);
          correction += -n * (dist - targetLength) * params.edgeStrength * mobility / max(1.0, f32(count));
        }
        nextPositions[i] = vec4f(p + correction, 0.0);
      }

      @compute @workgroup_size(64)
      fn solveAreas(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        let top = topologyMeta[i * 4u];
        let start = top.z;
        let count = top.w;
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let itemIndex = start + k * 2u;
          let tri = triangleItems[itemIndex];
          let triMeta = triangleItems[itemIndex + 1u];
          let ia = tri.x;
          let ib = tri.y;
          let ic = tri.z;
          let a = positions[ia].xyz;
          let b = positions[ib].xyz;
          let c = positions[ic].xyz;
          let normalRaw = cross(b - a, c - a);
          let previousRaw = cross(
            previousPosition(ib) - previousPosition(ia),
            previousPosition(ic) - previousPosition(ia)
          );
          let unit = safeNormalize(previousRaw, f32(ia + ib + ic));
          let area = 0.5 * dot(normalRaw, unit);
          var grad = vec3f(0.0);
          if (i == ia) {
            grad = cross(b - c, unit) * 0.5;
          } else if (i == ib) {
            grad = cross(c - a, unit) * 0.5;
          } else {
            grad = cross(a - b, unit) * 0.5;
          }
          let denom = max(dot(grad, grad), 0.0001);
          let mass = max(1.0, velocities[i].w);
          let mobility = 1.0 / (1.0 + max(0.0, mass - 1.0) * 0.04);
          let startArea = bitcast<f32>(tri.w);
          let targetArea = bitcast<f32>(triMeta.x);
          let maturity = clamp(params.solverTick / max(1.0, params.edgeMaturationTicks), 0.0, 1.0);
          let areaTarget = mix(startArea, targetArea, maturity * maturity * (3.0 - 2.0 * maturity));
          correction += -grad * ((area - areaTarget) / denom) * params.areaStrength * mobility / max(1.0, f32(count));
        }
        nextPositions[i] = vec4f(p + correction, 0.0);
      }

      @compute @workgroup_size(64)
      fn solveHinges(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        let top = topologyMeta[i * 4u + 1u];
        let start = top.x;
        let count = top.y;
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let itemIndex = start + k * 2u;
          let hinge = hingeItems[itemIndex];
          let hingeMeta = hingeItems[itemIndex + 1u];
          let a = u32(hinge.x + 0.5);
          let b = u32(hinge.y + 0.5);
          let other = select(a, b, i == a);
          let delta = p - positions[other].xyz;
          let n = safeNormalize(delta, f32(i + other));
          let dist = max(length(delta), 0.0001);
          let mass = max(1.0, velocities[i].w);
          let mobility = 1.0 / (1.0 + max(0.0, mass - 1.0) * 0.04);
          let maturity = clamp(params.solverTick / max(1.0, params.edgeMaturationTicks), 0.0, 1.0);
          let hingeTarget = mix(hinge.w, hinge.z, maturity * maturity * (3.0 - 2.0 * maturity));
          correction += -n * (dist - hingeTarget) * params.hingeStrength * mobility / max(1.0, f32(count));
        }
        nextPositions[i] = vec4f(p + correction, 0.0);
      }

      @compute @workgroup_size(64)
      fn solveVolume(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i) || params.volumeStrength <= 0.0 || abs(params.restVolume) <= 0.000001) {
          nextPositions[i] = positions[i];
          return;
        }
        let top = topologyMeta[i * 4u];
        let start = top.z;
        let count = top.w;
        var gradient = vec3f(0.0);
        for (var k = 0u; k < count; k++) {
          let tri = triangleItems[start + k * 2u];
          let ia = tri.x;
          let ib = tri.y;
          let ic = tri.z;
          let a = positions[ia].xyz;
          let b = positions[ib].xyz;
          let c = positions[ic].xyz;
          if (i == ia) {
            gradient += cross(b, c) / 6.0;
          } else if (i == ib) {
            gradient += cross(c, a) / 6.0;
          } else {
            gradient += cross(a, b) / 6.0;
          }
        }
        let denom = max(dot(gradient, gradient), 0.0001);
        let error = params.currentVolume - params.restVolume;
        let clampedError = clamp(error, -params.linkDistance * params.linkDistance * params.linkDistance, params.linkDistance * params.linkDistance * params.linkDistance);
        let mass = max(1.0, velocities[i].w);
        let mobility = 1.0 / (1.0 + max(0.0, mass - 1.0) * 0.04);
        let correction = -gradient * (clampedError / denom) * params.volumeStrength * mobility / max(1.0, f32(count));
        nextPositions[i] = vec4f(positions[i].xyz + correction, 0.0);
      }

      @compute @workgroup_size(64)
      fn solveNearbyTriangles(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        let top = topologyMeta[i * 4u + 1u];
        let start = top.z;
        let count = top.w;
        var correction = vec3f(0.0);
        var hits = 0u;
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let tri = triangleItems[start + k * 2u];
          let ia = tri.x;
          let ib = tri.y;
          let ic = tri.z;
          if (ia == i || ib == i || ic == i) { continue; }
          let a = positions[ia].xyz;
          let b = positions[ib].xyz;
          let c = positions[ic].xyz;
          let closest = closestPointOnTriangle(p, a, b, c);
          let delta = p - closest;
          let dist = length(delta);
          if (dist < params.collisionThickness) {
            var normal = safeNormalize(cross(b - a, c - a), f32(ia + ib + ic));
            if (dist > 0.0001 && dot(delta, normal) >= 0.0) {
              normal = delta / dist;
            }
            correction += normal * (params.collisionThickness - dist) * params.liveCollisionStrength;
            hits += 1u;
          }
          let edgeStart = topologyMeta[i * 4u];
          let edgeCount = edgeStart.y;
          for (var edgeK = 0u; edgeK < edgeCount; edgeK++) {
            let j = neighborItems[edgeStart.x + edgeK * 2u].x;
            if (ia == j || ib == j || ic == j) { continue; }
            let other = positions[j].xyz;
            if (segmentTriangleIntersection(p, other, a, b, c)) {
              let sideNormal = safeNormalize(cross(b - a, c - a), f32(ia + ib + ic + i + j));
              correction += sideNormal * params.collisionThickness * params.liveCollisionStrength;
              hits += 1u;
            }
          }
        }
        nextPositions[i] = vec4f(p + correction / max(1.0, f32(hits)), 0.0);
      }

      @compute @workgroup_size(64)
      fn solveEdgeEdges(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i) || params.liveCollisionStrength <= 0.0) {
          nextPositions[i] = positions[i];
          return;
        }
        let top = topologyMeta[i * 4u + 2u];
        let start = top.x;
        let count = top.y;
        var correction = vec3f(0.0);
        var hits = 0u;
        let thickness = params.collisionThickness;
        for (var k = 0u; k < count; k++) {
          let candidate = triangleItems[start + k];
          let aIndex = candidate.x;
          let bIndex = candidate.y;
          let cIndex = candidate.z;
          let dIndex = candidate.w;
          let a = positions[aIndex].xyz;
          let b = positions[bIndex].xyz;
          let c = positions[cIndex].xyz;
          let d = positions[dIndex].xyz;
          let st = closestSegmentParameters(a, b, c, d);
          let p = a + (b - a) * st.x;
          let q = c + (d - c) * st.y;
          let delta = p - q;
          let dist = length(delta);
          if (dist >= thickness) { continue; }
          let normal = safeNormalize(delta, f32(aIndex + bIndex + cIndex + dIndex));
          var weight = 0.0;
          var sign = 1.0;
          if (i == aIndex) {
            weight = 1.0 - st.x;
          } else if (i == bIndex) {
            weight = st.x;
          } else if (i == cIndex) {
            weight = 1.0 - st.y;
            sign = -1.0;
          } else if (i == dIndex) {
            weight = st.y;
            sign = -1.0;
          }
          correction += normal * sign * (thickness - dist) * weight * params.liveCollisionStrength;
          hits += 1u;
        }
        nextPositions[i] = vec4f(positions[i].xyz + correction / max(1.0, f32(hits)), 0.0);
      }

      @compute @workgroup_size(64)
      fn solveConstraints(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        let p = positions[i].xyz;
        let mass = max(1.0, velocities[i].w);
        let mobility = 1.0 / (1.0 + max(0.0, mass - 1.0) * 0.04);
        let maturity = clamp(params.solverTick / max(1.0, params.edgeMaturationTicks), 0.0, 1.0);
        let smoothMaturity = maturity * maturity * (3.0 - 2.0 * maturity);

        let top0 = topologyMeta[i * 4u];
        let edgeStart = top0.x;
        let edgeCount = top0.y;
        var edgeCorr = vec3f(0.0);
        for (var k = 0u; k < edgeCount; k++) {
          let itemIndex = edgeStart + k * 2u;
          let edge = neighborItems[itemIndex];
          let edgeMeta = neighborItems[itemIndex + 1u];
          let j = edge.x;
          let startLength = bitcast<f32>(edge.y);
          let targetRestLength = bitcast<f32>(edgeMeta.x);
          let matureLength = mix(startLength, targetRestLength, smoothMaturity);
          let delta = p - positions[j].xyz;
          let n = safeNormalize(delta, f32(i + j));
          let dist = max(length(delta), 0.0001);
          let tolerance = targetRestLength * 0.15;
          let targetLength = clamp(dist, max(0.001, matureLength - tolerance), matureLength + tolerance);
          edgeCorr += -n * (dist - targetLength) * params.edgeStrength * mobility / max(1.0, f32(edgeCount));
        }

        let triStart = top0.z;
        let triCount = top0.w;
        var areaCorr = vec3f(0.0);
        for (var k = 0u; k < triCount; k++) {
          let itemIndex = triStart + k * 2u;
          let tri = triangleItems[itemIndex];
          let triMeta = triangleItems[itemIndex + 1u];
          let ia = tri.x;
          let ib = tri.y;
          let ic = tri.z;
          let a = positions[ia].xyz;
          let b = positions[ib].xyz;
          let c = positions[ic].xyz;
          let normalRaw = cross(b - a, c - a);
          let previousRaw = cross(
            previousPosition(ib) - previousPosition(ia),
            previousPosition(ic) - previousPosition(ia)
          );
          let unit = safeNormalize(previousRaw, f32(ia + ib + ic));
          let area = 0.5 * dot(normalRaw, unit);
          var grad = vec3f(0.0);
          if (i == ia) {
            grad = cross(b - c, unit) * 0.5;
          } else if (i == ib) {
            grad = cross(c - a, unit) * 0.5;
          } else {
            grad = cross(a - b, unit) * 0.5;
          }
          let denom = max(dot(grad, grad), 0.0001);
          let startArea = bitcast<f32>(tri.w);
          let targetArea = bitcast<f32>(triMeta.x);
          let areaTarget = mix(startArea, targetArea, smoothMaturity);
          areaCorr += -grad * ((area - areaTarget) / denom) * params.areaStrength * mobility / max(1.0, f32(triCount));
        }

        let top1 = topologyMeta[i * 4u + 1u];
        let hingeStart = top1.x;
        let hingeCount = top1.y;
        var hingeCorr = vec3f(0.0);
        for (var k = 0u; k < hingeCount; k++) {
          let itemIndex = hingeStart + k * 2u;
          let hinge = hingeItems[itemIndex];
          let a = u32(hinge.x + 0.5);
          let b = u32(hinge.y + 0.5);
          let other = select(a, b, i == a);
          let delta = p - positions[other].xyz;
          let n = safeNormalize(delta, f32(i + other));
          let dist = max(length(delta), 0.0001);
          let hingeTarget = mix(hinge.w, hinge.z, smoothMaturity);
          hingeCorr += -n * (dist - hingeTarget) * params.hingeStrength * mobility / max(1.0, f32(hingeCount));
        }

        let totalCorr = edgeCorr + areaCorr * 0.65 + hingeCorr * 0.65;
        let maxCorr = params.linkDistance * 0.45;
        let corrLen = length(totalCorr);
        let clampedCorr = select(totalCorr, totalCorr * (maxCorr / max(corrLen, 0.0001)), corrLen > maxCorr);
        nextPositions[i] = vec4f(p + clampedCorr, 0.0);
      }

      @compute @workgroup_size(64)
      fn finalizeVelocity(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          positions[i] = vec4f(fixedPositions[i].xyz, 1.0);
          velocities[i] = vec4f(0.0, 0.0, 0.0, velocities[i].w);
          return;
        }
        let previous = previousPosition(i);
        let current = positions[i].xyz;
        velocities[i] = vec4f((current - previous) * params.velocityDamping, velocities[i].w);
      }

      @compute @workgroup_size(64)
      fn commit(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          positions[i] = vec4f(fixedPositions[i].xyz, 1.0);
          velocities[i] = vec4f(0.0, 0.0, 0.0, velocities[i].w);
          return;
        }
        let previous = positions[i].xyz;
        let next = nextPositions[i].xyz;
        positions[i] = vec4f(next, 0.0);
        velocities[i] = vec4f((next - previous) * params.velocityDamping, velocities[i].w);
      }
    `;

    const hashShader = `
      const HASH_BUCKETS: u32 = 4096u;
      const HASH_MASK: u32 = 4095u;
      const HASH_SLOTS: u32 = 8u;

      struct Params {
        nodeCount: u32,
        triangleCount: u32,
        edgeCount: u32,
        hingeCount: u32,
        alpha: f32,
        dtScale: f32,
        linkDistance: f32,
        edgeStrength: f32,
        areaTarget: f32,
        areaStrength: f32,
        hingeStrength: f32,
        gravityY: f32,
        gravityBase: f32,
        gravityMassInfluence: f32,
        velocityDamping: f32,
        maxVelocity: f32,
        gravityPositionBias: f32,
        collisionThickness: f32,
        collisionStrength: f32,
        angularDampingAroundRoot: f32,
        center: vec4f,
        restVolume: f32,
        currentVolume: f32,
        volumeStrength: f32,
        liveCollisionStrength: f32,
        solverTick: f32,
        edgeMaturationTicks: f32,
        growthAnchorStrength: f32,
        growthAnchorTicks: f32,
      }

      @group(0) @binding(0) var<storage, read> positions: array<vec4f>;
      @group(0) @binding(1) var<storage, read_write> nextPositions: array<vec4f>;
      @group(0) @binding(2) var<storage, read> fixedPositions: array<vec4f>;
      @group(0) @binding(3) var<storage, read> neighborItems: array<vec2u>;
      @group(0) @binding(4) var<storage, read> topologyMeta: array<vec4u>;
      @group(0) @binding(5) var<storage, read_write> hashCounts: array<atomic<u32>>;
      @group(0) @binding(6) var<storage, read_write> hashEntries: array<u32>;
      @group(0) @binding(7) var<uniform> params: Params;

      fn hashCell(cx: i32, cy: i32, cz: i32) -> u32 {
        let hx = bitcast<u32>(cx) * 73856093u;
        let hy = bitcast<u32>(cy) * 19349663u;
        let hz = bitcast<u32>(cz) * 83492791u;
        return (hx ^ hy ^ hz) & HASH_MASK;
      }

      fn isDirectNeighbor(i: u32, j: u32) -> bool {
        let top = topologyMeta[i * 4u];
        let start = top.x;
        let count = top.y;
        for (var k = 0u; k < count; k++) {
          if (neighborItems[start + k * 2u].x == j) { return true; }
        }
        return false;
      }

      fn safeNormalize(v: vec3f, fallbackSeed: f32) -> vec3f {
        let len = length(v);
        if (len > 0.00001) { return v / len; }
        return normalize(vec3f(
          fract(sin(fallbackSeed + 1.0) * 43758.5453) - 0.5,
          fract(sin(fallbackSeed + 7.0) * 24634.6345) - 0.5,
          fract(sin(fallbackSeed + 13.0) * 13421.8465) - 0.5
        ));
      }

      @compute @workgroup_size(64)
      fn clearHash(@builtin(global_invocation_id) id: vec3u) {
        let h = id.x;
        if (h >= HASH_BUCKETS) { return; }
        atomicStore(&hashCounts[h], 0u);
      }

      @compute @workgroup_size(64)
      fn buildHash(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        let cellSize = max(params.linkDistance * 0.85, max(params.collisionThickness * 1.5, 4.0));
        let p = positions[i].xyz;
        let cx = i32(floor(p.x / cellSize));
        let cy = i32(floor(p.y / cellSize));
        let cz = i32(floor(p.z / cellSize));
        let h = hashCell(cx, cy, cz);
        let slot = atomicAdd(&hashCounts[h], 1u);
        if (slot < HASH_SLOTS) {
          hashEntries[h * HASH_SLOTS + slot] = i;
        }
      }

      @compute @workgroup_size(64)
      fn solveSpatialRepulsion(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (fixedPositions[i].w > 0.5) {
          nextPositions[i] = positions[i];
          return;
        }
        let minDist = max(params.collisionThickness * 1.25, params.linkDistance * 0.55);
        let cellSize = max(params.linkDistance * 0.85, max(params.collisionThickness * 1.5, 4.0));
        let p = positions[i].xyz;
        let cx = i32(floor(p.x / cellSize));
        let cy = i32(floor(p.y / cellSize));
        let cz = i32(floor(p.z / cellSize));
        var correction = vec3f(0.0);
        var hits = 0u;
        for (var dx = -1; dx <= 1; dx++) {
          for (var dy = -1; dy <= 1; dy++) {
            for (var dz = -1; dz <= 1; dz++) {
              let h = hashCell(cx + dx, cy + dy, cz + dz);
              let count = min(atomicLoad(&hashCounts[h]), HASH_SLOTS);
              let base = h * HASH_SLOTS;
              for (var s = 0u; s < count; s++) {
                let j = hashEntries[base + s];
                if (j == i || j >= params.nodeCount) { continue; }
                let delta = p - positions[j].xyz;
                let dist2 = dot(delta, delta);
                if (dist2 >= minDist * minDist) { continue; }
                if (isDirectNeighbor(i, j)) { continue; }
                let dist = sqrt(max(dist2, 0.000001));
                let n = safeNormalize(delta, f32(i * 31u + j * 17u));
                let push = min(params.linkDistance * 0.08, (minDist - dist) * 0.16);
                correction += n * push;
                hits += 1u;
              }
            }
          }
        }
        let scaled = correction / max(1.0, f32(hits));
        nextPositions[i] = vec4f(p + scaled, 0.0);
      }
    `;

    const module = this.device.createShaderModule({ code: shader });
    this.bindGroupLayout = this.device.createBindGroupLayout({
      entries: Array.from({ length: 9 }, (_, binding) => ({
        binding,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: binding === 8 ? 'uniform' : (binding <= 2 || binding === 5 ? 'storage' : 'read-only-storage') },
      })),
    });
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [this.bindGroupLayout] });
    const pipeline = (entryPoint) => this.device.createComputePipeline({ layout, compute: { module, entryPoint } });
    this.integratePipeline = pipeline('integrate');
    this.solveConstraintsPipeline = pipeline('solveConstraints');
    this.solveEdgesPipeline = pipeline('solveEdges');
    this.solveAreasPipeline = pipeline('solveAreas');
    this.solveHingesPipeline = pipeline('solveHinges');
    this.solveVolumePipeline = pipeline('solveVolume');
    this.solveNearbyTrianglesPipeline = pipeline('solveNearbyTriangles');
    this.solveEdgeEdgesPipeline = pipeline('solveEdgeEdges');
    this.finalizeVelocityPipeline = pipeline('finalizeVelocity');
    this.commitPipeline = pipeline('commit');

    const hashModule = this.device.createShaderModule({ code: hashShader });
    this.hashBindGroupLayout = this.device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ],
    });
    const hashLayout = this.device.createPipelineLayout({ bindGroupLayouts: [this.hashBindGroupLayout] });
    const hashPipeline = (entryPoint) => this.device.createComputePipeline({ layout: hashLayout, compute: { module: hashModule, entryPoint } });
    this.clearHashPipeline = hashPipeline('clearHash');
    this.buildHashPipeline = hashPipeline('buildHash');
    this.solveSpatialRepulsionPipeline = hashPipeline('solveSpatialRepulsion');
  }

  init(nodes = [], links = [], indices = []) {
    const hadBuffers = Boolean(this.bindGroup);
    const nextNodes = nodes.map((node, index) => ({ ...node, index }));
    const nextNodeCount = nextNodes.length;
    const nextLinks = this.normalizeLinks(links, nextNodeCount, nextNodes);
    const nextTriangles = this.buildTriangles(indices, nextNodeCount, nextNodes);
    const nextSignature = topologySignature(nextNodeCount, nextLinks, nextTriangles);

    this.nodes = nextNodes;
    this.nodeCount = nextNodeCount;
    this.links = nextLinks;
    this.triangles = nextTriangles;
    this.triangleIndexes = new Map(this.triangles.map((tri, index) => [tri, index]));
    this.hinges = this.buildHinges();
    const cpuRepairMaxNodes = Math.max(0, Math.round(this.options.gpuCpuRepairMaxNodes ?? 128));
    const useCpuCollisionLists = this.options.gpuSpatialHashEnabled === false
      || nextNodeCount <= cpuRepairMaxNodes
      || this.options.gpuReadbackShellInflationEnabled === true;
    this.graphDistances = useCpuCollisionLists ? this.buildGraphDistances(2) : null;
    this.morphogeneticVolumeRelief = computeMorphogeneticVolumeRelief(this.nodes);
    this.currentVolume = this.computeSignedVolume();

    if (this.bindGroup && this.topologySignature === nextSignature) {
      this.writeHandoffState();
      this.currentVolume = this.computeSignedVolume();
      this.alpha = Math.max(this.alpha || 0, this.options.growthAlpha);
      return;
    }

    this.destroyBuffers();
    this.topologySignature = nextSignature;
    this.referenceTriangles = useCpuCollisionLists ? this.buildReferenceTriangles() : [];
    this.restVolume = this.computeTargetVolume();

    const { positions, velocities, fixedPositions } = this.buildDynamicArrays();
    const adjacency = this.buildAdjacency(this.links);
    const triangleIncidence = this.buildTriangleIncidence(this.triangles);
    const emptyBuckets = () => this.flattenVec4UBuckets(Array.from({ length: this.nodeCount }, () => []));
    const triangleCollision = useCpuCollisionLists ? this.buildTriangleCollisionCandidates() : emptyBuckets();
    const edgeEdgeCollision = useCpuCollisionLists ? this.buildEdgeEdgeCollisionCandidates() : emptyBuckets();
    const hingeIncidence = this.buildHingeIncidence(this.hinges);
    const triangleItems = this.concatVec4U(triangleIncidence.items, triangleCollision.items, edgeEdgeCollision.items);
    const collisionOffsetBase = triangleIncidence.items.length / 4;
    const edgeEdgeOffsetBase = collisionOffsetBase + (triangleCollision.items.length / 4);
    const topologyMeta = this.buildTopologyMeta(adjacency, triangleIncidence, triangleCollision, collisionOffsetBase, hingeIncidence, edgeEdgeCollision, edgeEdgeOffsetBase);

    this.positionBuffer = this.createStorageBuffer(positions, GPUBufferUsage.COPY_SRC);
    this.nextPositionBuffer = this.createStorageBuffer(positions, GPUBufferUsage.COPY_SRC);
    this.velocityBuffer = this.createStorageBuffer(velocities, GPUBufferUsage.COPY_SRC);
    this.fixedPositionBuffer = this.createStorageBuffer(fixedPositions);
    this.neighborItemsBuffer = this.createStorageBuffer(adjacency.items);
    this.topologyMetaBuffer = this.createStorageBuffer(topologyMeta);
    this.triangleItemsBuffer = this.createStorageBuffer(triangleItems);
    this.hingeItemsBuffer = this.createStorageBuffer(hingeIncidence.items);
    this.paramsBuffer = this.device.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.hashCountsBuffer = this.device.createBuffer({
      size: 4096 * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.hashEntriesBuffer = this.device.createBuffer({
      size: 4096 * 8 * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.stagingPositionBuffer = this.device.createBuffer({
      size: Math.max(16, this.nodeCount * 16),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    this.stagingVelocityBuffer = null;
    this.activeBufferIndex = 0;
    this.createBindGroup();
    if (!hadBuffers) this.alpha = Math.max(this.alpha || 0, this.options.initialAlpha);
    this.tickCount = 0;
    this.readbackCount = 0;
  }

  buildDynamicArrays() {
    const positions = new Float32Array(Math.max(1, this.nodeCount) * 4);
    const velocities = new Float32Array(Math.max(1, this.nodeCount) * 4);
    const fixedPositions = new Float32Array(Math.max(1, this.nodeCount) * 4);
    for (let i = 0; i < this.nodeCount; i++) {
      const node = this.nodes[i];
      const isFixed = node.fx !== undefined || node.fy !== undefined || node.fz !== undefined;
      const x = finite(node.x);
      const y = finite(node.y);
      const z = finite(node.z);
      positions[i * 4] = x;
      positions[i * 4 + 1] = y;
      positions[i * 4 + 2] = z;
      positions[i * 4 + 3] = isFixed ? 1 : 0;
      velocities[i * 4] = finite(node.vx);
      velocities[i * 4 + 1] = finite(node.vy);
      velocities[i * 4 + 2] = finite(node.vz);
      velocities[i * 4 + 3] = Math.max(1, finite(node.mass, 1));
      fixedPositions[i * 4] = finite(node.fx, x);
      fixedPositions[i * 4 + 1] = finite(node.fy, y);
      fixedPositions[i * 4 + 2] = finite(node.fz, z);
      fixedPositions[i * 4 + 3] = isFixed ? 1 : 0;
    }
    return { positions, velocities, fixedPositions };
  }

  writeDynamicState() {
    const { positions, velocities, fixedPositions } = this.buildDynamicArrays();
    this.device.queue.writeBuffer(this.positionBuffer, 0, positions);
    this.device.queue.writeBuffer(this.nextPositionBuffer, 0, positions);
    this.device.queue.writeBuffer(this.velocityBuffer, 0, velocities);
    this.device.queue.writeBuffer(this.fixedPositionBuffer, 0, fixedPositions);
  }

  writeHandoffState() {
    const { velocities, fixedPositions } = this.buildDynamicArrays();
    for (let i = 0; i < this.nodeCount; i++) {
      velocities[i * 4] = 0;
      velocities[i * 4 + 1] = 0;
      velocities[i * 4 + 2] = 0;
    }
    this.device.queue.writeBuffer(this.velocityBuffer, 0, velocities);
    this.device.queue.writeBuffer(this.fixedPositionBuffer, 0, fixedPositions);
  }

  normalizeLinks(links, nodeCount = this.nodeCount, nodes = this.nodes) {
    const seen = new Set();
    const result = [];
    for (const link of links || []) {
      const source = link.source;
      const target = link.target;
      if (!Number.isInteger(source) || !Number.isInteger(target)) continue;
      if (source < 0 || target < 0 || source >= nodeCount || target >= nodeCount || source === target) continue;
      const key = edgeKey(source, target);
      if (seen.has(key)) continue;
      seen.add(key);
      const targetRestLength = Math.max(
        0.001,
        Number.isFinite(link.restLength)
          ? link.restLength
          : computeMorphogeneticEdgeRestLength(nodes[source], nodes[target], PHYSICS_CONFIG.linkDistance),
      );
      result.push({
        source,
        target,
        targetRestLength,
        growthRestLength: Math.max(0.001, finite(link.growthRestLength, targetRestLength)),
      });
    }
    return result;
  }

  buildTriangles(indices = [], nodeCount = this.nodeCount, nodes = this.nodes || []) {
    const result = [];
    const orientedIndices = orientTriangleIndices(nodes, indices);
    for (let i = 0; i + 2 < orientedIndices.length; i += 3) {
      const tri = [orientedIndices[i], orientedIndices[i + 1], orientedIndices[i + 2]];
      if (tri.every((index) => Number.isInteger(index) && index >= 0 && index < nodeCount)) result.push(tri);
    }
    return result;
  }

  buildHinges() {
    const facesByEdge = new Map();
    this.triangles.forEach((tri) => {
      for (const [a, b, opposite] of [[tri[0], tri[1], tri[2]], [tri[1], tri[2], tri[0]], [tri[2], tri[0], tri[1]]]) {
        const key = edgeKey(a, b);
        const bucket = facesByEdge.get(key) || [];
        bucket.push({ opposite, e0: a, e1: b });
        facesByEdge.set(key, bucket);
      }
    });
    const linkKeys = new Set(this.links.map((link) => edgeKey(link.source, link.target)));
    const result = [];
    for (const faces of facesByEdge.values()) {
      if (faces.length !== 2 || faces[0].opposite === faces[1].opposite) continue;
      const oppositeA = faces[0].opposite;
      const oppositeB = faces[1].opposite;
      const e0 = faces[0].e0;
      const e1 = faces[0].e1;
      const flipSign = faces[1].e0 === e1 ? 1 : -1;
      const linkedOpposites = linkKeys.has(edgeKey(oppositeA, oppositeB));
      const a = this.nodes[oppositeA];
      const b = this.nodes[oppositeB];
      const { restLength: rest, curvature } = computeMorphogeneticHingeRest(
        a,
        b,
        this.nodes[e0],
        this.nodes[e1],
        linkedOpposites,
        PHYSICS_CONFIG.linkDistance,
      );
      const current = Math.hypot(
        finite(a?.x) - finite(b?.x),
        finite(a?.y) - finite(b?.y),
        finite(a?.z) - finite(b?.z),
      );
      const start = a?.growthPatch || b?.growthPatch ? Math.max(0.001, current) : rest;
      result.push([oppositeA, oppositeB, rest, start, e0, e1, curvature, flipSign]);
    }
    return result;
  }

  buildReferenceTriangles() {
    return this.triangles.map((tri) => {
      const a = this.nodes[tri[0]];
      const b = this.nodes[tri[1]];
      const c = this.nodes[tri[2]];
      const raw = cross(sub(b, a), sub(c, a));
      const carried = tri.reduce((normal, index) => ({
        x: normal.x + finite(this.nodes[index]?.referenceNormalX),
        y: normal.y + finite(this.nodes[index]?.referenceNormalY),
        z: normal.z + finite(this.nodes[index]?.referenceNormalZ),
      }), { x: 0, y: 0, z: 0 });
      return {
        normal: length3(carried) > 1e-6 ? normalize3(carried) : normalize3(raw),
        area2: Math.max(1e-6, length3(raw)),
      };
    });
  }

  computeSignedVolume() {
    return signedVolumeFromNodes(this.nodes, this.triangles);
  }

  computeTargetVolume() {
    return this.computeSignedVolume();
  }

  buildAdjacency(links) {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    for (const link of links) {
      const growthBits = floatToBits(link.growthRestLength);
      const targetBits = floatToBits(link.targetRestLength ?? PHYSICS_CONFIG.linkDistance);
      buckets[link.source].push([link.target, growthBits, targetBits]);
      buckets[link.target].push([link.source, growthBits, targetBits]);
    }
    const offsets = new Uint32Array(Math.max(1, this.nodeCount));
    const counts = new Uint32Array(Math.max(1, this.nodeCount));
    const total = buckets.reduce((sum, bucket) => sum + bucket.length, 0);
    const items = new Uint32Array(Math.max(1, total * 2) * 2);
    let cursor = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      offsets[i] = cursor;
      counts[i] = buckets[i].length;
      for (const [neighbor, growthBits, targetBits] of buckets[i]) {
        items[cursor * 2] = neighbor;
        items[cursor * 2 + 1] = growthBits;
        items[(cursor + 1) * 2] = targetBits;
        items[(cursor + 1) * 2 + 1] = 0;
        cursor += 2;
      }
    }
    return { offsets, counts, items };
  }

  buildGraphDistances(maxDepth = 2) {
    const distances = Array.from({ length: this.nodeCount }, () => new Map());
    const adjacency = Array.from({ length: this.nodeCount }, () => []);
    for (const link of this.links) {
      adjacency[link.source]?.push(link.target);
      adjacency[link.target]?.push(link.source);
    }
    for (let start = 0; start < this.nodeCount; start++) {
      distances[start].set(start, 0);
      const queue = [{ index: start, distance: 0 }];
      for (let cursor = 0; cursor < queue.length; cursor++) {
        const item = queue[cursor];
        if (item.distance >= maxDepth) continue;
        for (const next of adjacency[item.index] || []) {
          if (distances[start].has(next)) continue;
          distances[start].set(next, item.distance + 1);
          queue.push({ index: next, distance: item.distance + 1 });
        }
      }
    }
    return distances;
  }

  isGraphLocal(distances, a, b, maxDepth = 2) {
    return (distances[a]?.get(b) ?? Infinity) <= maxDepth;
  }

  buildRestAreas(triangles = this.triangles) {
    return triangles.map((tri) => computeMorphogeneticTriangleRestArea(
      this.nodes[tri[0]],
      this.nodes[tri[1]],
      this.nodes[tri[2]],
      PHYSICS_CONFIG.linkDistance,
    ));
  }

  buildTriangleIncidence(triangles) {
    const restAreas = this.buildRestAreas(triangles);
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    triangles.forEach((tri, triIndex) => {
      const a = this.nodes[tri[0]];
      const b = this.nodes[tri[1]];
      const c = this.nodes[tri[2]];
      const targetArea = restAreas[triIndex] ?? triangleAreaTarget();
      const startArea = a?.growthPatch || b?.growthPatch || c?.growthPatch
        ? triangleArea(a, b, c)
        : targetArea;
      const item = [
        tri[0],
        tri[1],
        tri[2],
        floatToBits(Math.max(0.001, startArea)),
        floatToBits(Math.max(0.001, targetArea)),
      ];
      for (const index of tri) buckets[index]?.push(item);
    });
    const offsets = new Uint32Array(Math.max(1, this.nodeCount));
    const counts = new Uint32Array(Math.max(1, this.nodeCount));
    const total = buckets.reduce((sum, bucket) => sum + bucket.length, 0);
    const items = new Uint32Array(Math.max(1, total * 2) * 4);
    let cursor = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      offsets[i] = cursor;
      counts[i] = buckets[i].length;
      for (const item of buckets[i]) {
        items[cursor * 4] = item[0];
        items[cursor * 4 + 1] = item[1];
        items[cursor * 4 + 2] = item[2];
        items[cursor * 4 + 3] = item[3];
        items[(cursor + 1) * 4] = item[4];
        items[(cursor + 1) * 4 + 1] = 0;
        items[(cursor + 1) * 4 + 2] = 0;
        items[(cursor + 1) * 4 + 3] = 0;
        cursor += 2;
      }
    }
    return { offsets, counts, items };
  }

  buildTriangleCollisionCandidates() {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    if (this.options.gpuNearbyTriangleRepairEnabled !== true) return this.flattenVec4UBuckets(buckets);
    if (!this.nodeCount || !this.triangles.length) return this.flattenVec4UBuckets(buckets);
    const maxNodes = Math.max(0, Math.round(this.options.gpuLiveCollisionMaxNodes ?? this.options.gpuReadbackRepairMaxNodes ?? 0));
    if (maxNodes > 0 && this.nodeCount > maxNodes) return this.flattenVec4UBuckets(buckets);
    const graphDistances = this.graphDistances || this.buildGraphDistances(2);
    const exclusionDepth = Math.max(0, Math.round(this.options.gpuCollisionGraphExclusionDepth ?? 1));

    const thickness = Math.max(0.5, finite(this.options.gpuCollisionThickness, this.options.collisionThickness ?? 2));
    const cellSize = Math.max(PHYSICS_CONFIG.linkDistance * 1.5, thickness * 2);
    const key = (x, y, z) => `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)},${Math.floor(z / cellSize)}`;
    const triangleCells = new Map();
    const addTriangleCell = (cellKey, tri) => {
      const list = triangleCells.get(cellKey) || [];
      list.push(tri);
      triangleCells.set(cellKey, list);
    };

    for (const tri of this.triangles) {
      const pts = tri.map((index) => this.nodes[index]).filter(Boolean);
      if (pts.length !== 3) continue;
      const minX = Math.min(...pts.map((p) => finite(p.x))) - thickness;
      const minY = Math.min(...pts.map((p) => finite(p.y))) - thickness;
      const minZ = Math.min(...pts.map((p) => finite(p.z))) - thickness;
      const maxX = Math.max(...pts.map((p) => finite(p.x))) + thickness;
      const maxY = Math.max(...pts.map((p) => finite(p.y))) + thickness;
      const maxZ = Math.max(...pts.map((p) => finite(p.z))) + thickness;
      for (let gx = Math.floor(minX / cellSize); gx <= Math.floor(maxX / cellSize); gx++) {
        for (let gy = Math.floor(minY / cellSize); gy <= Math.floor(maxY / cellSize); gy++) {
          for (let gz = Math.floor(minZ / cellSize); gz <= Math.floor(maxZ / cellSize); gz++) {
            addTriangleCell(`${gx},${gy},${gz}`, tri);
          }
        }
      }
    }

    const maxCandidates = Math.max(0, Math.round(this.options.gpuCollisionCandidatesPerVertex ?? 16));
    for (let i = 0; i < this.nodeCount; i++) {
      const node = this.nodes[i];
      const candidates = [];
      const seen = new Set();
      const cx = Math.floor(finite(node.x) / cellSize);
      const cy = Math.floor(finite(node.y) / cellSize);
      const cz = Math.floor(finite(node.z) / cellSize);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            for (const tri of triangleCells.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
              if (tri.includes(i)) continue;
              if (tri.some((index) => this.isGraphLocal(graphDistances, i, index, exclusionDepth))) continue;
              const triKey = tri.join('-');
              if (seen.has(triKey)) continue;
              seen.add(triKey);
              candidates.push(tri);
              if (candidates.length >= maxCandidates) break;
            }
            if (candidates.length >= maxCandidates) break;
          }
          if (candidates.length >= maxCandidates) break;
        }
        if (candidates.length >= maxCandidates) break;
      }
      buckets[i] = candidates;
    }
    return this.flattenVec4UBuckets(buckets);
  }

  buildEdgeEdgeCollisionCandidates() {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    if (this.options.gpuEdgeEdgeCollisionEnabled !== true) return this.flattenVec4UBuckets(buckets);
    if (!this.nodeCount || this.links.length < 2) return this.flattenVec4UBuckets(buckets);
    const maxNodes = Math.max(0, Math.round(this.options.gpuLiveCollisionMaxNodes ?? this.options.gpuReadbackRepairMaxNodes ?? 0));
    if (maxNodes > 0 && this.nodeCount > maxNodes) return this.flattenVec4UBuckets(buckets);

    const graphDistances = this.graphDistances || this.buildGraphDistances(2);
    const exclusionDepth = Math.max(0, Math.round(this.options.gpuCollisionGraphExclusionDepth ?? 1));
    const thickness = Math.max(0.5, finite(this.options.gpuCollisionThickness, this.options.collisionThickness ?? 2));
    const thickness2 = thickness * thickness;
    const cellSize = Math.max(PHYSICS_CONFIG.linkDistance * 1.5, thickness * 2);
    const positionSnapshot = this.buildPositionSnapshot();
    const edgeCells = new Map();
    const addCell = (cellKey, edgeIndex) => {
      const bucket = edgeCells.get(cellKey) || [];
      bucket.push(edgeIndex);
      edgeCells.set(cellKey, bucket);
    };

    for (let edgeIndex = 0; edgeIndex < this.links.length; edgeIndex++) {
      const link = this.links[edgeIndex];
      const a = this.nodes[link.source];
      const b = this.nodes[link.target];
      if (!a || !b) continue;
      const minX = Math.min(finite(a.x), finite(b.x)) - thickness;
      const minY = Math.min(finite(a.y), finite(b.y)) - thickness;
      const minZ = Math.min(finite(a.z), finite(b.z)) - thickness;
      const maxX = Math.max(finite(a.x), finite(b.x)) + thickness;
      const maxY = Math.max(finite(a.y), finite(b.y)) + thickness;
      const maxZ = Math.max(finite(a.z), finite(b.z)) + thickness;
      for (let gx = Math.floor(minX / cellSize); gx <= Math.floor(maxX / cellSize); gx++) {
        for (let gy = Math.floor(minY / cellSize); gy <= Math.floor(maxY / cellSize); gy++) {
          for (let gz = Math.floor(minZ / cellSize); gz <= Math.floor(maxZ / cellSize); gz++) {
            addCell(`${gx},${gy},${gz}`, edgeIndex);
          }
        }
      }
    }

    const maxCandidates = Math.max(0, Math.round(this.options.gpuEdgeEdgeCandidatesPerVertex ?? 16));
    const perVertexSeen = Array.from({ length: this.nodeCount }, () => new Set());
    for (let edgeIndex = 0; edgeIndex < this.links.length; edgeIndex++) {
      const link = this.links[edgeIndex];
      const a = this.nodes[link.source];
      const b = this.nodes[link.target];
      if (!a || !b) continue;
      const minX = Math.min(finite(a.x), finite(b.x)) - thickness;
      const minY = Math.min(finite(a.y), finite(b.y)) - thickness;
      const minZ = Math.min(finite(a.z), finite(b.z)) - thickness;
      const maxX = Math.max(finite(a.x), finite(b.x)) + thickness;
      const maxY = Math.max(finite(a.y), finite(b.y)) + thickness;
      const maxZ = Math.max(finite(a.z), finite(b.z)) + thickness;
      const candidates = [];
      const seen = new Set();
      for (let gx = Math.floor(minX / cellSize); gx <= Math.floor(maxX / cellSize); gx++) {
        for (let gy = Math.floor(minY / cellSize); gy <= Math.floor(maxY / cellSize); gy++) {
          for (let gz = Math.floor(minZ / cellSize); gz <= Math.floor(maxZ / cellSize); gz++) {
            for (const otherIndex of edgeCells.get(`${gx},${gy},${gz}`) || []) {
              if (otherIndex <= edgeIndex || seen.has(otherIndex)) continue;
              seen.add(otherIndex);
              candidates.push(otherIndex);
            }
          }
        }
      }

      for (const otherIndex of candidates) {
        const other = this.links[otherIndex];
        if (!other) continue;
        if (
          link.source === other.source
          || link.source === other.target
          || link.target === other.source
          || link.target === other.target
        ) continue;
        if (
          this.isGraphLocal(graphDistances, link.source, other.source, exclusionDepth)
          || this.isGraphLocal(graphDistances, link.source, other.target, exclusionDepth)
          || this.isGraphLocal(graphDistances, link.target, other.source, exclusionDepth)
          || this.isGraphLocal(graphDistances, link.target, other.target, exclusionDepth)
        ) continue;
        const p1 = pointFromFlat(positionSnapshot, link.source);
        const q1 = pointFromFlat(positionSnapshot, link.target);
        const p2 = pointFromFlat(positionSnapshot, other.source);
        const q2 = pointFromFlat(positionSnapshot, other.target);
        if (segmentDistanceSq(p1, q1, p2, q2) >= thickness2) continue;
        const item = [link.source, link.target, other.source, other.target];
        for (const index of item) {
          if (buckets[index].length >= maxCandidates) continue;
          const key = item.join('-');
          if (perVertexSeen[index].has(key)) continue;
          perVertexSeen[index].add(key);
          buckets[index].push(item);
        }
      }
    }
    return this.flattenVec4UBuckets(buckets);
  }

  buildPositionSnapshot() {
    const pos = new Float32Array(Math.max(1, this.nodeCount) * 4);
    for (let i = 0; i < this.nodeCount; i++) {
      pos[i * 4] = finite(this.nodes[i]?.x);
      pos[i * 4 + 1] = finite(this.nodes[i]?.y);
      pos[i * 4 + 2] = finite(this.nodes[i]?.z);
    }
    return pos;
  }

  rebuildTopologyArrays() {
    const adjacency = this.buildAdjacency(this.links);
    const triangleIncidence = this.buildTriangleIncidence(this.triangles);
    const triangleCollision = this.buildTriangleCollisionCandidates();
    const edgeEdgeCollision = this.buildEdgeEdgeCollisionCandidates();
    const hingeIncidence = this.buildHingeIncidence(this.hinges);
    const triangleItems = this.concatVec4U(triangleIncidence.items, triangleCollision.items, edgeEdgeCollision.items);
    const collisionOffsetBase = triangleIncidence.items.length / 4;
    const edgeEdgeOffsetBase = collisionOffsetBase + (triangleCollision.items.length / 4);
    const topologyMeta = this.buildTopologyMeta(adjacency, triangleIncidence, triangleCollision, collisionOffsetBase, hingeIncidence, edgeEdgeCollision, edgeEdgeOffsetBase);
    return { topologyMeta, triangleItems };
  }

  refreshCollisionTopology() {
    if (!this.topologyMetaBuffer || !this.triangleItemsBuffer) return;
    const { topologyMeta, triangleItems } = this.rebuildTopologyArrays();
    try { this.topologyMetaBuffer.destroy?.(); } catch (error) {}
    try { this.triangleItemsBuffer.destroy?.(); } catch (error) {}
    this.topologyMetaBuffer = this.createStorageBuffer(topologyMeta);
    this.triangleItemsBuffer = this.createStorageBuffer(triangleItems);
    this.createBindGroup();
  }

  buildHingeIncidence(hinges) {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    hinges.forEach((hinge) => {
      buckets[hinge[0]]?.push(hinge);
      buckets[hinge[1]]?.push(hinge);
    });
    const offsets = new Uint32Array(Math.max(1, this.nodeCount));
    const counts = new Uint32Array(Math.max(1, this.nodeCount));
    const total = buckets.reduce((sum, bucket) => sum + bucket.length, 0);
    const items = new Float32Array(Math.max(1, total * 2) * 4);
    let cursor = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      offsets[i] = cursor;
      counts[i] = buckets[i].length;
      for (const item of buckets[i]) {
        items[cursor * 4] = item[0];
        items[cursor * 4 + 1] = item[1];
        items[cursor * 4 + 2] = item[2];
        items[cursor * 4 + 3] = item[3] || 0;
        items[(cursor + 1) * 4] = item[4] || 0;
        items[(cursor + 1) * 4 + 1] = item[5] || 0;
        items[(cursor + 1) * 4 + 2] = item[6] || 0;
        items[(cursor + 1) * 4 + 3] = item[7] ?? 1;
        cursor += 2;
      }
    }
    return { offsets, counts, items };
  }

  buildTopologyMeta(adjacency, triangleIncidence, triangleCollision, collisionOffsetBase, hingeIncidence, edgeEdgeCollision, edgeEdgeOffsetBase = 0) {
    const rows = new Uint32Array(Math.max(1, this.nodeCount) * 16);
    for (let i = 0; i < this.nodeCount; i++) {
      const offset = i * 16;
      rows[offset] = adjacency.offsets[i] || 0;
      rows[offset + 1] = adjacency.counts[i] || 0;
      rows[offset + 2] = triangleIncidence.offsets[i] || 0;
      rows[offset + 3] = triangleIncidence.counts[i] || 0;
      rows[offset + 4] = hingeIncidence.offsets[i] || 0;
      rows[offset + 5] = hingeIncidence.counts[i] || 0;
      rows[offset + 6] = collisionOffsetBase + (triangleCollision.offsets[i] || 0);
      rows[offset + 7] = triangleCollision.counts[i] || 0;
      rows[offset + 8] = edgeEdgeOffsetBase + (edgeEdgeCollision.offsets[i] || 0);
      rows[offset + 9] = edgeEdgeCollision.counts[i] || 0;
      rows[offset + 10] = this.nodes[i]?.growthAnchor ? 1 : 0;
      rows[offset + 12] = floatToBits(finite(this.nodes[i]?.x));
      rows[offset + 13] = floatToBits(finite(this.nodes[i]?.y));
      rows[offset + 14] = floatToBits(finite(this.nodes[i]?.z));
    }
    return rows;
  }

  concatVec4U(...arrays) {
    const total = arrays.reduce((sum, array) => sum + array.length, 0);
    const result = new Uint32Array(Math.max(4, total));
    let offset = 0;
    for (const array of arrays) {
      result.set(array, offset);
      offset += array.length;
    }
    return result;
  }

  flattenU32Buckets(buckets) {
    const offsets = new Uint32Array(Math.max(1, this.nodeCount));
    const counts = new Uint32Array(Math.max(1, this.nodeCount));
    const total = buckets.reduce((sum, bucket) => sum + bucket.length, 0);
    const items = new Uint32Array(Math.max(1, total));
    let cursor = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      offsets[i] = cursor;
      counts[i] = buckets[i].length;
      for (const item of buckets[i]) items[cursor++] = item;
    }
    return { offsets, counts, items };
  }

  flattenVec4UBuckets(buckets) {
    const offsets = new Uint32Array(Math.max(1, this.nodeCount));
    const counts = new Uint32Array(Math.max(1, this.nodeCount));
    const total = buckets.reduce((sum, bucket) => sum + bucket.length, 0);
    const items = new Uint32Array(Math.max(1, total) * 4);
    let cursor = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      offsets[i] = cursor;
      counts[i] = buckets[i].length;
      for (const item of buckets[i]) {
        items[cursor * 4] = item[0];
        items[cursor * 4 + 1] = item[1];
        items[cursor * 4 + 2] = item[2];
        items[cursor * 4 + 3] = item[3] || 0;
        cursor++;
      }
    }
    return { offsets, counts, items };
  }

  flattenVec4FBuckets(buckets) {
    const offsets = new Uint32Array(Math.max(1, this.nodeCount));
    const counts = new Uint32Array(Math.max(1, this.nodeCount));
    const total = buckets.reduce((sum, bucket) => sum + bucket.length, 0);
    const items = new Float32Array(Math.max(1, total) * 4);
    let cursor = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      offsets[i] = cursor;
      counts[i] = buckets[i].length;
      for (const item of buckets[i]) {
        items[cursor * 4] = item[0];
        items[cursor * 4 + 1] = item[1];
        items[cursor * 4 + 2] = item[2];
        items[cursor * 4 + 3] = item[3] || 0;
        cursor++;
      }
    }
    return { offsets, counts, items };
  }

  createStorageBuffer(data, extraUsage = 0) {
    const buffer = this.device.createBuffer({
      size: Math.max(4, data.byteLength),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | extraUsage,
      mappedAtCreation: true,
    });
    new data.constructor(buffer.getMappedRange()).set(data);
    buffer.unmap();
    return buffer;
  }

  createBindGroup() {
    const makeGroup = (posBuf, nextPosBuf) => this.device.createBindGroup({
      layout: this.bindGroupLayout,
      entries: [
        posBuf,
        nextPosBuf,
        this.velocityBuffer,
        this.fixedPositionBuffer,
        this.neighborItemsBuffer,
        this.topologyMetaBuffer,
        this.triangleItemsBuffer,
        this.hingeItemsBuffer,
        this.paramsBuffer,
      ].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    const makeHashGroup = (posBuf, nextPosBuf) => this.device.createBindGroup({
      layout: this.hashBindGroupLayout,
      entries: [
        posBuf,
        nextPosBuf,
        this.fixedPositionBuffer,
        this.neighborItemsBuffer,
        this.topologyMetaBuffer,
        this.hashCountsBuffer,
        this.hashEntriesBuffer,
        this.paramsBuffer,
      ].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    this.bindGroupA = makeGroup(this.positionBuffer, this.nextPositionBuffer);
    this.bindGroupB = makeGroup(this.nextPositionBuffer, this.positionBuffer);
    this.hashBindGroupA = makeHashGroup(this.positionBuffer, this.nextPositionBuffer);
    this.hashBindGroupB = makeHashGroup(this.nextPositionBuffer, this.positionBuffer);
    this.bindGroup = this.bindGroupA;
  }

  activeBindGroup() {
    return this.activeBufferIndex === 0 ? this.bindGroupA : this.bindGroupB;
  }

  activeHashBindGroup() {
    return this.activeBufferIndex === 0 ? this.hashBindGroupA : this.hashBindGroupB;
  }

  activePositionBuffer() {
    return this.activeBufferIndex === 0 ? this.positionBuffer : this.nextPositionBuffer;
  }

  setAlpha(alpha, mode = 'raise') {
    const next = Math.max(0, Number(alpha) || 0);
    this.alpha = mode === 'replace' ? next : Math.max(this.alpha, next);
  }

  restart(alpha = this.options.resetAlpha) {
    this.setAlpha(alpha, 'replace');
  }

  writeParams() {
    const buffer = new ArrayBuffer(128);
    const u32 = new Uint32Array(buffer);
    const f32 = new Float32Array(buffer);
    u32[0] = this.nodeCount;
    u32[1] = this.triangles.length;
    u32[2] = this.links.length;
    u32[3] = this.hinges.length;
    f32[4] = this.alpha;
    f32[5] = this.options.dt * 60;
    f32[6] = PHYSICS_CONFIG.linkDistance;
    f32[7] = 0.8;
    f32[8] = triangleAreaTarget();
    f32[9] = this.options.areaStiffness;
    f32[10] = this.options.bendingStiffness;
    f32[11] = PHYSICS_CONFIG.gravityY;
    const gravityScale = Math.max(0, finite(this.options.gravityStrength, 0))
      / Math.max(1e-9, PHYSICS_CONFIG.xpbd.gravityStrength);
    f32[12] = PHYSICS_CONFIG.gravityBase * gravityScale;
    f32[13] = PHYSICS_CONFIG.gravityMassInfluence * gravityScale;
    f32[14] = this.options.velocityDamping;
    f32[15] = this.options.maxVelocity;
    f32[16] = this.options.gravityPositionBias * gravityScale;
    f32[17] = Math.max(0, finite(this.options.gpuCollisionThickness, Math.min(2.5, this.options.collisionThickness ?? 2.5)));
    f32[18] = Math.max(0, finite(this.options.gpuCollisionStrength, 0.35));
    f32[19] = Math.max(0, Math.min(1, finite(this.options.angularDampingAroundRoot, 0)));
    const center = this.currentCenter();
    f32[20] = center.x;
    f32[21] = center.y;
    f32[22] = center.z;
    f32[24] = this.restVolume;
    f32[25] = this.currentVolume;
    const morphogeneticVolumeRelief = Math.max(
      0,
      Math.min(0.80, this.morphogeneticVolumeRelief ?? computeMorphogeneticVolumeRelief(this.nodes)),
    );
    const baseVolumeStrength = this.options.gpuVolumeEnabled === true && this.nodeCount <= Math.max(0, this.options.gpuVolumeMaxNodes ?? this.nodeCount)
      ? Math.max(0, Math.min(1, finite(this.options.gpuVolumeStrength, 0)))
      : 0;
    f32[26] = baseVolumeStrength * Math.max(0.2, 1 - morphogeneticVolumeRelief);
    f32[27] = Math.max(0, Math.min(1, finite(this.options.gpuLiveCollisionStrength, this.options.gpuCollisionStrength ?? 0)));
    f32[28] = this.tickCount;
    f32[29] = Math.max(1, finite(this.options.growthEdgeMaturationTicks, 60));
    f32[30] = Math.max(0, Math.min(1, finite(this.options.growthPatchAnchorStrength, 0)));
    f32[31] = Math.max(1, finite(this.options.growthPatchSettleTicks, 1));
    this.device.queue.writeBuffer(this.paramsBuffer, 0, buffer);
  }

  currentCenter() {
    if (this.nodeCount === 0) return { x: 0, y: 0, z: 0 };
    let x = 0;
    let y = 0;
    let z = 0;
    for (const node of this.nodes) {
      x += finite(node?.x);
      y += finite(node?.y);
      z += finite(node?.z);
    }
    return { x: x / this.nodeCount, y: y / this.nodeCount, z: z / this.nodeCount };
  }

  async tick(steps = 1) {
    if (!this.bindGroup || this.nodeCount === 0) return { positions: [], velocities: [], adjusted: 0 };
    const count = Math.max(1, Math.round(steps || 1));
    const workgroups = Math.ceil(this.nodeCount / 64);
    const hashWorkgroups = 4096 / 64;
    const iterations = Math.max(1, Math.round(this.options.iterations || 1));
    const finalEdgeIterations = Math.max(1, Math.round(this.options.finalEdgeIterations || 1));
    const collisionInterval = Math.max(1, Math.round(this.options.gpuCollisionInterval ?? this.options.collisionInterval ?? 6));
    const repairEnabled = this.options.gpuNearbyTriangleRepairEnabled === true;
    const settleAlpha = Math.max(0, finite(this.options.settledAlpha, 0));
    const cpuRepairMaxNodes = Math.max(0, Math.round(this.options.gpuCpuRepairMaxNodes ?? 128));
    const useCpuCollisionLists = this.options.gpuSpatialHashEnabled === false
      || this.nodeCount <= cpuRepairMaxNodes
      || this.options.gpuReadbackShellInflationEnabled === true;
    const useGpuSpatialHash = this.options.gpuSpatialHashEnabled !== false && this.nodeCount > 8;

    const decay = 1 - Math.max(0, Math.min(1, this.options.alphaDecay));
    this.tickCount += count;
    this.alpha *= Math.pow(decay, count);
    const activeRelaxation = this.alpha > settleAlpha;
    this.writeParams();

    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();

    for (let step = 0; step < count; step++) {
      const collisionDue = activeRelaxation && ((this.tickCount - count + step + 1) % collisionInterval === 0);
      pass.setBindGroup(0, this.activeBindGroup());
      pass.setPipeline(this.integratePipeline);
      pass.dispatchWorkgroups(workgroups);

      for (let i = 0; i < iterations; i++) {
        if (activeRelaxation && step === 0 && i === 0) {
          this.dispatchPingPong(pass, this.solveVolumePipeline, workgroups);
        }
        this.dispatchPingPong(pass, this.solveConstraintsPipeline, workgroups);
        for (let edgePass = 0; edgePass < finalEdgeIterations; edgePass++) {
          this.dispatchPingPong(pass, this.solveEdgesPipeline, workgroups);
        }
      }

      if (collisionDue && useGpuSpatialHash) {
        pass.setBindGroup(0, this.activeHashBindGroup());
        pass.setPipeline(this.clearHashPipeline);
        pass.dispatchWorkgroups(hashWorkgroups);
        pass.setPipeline(this.buildHashPipeline);
        pass.dispatchWorkgroups(workgroups);
        pass.setPipeline(this.solveSpatialRepulsionPipeline);
        pass.dispatchWorkgroups(workgroups);
        this.activeBufferIndex ^= 1;
      }

      if (collisionDue && useCpuCollisionLists && repairEnabled) {
        this.dispatchPingPong(pass, this.solveNearbyTrianglesPipeline, workgroups);
      }
      if (collisionDue && useCpuCollisionLists && this.options.gpuEdgeEdgeCollisionEnabled === true) {
        this.dispatchPingPong(pass, this.solveEdgeEdgesPipeline, workgroups);
      }

      pass.setBindGroup(0, this.activeBindGroup());
      pass.setPipeline(this.finalizeVelocityPipeline);
      pass.dispatchWorkgroups(workgroups);
    }

    pass.end();
    const byteLength = Math.max(16, this.nodeCount * 16);
    encoder.copyBufferToBuffer(this.activePositionBuffer(), 0, this.stagingPositionBuffer, 0, byteLength);
    this.device.queue.submit([encoder.finish()]);
    return this.readState(true);
  }

  dispatchPingPong(pass, pipeline, workgroups) {
    pass.setBindGroup(0, this.activeBindGroup());
    pass.setPipeline(pipeline);
    pass.dispatchWorkgroups(workgroups);
    this.activeBufferIndex ^= 1;
  }

  dispatchConstraint(pass, pipeline, workgroups) {
    this.dispatchPingPong(pass, pipeline, workgroups);
  }

  async readState(copyAlreadySubmitted = false) {
    const byteLength = Math.max(16, this.nodeCount * 16);
    if (!copyAlreadySubmitted) {
      const encoder = this.device.createCommandEncoder();
      encoder.copyBufferToBuffer(this.activePositionBuffer(), 0, this.stagingPositionBuffer, 0, byteLength);
      this.device.queue.submit([encoder.finish()]);
    }
    await this.stagingPositionBuffer.mapAsync(GPUMapMode.READ);
    const pos = new Float32Array(this.stagingPositionBuffer.getMappedRange()).slice(0, this.nodeCount * 4);
    this.stagingPositionBuffer.unmap();
    const vel = new Float32Array(this.nodeCount * 4);
    const damping = Math.max(0, finite(this.options.velocityDamping, 0.006));
    const settled = this.alpha <= Math.max(0, finite(this.options.settledAlpha, 0));
    if (!settled) {
      for (let i = 0; i < this.nodeCount; i++) {
        const node = this.nodes[i];
        if (!node) continue;
        vel[i * 4] = (pos[i * 4] - finite(node.x)) * damping;
        vel[i * 4 + 1] = (pos[i * 4 + 1] - finite(node.y)) * damping;
        vel[i * 4 + 2] = (pos[i * 4 + 2] - finite(node.z)) * damping;
      }
    }
    this.lastReadbackRepairDisplacement = 0;
    this.readbackCount = (this.readbackCount || 0) + 1;
    const adjusted = this.shouldRunReadbackRepair()
      ? this.repairReadbackIntersections(pos, vel)
      : 0;
    if (settled) {
      this.device.queue.writeBuffer(this.velocityBuffer, 0, vel);
    }
    for (let i = 0; i < this.nodeCount; i++) {
      const node = this.nodes[i];
      if (!node) continue;
      node.x = pos[i * 4];
      node.y = pos[i * 4 + 1];
      node.z = pos[i * 4 + 2];
      node.vx = vel[i * 4];
      node.vy = vel[i * 4 + 1];
      node.vz = vel[i * 4 + 2];
    }
    if (
      this.options.gpuVolumeEnabled === true
      && this.nodeCount <= Math.max(0, this.options.gpuVolumeMaxNodes ?? this.nodeCount)
      && (this.nodeCount <= 256 || this.readbackCount % 4 === 0)
    ) {
      this.currentVolume = signedVolumeFromFlat(pos, this.triangles);
    }
    if (adjusted > 0) {
      this.device.queue.writeBuffer(this.positionBuffer, 0, pos);
      this.device.queue.writeBuffer(this.nextPositionBuffer, 0, pos);
      this.device.queue.writeBuffer(this.velocityBuffer, 0, vel);
      this.activeBufferIndex = 0;
    }
    const cpuRepairMaxNodes = Math.max(0, Math.round(this.options.gpuCpuRepairMaxNodes ?? 128));
    const useCpuCollisionLists = this.options.gpuSpatialHashEnabled === false
      || this.nodeCount <= cpuRepairMaxNodes
      || this.options.gpuReadbackShellInflationEnabled === true;
    const collisionRefreshInterval = Math.max(1, Math.round(this.options.gpuCollisionRefreshInterval ?? 4));
    const liveCollisionMaxNodes = Math.max(0, Math.round(this.options.gpuLiveCollisionMaxNodes ?? 0));
    if (
      useCpuCollisionLists
      && !settled
      && this.options.gpuNearbyTriangleRepairEnabled === true
      && this.nodeCount <= liveCollisionMaxNodes
      && this.readbackCount % collisionRefreshInterval === 0
    ) {
      this.refreshCollisionTopology();
    }
    const positions = [];
    const velocities = [];
    if (this.options.readObjects !== false) {
      for (let i = 0; i < this.nodeCount; i++) {
        positions.push({ x: pos[i * 4], y: pos[i * 4 + 1], z: pos[i * 4 + 2] });
        velocities.push({ x: vel[i * 4], y: vel[i * 4 + 1], z: vel[i * 4 + 2] });
      }
    }
    return {
      positions,
      velocities,
      positionsFlat: pos,
      velocitiesFlat: vel,
      adjusted,
      d: this.lastReadbackRepairDisplacement || 0,
    };
  }

  shouldRunReadbackRepair() {
    if (this.alpha <= Math.max(0, finite(this.options.settledAlpha, 0))) return false;
    if (this.options.gpuIntersectionRepairEnabled !== true) return false;
    const cpuRepairMaxNodes = Math.max(0, Math.round(this.options.gpuCpuRepairMaxNodes ?? 128));
    if (
      this.options.gpuSpatialHashEnabled !== false
      && this.options.gpuReadbackShellInflationEnabled !== true
      && this.nodeCount > cpuRepairMaxNodes
    ) {
      return false;
    }
    const lowAlphaThreshold = Math.max(0, finite(this.options.gpuReadbackLowAlphaRepairThreshold, 0));
    const lowAlphaInterval = Math.max(1, Math.round(this.options.gpuReadbackLowAlphaRepairInterval ?? 1));
    if (lowAlphaThreshold > 0 && this.alpha < lowAlphaThreshold && (this.readbackCount || 0) % lowAlphaInterval !== 0) return false;
    const vertexEnabled = this.options.gpuReadbackVertexSeparationEnabled === true;
    const vertexMaxNodes = Math.max(0, Math.round(this.options.gpuReadbackVertexSeparationMaxNodes ?? 0));
    const vertexInterval = Math.max(1, Math.round(this.options.gpuReadbackVertexSeparationInterval ?? 1));
    if (vertexEnabled && this.nodeCount <= vertexMaxNodes && (this.readbackCount || 0) % vertexInterval === 0) {
      return true;
    }
    const inflationEnabled = this.options.gpuReadbackShellInflationEnabled === true;
    const inflationMaxNodes = Math.max(0, Math.round(this.options.gpuReadbackShellInflationMaxNodes ?? 0));
    const inflationInterval = Math.max(1, Math.round(this.options.gpuReadbackShellInflationInterval ?? 1));
    if (inflationEnabled && this.triangles.length && this.nodeCount <= inflationMaxNodes && (this.readbackCount || 0) % inflationInterval === 0) {
      return true;
    }
    if (!this.links.length || !this.triangles.length) return false;
    const maxNodes = Math.max(0, Math.round(this.options.gpuReadbackRepairMaxNodes ?? 1200));
    if (this.nodeCount > maxNodes) return false;
    const interval = Math.max(1, Math.round(this.options.gpuReadbackRepairInterval ?? 1));
    return (this.readbackCount || 0) % interval === 0;
  }

  repairReadbackIntersections(pos, vel) {
    if (!this.nodeCount) return 0;

    const thickness = Math.max(0.5, finite(this.options.gpuCollisionThickness, Math.min(2.5, this.options.collisionThickness ?? 2.5)));
    const push = Math.max(0.05, finite(this.options.gpuReadbackRepairDistance, thickness * 1.6));
    const cellSize = Math.max(PHYSICS_CONFIG.linkDistance * 1.5, thickness * 2);
    const maxCandidates = Math.max(1, Math.round(this.options.gpuReadbackRepairCandidatesPerEdge ?? 32));
    const iterations = Math.max(1, Math.round(this.options.gpuReadbackRepairIterations ?? 1));
    const maxStep = Math.max(0.1, Math.min(PHYSICS_CONFIG.linkDistance * 0.9, push));
    let totalHits = 0;
    let totalDisplacement = 0;

    const vertexStats = this.repairReadbackVertexSeparation(pos, vel);
    totalHits += vertexStats.hits;
    totalDisplacement += vertexStats.displacement;
    const inversionStats = this.repairReadbackTriangleInversions(pos, vel);
    totalHits += inversionStats.hits;
    totalDisplacement += inversionStats.displacement;
    const surfaceStats = this.repairReadbackSurfaceSeparation(pos, vel);
    totalHits += surfaceStats.hits;
    totalDisplacement += surfaceStats.displacement;
    const inflationStats = this.repairReadbackShellInflation(pos, vel);
    totalHits += inflationStats.hits;
    totalDisplacement += inflationStats.displacement;

    const maxNodes = Math.max(0, Math.round(this.options.gpuReadbackRepairMaxNodes ?? 2500));
    const edgeInterval = Math.max(1, Math.round(this.options.gpuReadbackRepairInterval ?? 1));
    if (!this.links.length || !this.triangles.length || this.nodeCount > maxNodes || (this.readbackCount || 0) % edgeInterval !== 0) {
      this.lastReadbackRepairDisplacement = totalDisplacement;
      return totalHits;
    }

    const addCorrection = (corrections, weights, index, normal, scale) => {
      if (pos[index * 4 + 3] > 0.5) return;
      corrections[index * 3] += normal.x * scale;
      corrections[index * 3 + 1] += normal.y * scale;
      corrections[index * 3 + 2] += normal.z * scale;
      weights[index] += 1;
    };

    const buildTriangleGrid = () => {
      const triangleGrid = new Map();
      const addCell = (key, tri) => {
        const bucket = triangleGrid.get(key) || [];
        bucket.push(tri);
        triangleGrid.set(key, bucket);
      };
      for (const tri of this.triangles) {
        const points = tri.map((index) => pointFromFlat(pos, index));
        const minX = Math.min(...points.map((p) => p.x)) - thickness;
        const minY = Math.min(...points.map((p) => p.y)) - thickness;
        const minZ = Math.min(...points.map((p) => p.z)) - thickness;
        const maxX = Math.max(...points.map((p) => p.x)) + thickness;
        const maxY = Math.max(...points.map((p) => p.y)) + thickness;
        const maxZ = Math.max(...points.map((p) => p.z)) + thickness;
        for (let gx = Math.floor(minX / cellSize); gx <= Math.floor(maxX / cellSize); gx++) {
          for (let gy = Math.floor(minY / cellSize); gy <= Math.floor(maxY / cellSize); gy++) {
            for (let gz = Math.floor(minZ / cellSize); gz <= Math.floor(maxZ / cellSize); gz++) {
              addCell(`${gx},${gy},${gz}`, tri);
            }
          }
        }
      }
      return triangleGrid;
    };

    for (let iteration = 0; iteration < iterations; iteration++) {
      const triangleGrid = buildTriangleGrid();
      const corrections = new Float32Array(Math.max(1, this.nodeCount) * 3);
      const weights = new Float32Array(Math.max(1, this.nodeCount));
      let iterationHits = 0;

      for (const link of this.links) {
        const aIndex = link.source;
        const bIndex = link.target;
        const p0 = pointFromFlat(pos, aIndex);
        const p1 = pointFromFlat(pos, bIndex);
        const minX = Math.min(p0.x, p1.x) - thickness;
        const minY = Math.min(p0.y, p1.y) - thickness;
        const minZ = Math.min(p0.z, p1.z) - thickness;
        const maxX = Math.max(p0.x, p1.x) + thickness;
        const maxY = Math.max(p0.y, p1.y) + thickness;
        const maxZ = Math.max(p0.z, p1.z) + thickness;
        const candidates = [];
        const seen = new Set();
        for (let gx = Math.floor(minX / cellSize); gx <= Math.floor(maxX / cellSize); gx++) {
          for (let gy = Math.floor(minY / cellSize); gy <= Math.floor(maxY / cellSize); gy++) {
            for (let gz = Math.floor(minZ / cellSize); gz <= Math.floor(maxZ / cellSize); gz++) {
              for (const tri of triangleGrid.get(`${gx},${gy},${gz}`) || []) {
                if (tri.includes(aIndex) || tri.includes(bIndex)) continue;
                const key = tri.join('-');
                if (seen.has(key)) continue;
                seen.add(key);
                candidates.push(tri);
                if (candidates.length >= maxCandidates) break;
              }
              if (candidates.length >= maxCandidates) break;
            }
            if (candidates.length >= maxCandidates) break;
          }
          if (candidates.length >= maxCandidates) break;
        }

        for (const tri of candidates) {
          const ta = pointFromFlat(pos, tri[0]);
          const tb = pointFromFlat(pos, tri[1]);
          const tc = pointFromFlat(pos, tri[2]);
          if (!segmentTriangleHit(p0, p1, ta, tb, tc)) continue;
          const triIndex = this.triangleIndexes.get(tri);
          const normal = this.referenceTriangles[triIndex]?.normal
            || normalize3(cross(sub(tb, ta), sub(tc, ta)));
          const triCenter = {
            x: (ta.x + tb.x + tc.x) / 3,
            y: (ta.y + tb.y + tc.y) / 3,
            z: (ta.z + tb.z + tc.z) / 3,
          };
          const signedA = dot(sub(p0, triCenter), normal);
          const signedB = dot(sub(p1, triCenter), normal);
          const clearance = Math.max(0, thickness - Math.min(signedA, signedB));
          const scale = Math.min(maxStep, Math.max(push, clearance));
          addCorrection(corrections, weights, aIndex, normal, scale * 0.25);
          addCorrection(corrections, weights, bIndex, normal, scale * 0.25);
          addCorrection(corrections, weights, tri[0], normal, -scale / 6);
          addCorrection(corrections, weights, tri[1], normal, -scale / 6);
          addCorrection(corrections, weights, tri[2], normal, -scale / 6);
          iterationHits++;
        }
      }

      if (iterationHits === 0) break;

      for (let i = 0; i < this.nodeCount; i++) {
        if (!weights[i] || pos[i * 4 + 3] > 0.5) continue;
        const correction = clampVec3({
          x: corrections[i * 3] / weights[i],
          y: corrections[i * 3 + 1] / weights[i],
          z: corrections[i * 3 + 2] / weights[i],
        }, maxStep);
        pos[i * 4] += correction.x;
        pos[i * 4 + 1] += correction.y;
        pos[i * 4 + 2] += correction.z;
        totalDisplacement += length3(correction);
        vel[i * 4] = 0;
        vel[i * 4 + 1] = 0;
        vel[i * 4 + 2] = 0;
      }

      totalHits += iterationHits;
      totalDisplacement += this.projectReadbackEdges(pos, vel);
    }

    this.lastReadbackRepairDisplacement = totalDisplacement;
    return totalHits;
  }

  repairReadbackVertexSeparation(pos, vel) {
    if (this.options.gpuReadbackVertexSeparationEnabled !== true) return { hits: 0, displacement: 0 };
    const maxNodes = Math.max(0, Math.round(this.options.gpuReadbackVertexSeparationMaxNodes ?? 0));
    if (this.nodeCount > maxNodes) return { hits: 0, displacement: 0 };
    const minDistance = Math.max(0, finite(this.options.gpuReadbackVertexSeparationDistance, PHYSICS_CONFIG.vertexSeparationDistance));
    if (minDistance <= 0) return { hits: 0, displacement: 0 };

    const iterations = Math.max(1, Math.round(this.options.gpuReadbackVertexSeparationIterations ?? 1));
    const cellSize = Math.max(minDistance, PHYSICS_CONFIG.linkDistance * 0.5);
    const linkKeys = new Set(this.links.map((link) => edgeKey(link.source, link.target)));
    const graphDistances = this.graphDistances || this.buildGraphDistances(2);
    let totalHits = 0;
    let totalDisplacement = 0;

    for (let iteration = 0; iteration < iterations; iteration++) {
      const grid = new Map();
      const keyFor = (index) => {
        const x = pos[index * 4];
        const y = pos[index * 4 + 1];
        const z = pos[index * 4 + 2];
        return `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)},${Math.floor(z / cellSize)}`;
      };
      for (let i = 0; i < this.nodeCount; i++) {
        const key = keyFor(i);
        const bucket = grid.get(key) || [];
        bucket.push(i);
        grid.set(key, bucket);
      }

      const corrections = new Float32Array(Math.max(1, this.nodeCount) * 3);
      const weights = new Float32Array(Math.max(1, this.nodeCount));
      let iterationHits = 0;

      for (let i = 0; i < this.nodeCount; i++) {
        const ix = pos[i * 4];
        const iy = pos[i * 4 + 1];
        const iz = pos[i * 4 + 2];
        const cx = Math.floor(ix / cellSize);
        const cy = Math.floor(iy / cellSize);
        const cz = Math.floor(iz / cellSize);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dz = -1; dz <= 1; dz++) {
              for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
                if (j <= i || linkKeys.has(edgeKey(i, j)) || this.isGraphLocal(graphDistances, i, j, 2)) continue;
                const jx = pos[j * 4];
                const jy = pos[j * 4 + 1];
                const jz = pos[j * 4 + 2];
                let vx = jx - ix;
                let vy = jy - iy;
                let vz = jz - iz;
                let dist = Math.hypot(vx, vy, vz);
                if (dist >= minDistance) continue;
                if (dist <= 1e-6) {
                  const seed = (i + 1) * 12.9898 + (j + 1) * 78.233;
                  vx = Math.sin(seed);
                  vy = Math.sin(seed * 1.37 + 2.11);
                  vz = Math.sin(seed * 1.91 + 4.17);
                  dist = Math.hypot(vx, vy, vz) || 1;
                }
                const nx = vx / dist;
                const ny = vy / dist;
                const nz = vz / dist;
                const maxCorrection = Math.max(
                  0.05,
                  finite(this.options.gpuReadbackVertexSeparationMaxStep, PHYSICS_CONFIG.linkDistance * 0.05),
                );
                const correction = Math.min(maxCorrection, (minDistance - dist) * 0.18);
                const fixedI = pos[i * 4 + 3] > 0.5;
                const fixedJ = pos[j * 4 + 3] > 0.5;
                if (fixedI && fixedJ) continue;
                const moveI = fixedI ? 0 : (fixedJ ? 1 : 0.5);
                const moveJ = fixedJ ? 0 : (fixedI ? 1 : 0.5);
                if (moveI > 0) {
                  corrections[i * 3] -= nx * correction * moveI;
                  corrections[i * 3 + 1] -= ny * correction * moveI;
                  corrections[i * 3 + 2] -= nz * correction * moveI;
                  weights[i] += 1;
                }
                if (moveJ > 0) {
                  corrections[j * 3] += nx * correction * moveJ;
                  corrections[j * 3 + 1] += ny * correction * moveJ;
                  corrections[j * 3 + 2] += nz * correction * moveJ;
                  weights[j] += 1;
                }
                iterationHits++;
              }
            }
          }
        }
      }

      if (iterationHits === 0) break;
      for (let i = 0; i < this.nodeCount; i++) {
        if (!weights[i] || pos[i * 4 + 3] > 0.5) continue;
        const correction = clampVec3({
          x: corrections[i * 3] / weights[i],
          y: corrections[i * 3 + 1] / weights[i],
          z: corrections[i * 3 + 2] / weights[i],
        }, Math.max(0.05, finite(this.options.gpuReadbackVertexSeparationMaxStep, PHYSICS_CONFIG.linkDistance * 0.05)));
        pos[i * 4] += correction.x;
        pos[i * 4 + 1] += correction.y;
        pos[i * 4 + 2] += correction.z;
        vel[i * 4] *= 0.35;
        vel[i * 4 + 1] *= 0.35;
        vel[i * 4 + 2] *= 0.35;
        totalDisplacement += length3(correction);
      }
      totalHits += iterationHits;
    }

    if (totalHits > 0) {
      totalDisplacement += this.projectReadbackEdges(pos, vel);
    }
    return { hits: totalHits, displacement: totalDisplacement };
  }

  repairReadbackTriangleInversions(pos, vel) {
    if (this.options.gpuReadbackInversionRepairEnabled !== true || !this.triangles.length) {
      return { hits: 0, displacement: 0 };
    }
    const maxNodes = Math.max(0, Math.round(this.options.gpuReadbackInversionRepairMaxNodes ?? 0));
    if (this.nodeCount > maxNodes) return { hits: 0, displacement: 0 };
    const minRatio = Math.max(0.01, Math.min(0.8, finite(this.options.gpuReadbackInversionRepairMinAreaRatio, 0.1)));
    const strength = Math.max(0, Math.min(1, finite(this.options.gpuReadbackInversionRepairStrength, 0.3)));
    const maxStep = Math.max(0.01, finite(this.options.gpuReadbackInversionRepairMaxStep, 0.25));
    if (strength <= 0) return { hits: 0, displacement: 0 };

    const corrections = new Float32Array(Math.max(1, this.nodeCount) * 3);
    const weights = new Float32Array(Math.max(1, this.nodeCount));
    let hits = 0;
    for (let triIndex = 0; triIndex < this.triangles.length; triIndex++) {
      const tri = this.triangles[triIndex];
      const reference = this.referenceTriangles[triIndex];
      if (!reference) continue;
      const a = pointFromFlat(pos, tri[0]);
      const b = pointFromFlat(pos, tri[1]);
      const c = pointFromFlat(pos, tri[2]);
      const signedArea2 = dot(cross(sub(b, a), sub(c, a)), reference.normal);
      const minimum = reference.area2 * minRatio;
      if (signedArea2 >= minimum) continue;
      const gradients = [
        cross(sub(b, c), reference.normal),
        cross(sub(c, a), reference.normal),
        cross(sub(a, b), reference.normal),
      ];
      let denominator = 0;
      for (let local = 0; local < 3; local++) {
        if (pos[tri[local] * 4 + 3] <= 0.5) denominator += dot(gradients[local], gradients[local]);
      }
      if (denominator <= 1e-8) continue;
      const scale = Math.min(maxStep, ((minimum - signedArea2) / denominator) * strength);
      for (let local = 0; local < 3; local++) {
        const index = tri[local];
        if (pos[index * 4 + 3] > 0.5) continue;
        corrections[index * 3] += gradients[local].x * scale;
        corrections[index * 3 + 1] += gradients[local].y * scale;
        corrections[index * 3 + 2] += gradients[local].z * scale;
        weights[index] += 1;
      }
      hits++;
    }

    if (hits === 0) return { hits: 0, displacement: 0 };
    let displacement = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      if (!weights[i] || pos[i * 4 + 3] > 0.5) continue;
      const correction = clampVec3({
        x: corrections[i * 3] / weights[i],
        y: corrections[i * 3 + 1] / weights[i],
        z: corrections[i * 3 + 2] / weights[i],
      }, maxStep);
      pos[i * 4] += correction.x;
      pos[i * 4 + 1] += correction.y;
      pos[i * 4 + 2] += correction.z;
      vel[i * 4] *= 0.2;
      vel[i * 4 + 1] *= 0.2;
      vel[i * 4 + 2] *= 0.2;
      displacement += length3(correction);
    }
    displacement += this.projectReadbackEdges(pos, vel);
    return { hits, displacement };
  }

  repairReadbackSurfaceSeparation(pos, vel) {
    if (this.options.gpuReadbackSurfaceSeparationEnabled !== true || !this.triangles.length) {
      return { hits: 0, displacement: 0 };
    }
    const maxNodes = Math.max(0, Math.round(this.options.gpuReadbackSurfaceSeparationMaxNodes ?? 0));
    const interval = Math.max(1, Math.round(this.options.gpuReadbackSurfaceSeparationInterval ?? 1));
    if (this.nodeCount > maxNodes || (this.readbackCount || 0) % interval !== 0) {
      return { hits: 0, displacement: 0 };
    }

    const minDistance = Math.max(0, finite(this.options.gpuReadbackSurfaceSeparationDistance, 0));
    const strength = Math.max(0, Math.min(1, finite(this.options.gpuReadbackSurfaceSeparationStrength, 0.1)));
    if (minDistance <= 0 || strength <= 0) return { hits: 0, displacement: 0 };
    const maxStep = Math.max(0.01, finite(this.options.gpuReadbackSurfaceSeparationMaxStep, 0.25));
    const maxCandidates = Math.max(1, Math.round(this.options.gpuReadbackSurfaceSeparationCandidatesPerVertex ?? 16));
    const scanBudget = Math.max(maxCandidates, Math.round(this.options.gpuReadbackSurfaceSeparationScanBudget ?? 32));
    const vertexSlices = Math.max(1, Math.round(this.options.gpuReadbackSurfaceSeparationVertexSlices ?? 1));
    const vertexPhase = Math.floor((this.readbackCount || 0) / interval) % vertexSlices;
    const cellSize = Math.max(PHYSICS_CONFIG.linkDistance, minDistance * 2);
    const graphDistances = this.graphDistances || this.buildGraphDistances(2);
    const exclusionDepth = Math.max(0, Math.round(this.options.gpuCollisionGraphExclusionDepth ?? 1));
    const triangleGrid = new Map();
    const addCell = (key, tri) => {
      const bucket = triangleGrid.get(key) || [];
      bucket.push(tri);
      triangleGrid.set(key, bucket);
    };

    for (const tri of this.triangles) {
      const points = tri.map((index) => pointFromFlat(pos, index));
      const minX = Math.min(...points.map((p) => p.x)) - minDistance;
      const minY = Math.min(...points.map((p) => p.y)) - minDistance;
      const minZ = Math.min(...points.map((p) => p.z)) - minDistance;
      const maxX = Math.max(...points.map((p) => p.x)) + minDistance;
      const maxY = Math.max(...points.map((p) => p.y)) + minDistance;
      const maxZ = Math.max(...points.map((p) => p.z)) + minDistance;
      for (let gx = Math.floor(minX / cellSize); gx <= Math.floor(maxX / cellSize); gx++) {
        for (let gy = Math.floor(minY / cellSize); gy <= Math.floor(maxY / cellSize); gy++) {
          for (let gz = Math.floor(minZ / cellSize); gz <= Math.floor(maxZ / cellSize); gz++) {
            addCell(`${gx},${gy},${gz}`, tri);
          }
        }
      }
    }

    const corrections = new Float32Array(Math.max(1, this.nodeCount) * 3);
    const weights = new Float32Array(Math.max(1, this.nodeCount));
    const addCorrection = (index, normal, scale) => {
      if (pos[index * 4 + 3] > 0.5) return;
      corrections[index * 3] += normal.x * scale;
      corrections[index * 3 + 1] += normal.y * scale;
      corrections[index * 3 + 2] += normal.z * scale;
      weights[index] += 1;
    };
    let hits = 0;

    for (let i = 0; i < this.nodeCount; i++) {
      if (i % vertexSlices !== vertexPhase) continue;
      const p = pointFromFlat(pos, i);
      const cx = Math.floor(p.x / cellSize);
      const cy = Math.floor(p.y / cellSize);
      const cz = Math.floor(p.z / cellSize);
      const seen = new Set();
      const candidates = [];
      let scanned = 0;
      candidateCells: for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            for (const tri of triangleGrid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
              if (tri.includes(i) || tri.some((index) => this.isGraphLocal(graphDistances, i, index, exclusionDepth))) continue;
              const key = tri.join('-');
              if (seen.has(key)) continue;
              seen.add(key);
              scanned++;
              const points = tri.map((index) => pointFromFlat(pos, index));
              const closest = closestPointOnTriangle(p, points[0], points[1], points[2]);
              const delta = sub(p, closest);
              const distance = length3(delta);
              if (distance < minDistance) {
                candidates.push({ tri, points, delta, distance });
                candidates.sort((a, b) => a.distance - b.distance);
                if (candidates.length > maxCandidates) candidates.pop();
              }
              if (scanned >= scanBudget) break candidateCells;
            }
          }
        }
      }
      for (const candidate of candidates) {
        const { tri, points, delta, distance } = candidate;
        const triIndex = this.triangleIndexes.get(tri);
        let normal = this.referenceTriangles[triIndex]?.normal
          || normalize3(cross(sub(points[1], points[0]), sub(points[2], points[0])));
        if (length3(normal) <= 1e-8) continue;
        if (distance > 1e-6 && dot(delta, normal) >= 0) {
          normal = scalePoint(delta, 1 / distance);
        }
        const scale = Math.min(maxStep, (minDistance - distance) * strength);
        addCorrection(i, normal, scale * 0.5);
        normal = scalePoint(normal, -1);
        addCorrection(tri[0], normal, scale / 6);
        addCorrection(tri[1], normal, scale / 6);
        addCorrection(tri[2], normal, scale / 6);
        hits++;
      }
    }

    if (hits === 0) return { hits: 0, displacement: 0 };
    let displacement = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      if (!weights[i] || pos[i * 4 + 3] > 0.5) continue;
      const correction = clampVec3({
        x: corrections[i * 3] / weights[i],
        y: corrections[i * 3 + 1] / weights[i],
        z: corrections[i * 3 + 2] / weights[i],
      }, maxStep);
      pos[i * 4] += correction.x;
      pos[i * 4 + 1] += correction.y;
      pos[i * 4 + 2] += correction.z;
      vel[i * 4] *= 0.25;
      vel[i * 4 + 1] *= 0.25;
      vel[i * 4 + 2] *= 0.25;
      displacement += length3(correction);
    }
    return { hits, displacement };
  }

  repairReadbackShellInflation(pos, vel) {
    if (this.options.gpuReadbackShellInflationEnabled !== true) return { hits: 0, displacement: 0 };
    if (!this.triangles.length) return { hits: 0, displacement: 0 };
    const maxNodes = Math.max(0, Math.round(this.options.gpuReadbackShellInflationMaxNodes ?? 0));
    if (this.nodeCount > maxNodes) return { hits: 0, displacement: 0 };
    const interval = Math.max(1, Math.round(this.options.gpuReadbackShellInflationInterval ?? 1));
    if ((this.readbackCount || 0) % interval !== 0) return { hits: 0, displacement: 0 };

    const area = surfaceAreaFromTriangles(pos, this.triangles);
    if (!(area > 1e-6)) return { hits: 0, displacement: 0 };
    const center = flatCenter(pos, this.nodeCount);
    const targetRadius = Math.sqrt(area / (4 * Math.PI))
      * Math.max(0.5, finite(this.options.gpuReadbackShellInflationRadiusScale, 1));
    const minRadius = targetRadius
      * Math.max(0.1, Math.min(1, finite(this.options.gpuReadbackShellInflationMinRadiusRatio, 0.8)));
    const strength = Math.max(0, Math.min(1, finite(this.options.gpuReadbackShellInflationStrength, 0.1)));
    const maxStep = Math.max(0.05, finite(this.options.gpuReadbackShellInflationMaxStep, PHYSICS_CONFIG.linkDistance * 0.035));
    if (!(targetRadius > 1e-6) || strength <= 0) return { hits: 0, displacement: 0 };

    const normals = new Float32Array(Math.max(1, this.nodeCount) * 3);
    for (const tri of this.triangles) {
      const a = pointFromFlat(pos, tri[0]);
      const b = pointFromFlat(pos, tri[1]);
      const c = pointFromFlat(pos, tri[2]);
      const raw = cross(sub(b, a), sub(c, a));
      const triCenter = {
        x: (a.x + b.x + c.x) / 3,
        y: (a.y + b.y + c.y) / 3,
        z: (a.z + b.z + c.z) / 3,
      };
      const oriented = dot(sub(triCenter, center), raw) < 0
        ? { x: -raw.x, y: -raw.y, z: -raw.z }
        : raw;
      for (const index of tri) {
        normals[index * 3] += oriented.x;
        normals[index * 3 + 1] += oriented.y;
        normals[index * 3 + 2] += oriented.z;
      }
    }

    let hits = 0;
    let displacement = 0;
    for (let i = 0; i < this.nodeCount; i++) {
      if (pos[i * 4 + 3] > 0.5) continue;
      const p = pointFromFlat(pos, i);
      const radial = sub(p, center);
      const radius = length3(radial);
      if (radius >= minRadius) continue;
      const normal = normalize3({
        x: normals[i * 3],
        y: normals[i * 3 + 1],
        z: normals[i * 3 + 2],
      }, normalize3(radial, { x: 0, y: 1, z: 0 }));
      let direction = normalize3({
        x: normal.x + normalize3(radial, normal).x,
        y: normal.y + normalize3(radial, normal).y,
        z: normal.z + normalize3(radial, normal).z,
      }, normal);
      if (dot(direction, radial) < 0) direction = { x: -direction.x, y: -direction.y, z: -direction.z };
      const scale = Math.min(maxStep, (minRadius - radius) * strength);
      if (!(scale > 1e-6)) continue;
      pos[i * 4] += direction.x * scale;
      pos[i * 4 + 1] += direction.y * scale;
      pos[i * 4 + 2] += direction.z * scale;
      vel[i * 4] *= 0.5;
      vel[i * 4 + 1] *= 0.5;
      vel[i * 4 + 2] *= 0.5;
      displacement += scale;
      hits++;
    }

    if (hits > 0) {
      displacement += this.projectReadbackEdges(pos, vel);
    }
    return { hits, displacement };
  }

  projectReadbackEdges(pos, vel) {
    const passes = Math.max(0, Math.round(this.options.gpuReadbackRepairEdgePasses ?? 1));
    const minLength = Math.max(0.001, finite(this.options.gpuCollisionEdgeMinLength, PHYSICS_CONFIG.linkDistance));
    const maxLength = Math.max(minLength, finite(this.options.gpuCollisionEdgeMaxLength, PHYSICS_CONFIG.linkDistance));
    let totalDisplacement = 0;
    for (let pass = 0; pass < passes; pass++) {
      for (const link of this.links) {
        const a = link.source;
        const b = link.target;
        const scale = (link.targetRestLength || PHYSICS_CONFIG.linkDistance) / PHYSICS_CONFIG.linkDistance;
        const edgeMin = minLength * scale;
        const edgeMax = maxLength * scale;
        const ax = pos[a * 4];
        const ay = pos[a * 4 + 1];
        const az = pos[a * 4 + 2];
        const bx = pos[b * 4];
        const by = pos[b * 4 + 1];
        const bz = pos[b * 4 + 2];
        const dx = bx - ax;
        const dy = by - ay;
        const dz = bz - az;
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= 1e-6) continue;
        const target = dist < edgeMin ? edgeMin : (dist > edgeMax ? edgeMax : dist);
        const error = dist - target;
        if (Math.abs(error) <= 1e-4) continue;
        const fixedA = pos[a * 4 + 3] > 0.5;
        const fixedB = pos[b * 4 + 3] > 0.5;
        if (fixedA && fixedB) continue;
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;
        const moveA = fixedA ? 0 : (fixedB ? 1 : 0.5);
        const moveB = fixedB ? 0 : (fixedA ? 1 : 0.5);
        const axMove = nx * error * moveA;
        const ayMove = ny * error * moveA;
        const azMove = nz * error * moveA;
        const bxMove = nx * error * moveB;
        const byMove = ny * error * moveB;
        const bzMove = nz * error * moveB;
        if (!fixedA) {
          pos[a * 4] += axMove;
          pos[a * 4 + 1] += ayMove;
          pos[a * 4 + 2] += azMove;
          vel[a * 4] = 0;
          vel[a * 4 + 1] = 0;
          vel[a * 4 + 2] = 0;
          totalDisplacement += Math.hypot(axMove, ayMove, azMove);
        }
        if (!fixedB) {
          pos[b * 4] -= bxMove;
          pos[b * 4 + 1] -= byMove;
          pos[b * 4 + 2] -= bzMove;
          vel[b * 4] = 0;
          vel[b * 4 + 1] = 0;
          vel[b * 4 + 2] = 0;
          totalDisplacement += Math.hypot(bxMove, byMove, bzMove);
        }
      }
    }
    return totalDisplacement;
  }
}
