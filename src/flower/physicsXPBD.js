import { PHYSICS_CONFIG } from './physicsConfig.js';
import { separateVertices } from './vertexSeparation.js';
import { orientTriangleIndices } from './triangleOrientation.js';
import {
  computeMorphogeneticEdgeRestLength,
  computeMorphogeneticHingeRest,
  computeMorphogeneticTriangleRestArea,
  computeMorphogeneticVolumeRelief,
  hasActiveMorphogenesis,
  readNodeMorphogenesis,
} from './topologyHandoff.js';

function finiteOr(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function vec(x = 0, y = 0, z = 0) {
  return { x, y, z };
}

function add(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function mul(a, s) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a, b) {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function length(a) {
  return Math.hypot(a.x, a.y, a.z);
}

function normalize(a) {
  const len = length(a);
  return len > 1e-9 ? mul(a, 1 / len) : vec(0, 1, 0);
}

function distance(a, b) {
  return length(sub(a, b));
}

function deterministicDirection(a, b) {
  const seed = ((a + 1) * 1103515245 + (b + 1) * 12345) >>> 0;
  const x = ((seed & 255) / 255) - 0.5;
  const y = (((seed >>> 8) & 255) / 255) - 0.5;
  const z = (((seed >>> 16) & 255) / 255) - 0.5;
  return normalize({ x, y, z });
}

function pairKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function pairCode(a, b, stride) {
  return a < b ? a * stride + b : b * stride + a;
}

function nodeIsFixed(node, options = PHYSICS_CONFIG.xpbd) {
  return node?.xpbdFreeze || (!options.ignoreFixedVertices && (node?.fx !== undefined || node?.fy !== undefined || node?.fz !== undefined));
}

function inverseMass(node, options = PHYSICS_CONFIG.xpbd) {
  if (!node || nodeIsFixed(node, options)) return 0;
  const mass = Math.max(1e-6, finiteOr(node.mass, 1));
  const stiffness = Math.max(0, Math.min(1, finiteOr(node.stiffness, 0)));
  return (1 - stiffness) / mass;
}

function signedVolume(nodes, triangles) {
  let total = 0;
  for (const tri of triangles) {
    const a = nodes[tri.a];
    const b = nodes[tri.b];
    const c = nodes[tri.c];
    if (!a || !b || !c) continue;
    total += dot(a, cross(b, c)) / 6;
  }
  return total;
}

function triangleArea(a, b, c) {
  return 0.5 * length(cross(sub(b, a), sub(c, a)));
}

function targetTriangleArea() {
  return (Math.sqrt(3) / 4) * PHYSICS_CONFIG.linkDistance * PHYSICS_CONFIG.linkDistance;
}

function targetVolumeFromArea(area) {
  if (!Number.isFinite(area) || area <= 0) return 0;
  return Math.pow(area, 1.5) / (6 * Math.sqrt(Math.PI));
}

function fibonacciDirection(index, count) {
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const y = count <= 1 ? 0 : 1 - (2 * index) / (count - 1);
  const radius = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = index * goldenAngle;
  return {
    x: Math.cos(theta) * radius,
    y,
    z: Math.sin(theta) * radius,
  };
}

function segmentClosestParameters(p1, q1, p2, q2) {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;

  if (a <= 1e-12 && e <= 1e-12) return { s: 0, t: 0 };
  if (a <= 1e-12) {
    t = Math.max(0, Math.min(1, f / e));
    return { s: 0, t };
  }

  const c = dot(d1, r);
  if (e <= 1e-12) {
    s = Math.max(0, Math.min(1, -c / a));
    return { s, t: 0 };
  }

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
  return { s, t };
}

function segmentTriangleIntersection(p0, p1, a, b, c) {
  const epsilon = 1e-7;
  const direction = sub(p1, p0);
  const edge1 = sub(b, a);
  const edge2 = sub(c, a);
  const h = cross(direction, edge2);
  const det = dot(edge1, h);
  if (Math.abs(det) < epsilon) return null;
  const invDet = 1 / det;
  const s = sub(p0, a);
  const u = invDet * dot(s, h);
  if (u <= epsilon || u >= 1 - epsilon) return null;
  const q = cross(s, edge1);
  const v = invDet * dot(direction, q);
  if (v <= epsilon || u + v >= 1 - epsilon) return null;
  const t = invDet * dot(edge2, q);
  if (t <= epsilon || t >= 1 - epsilon) return null;
  return { t, normal: normalize(cross(edge1, edge2)) };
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
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return add(a, mul(ab, v));
  }

  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return add(a, mul(ac, w));
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return add(b, mul(sub(c, b), w));
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return add(a, add(mul(ab, v), mul(ac, w)));
}

function applyConstraint(nodes, indices, gradients, constraint, compliance, dt, stiffness = 1, lambda = 0) {
  const alpha = compliance / (dt * dt);
  let denom = alpha;
  for (let i = 0; i < indices.length; i++) {
    denom += inverseMass(nodes[indices[i]]) * dot(gradients[i], gradients[i]);
  }
  if (denom <= 1e-12) return { adjusted: 0, lambda };

  const deltaLambda = (-constraint - alpha * lambda) / denom;
  const nextLambda = lambda + deltaLambda;
  let adjusted = 0;
  for (let i = 0; i < indices.length; i++) {
    const node = nodes[indices[i]];
    const w = inverseMass(node);
    if (w <= 0) continue;
    const correction = mul(gradients[i], deltaLambda * w * stiffness);
    node.x += correction.x;
    node.y += correction.y;
    node.z += correction.z;
    adjusted++;
  }
  return { adjusted, lambda: nextLambda };
}

export class PhysicsXPBD {
  constructor(options = {}) {
    this.options = { ...PHYSICS_CONFIG.xpbd, ...options };
    this.nodes = [];
    this.links = [];
    this.linkPairs = new Set();
    this.graphDistances = [];
    this.triangles = [];
    this.hinges = [];
    this.hingeRestDistances = [];
    this.morphogeneticVolumeRelief = 0;
    this.restVolume = 0;
    this.anchorCenter = vec(0, 0, 0);
    this.growthLockTicksRemaining = 0;
    this.alpha = this.options.initialAlpha;
    this.tickCount = 0;
  }

  init(nodes, links = [], indices = []) {
    const previousById = new Map(this.nodes.map((node) => [node.id ?? node.index, node]));
    const hadPreviousState = previousById.size > 0;
    this.nodes = (nodes || []).map((node, index) => ({
      ...node,
      index,
      isNew: hadPreviousState && !previousById.has(node.id ?? index),
      rootFrameAnchor: node.rootFrame
        ? { x: finiteOr(node.x), y: finiteOr(node.y), z: finiteOr(node.z) }
        : null,
      ...this.preservedState(node, index, previousById),
    }));
    this.links = this.buildLinks(links);
    this.linkPairs = new Set(this.links.map((link) => pairCode(link.a, link.b, this.nodes.length)));
    this.graphDistances = this.buildGraphDistances();
    this.triangles = this.buildTriangles(indices);
    if (hadPreviousState) this.placeNewNodesFromSurface();
    if (!hadPreviousState) this.reseedClosedSurface();
    this.refreshMorphogeneticLinkRestLengths();
    this.anchorCenter = hadPreviousState ? this.anchorCenter : this.currentCenter();
    this.hinges = this.buildHinges();
    this.hingeRestDistances = this.hinges.map((hinge) => hinge.restLength);
    this.morphogeneticVolumeRelief = computeMorphogeneticVolumeRelief(this.nodes);
    this.updateRestVolume();
    if (hadPreviousState) {
      this.preRelaxGrowthPatch();
      this.updateRestVolume();
    }
    this.configureGrowthPatchLock();
    this.alpha = Math.max(this.alpha || 0, this.options.initialAlpha);
    this.tickCount = 0;
  }

  growthPatchMovableIndices(depth) {
    const newIndices = this.nodes.filter((node) => node.isNew).map((node) => node.index);
    const movable = new Set(newIndices);
    if (newIndices.length === 0) return movable;

    const adjacency = new Map(this.nodes.map((_, index) => [index, new Set()]));
    for (const link of this.links) {
      adjacency.get(link.a)?.add(link.b);
      adjacency.get(link.b)?.add(link.a);
    }

    let frontier = new Set(newIndices);
    for (let i = 0; i < Math.max(0, depth || 0); i++) {
      const next = new Set();
      for (const index of frontier) {
        for (const neighbor of adjacency.get(index) || []) {
          if (!movable.has(neighbor)) next.add(neighbor);
          movable.add(neighbor);
        }
      }
      frontier = next;
    }
    return movable;
  }

  updateRestVolume() {
    const signedRestVolume = signedVolume(this.nodes, this.triangles);
    const targetArea = this.triangles.reduce((sum, tri) => sum + tri.restArea, 0);
    const morphogeneticVolumeRelief = Math.max(
      0,
      Math.min(0.80, this.morphogeneticVolumeRelief ?? computeMorphogeneticVolumeRelief(this.nodes)),
    );
    const minimumVolume = targetVolumeFromArea(targetArea) * (1 - morphogeneticVolumeRelief);
    const sign = signedRestVolume < 0 ? -1 : 1;
    this.restVolume = sign * Math.max(Math.abs(signedRestVolume), minimumVolume);
  }

  preRelaxGrowthPatch() {
    const steps = Math.max(0, Math.round(this.options.growthPatchPreRelaxSteps || 0));
    if (steps <= 0 || !this.nodes.some((node) => node.isNew)) return;
    const movable = this.growthPatchMovableIndices(this.options.growthPatchPreRelaxNeighborDepth || 0);
    if (movable.size === 0 || movable.size === this.nodes.length) return;

    for (const node of this.nodes) node.xpbdFreeze = !movable.has(node.index);
    for (let step = 0; step < steps; step++) {
      this.resetLambdas();
      for (let pass = 0; pass < Math.max(1, this.options.iterations); pass++) {
        this.solveEdges();
        this.solveAreas();
        this.solveHinges();
        this.solveVolume();
        if (pass <= 1) this.solveVertexSeparation();
        for (let edgePass = 0; edgePass < Math.max(1, this.options.finalEdgeIterations || 1); edgePass++) {
          this.solveEdges();
        }
      }
    }
    for (const node of this.nodes) {
      node.xpbdFreeze = false;
      node.px = node.x;
      node.py = node.y;
      node.pz = node.z;
      if (node.isNew || movable.has(node.index)) {
        node.vx = 0;
        node.vy = 0;
        node.vz = 0;
        node.ivx = 0;
        node.ivy = 0;
        node.ivz = 0;
      }
    }
  }

  configureGrowthPatchLock() {
    for (const node of this.nodes) node.xpbdAnchor = null;
    const newIndices = this.nodes.filter((node) => node.isNew).map((node) => node.index);
    if (newIndices.length === 0 || this.options.growthPatchSettleTicks <= 0) {
      this.growthLockTicksRemaining = 0;
      return;
    }

    const movable = this.growthPatchMovableIndices(this.options.growthPatchNeighborDepth || 0);

    for (const node of this.nodes) {
      node.xpbdAnchor = movable.has(node.index)
        ? null
        : { x: finiteOr(node.x), y: finiteOr(node.y), z: finiteOr(node.z) };
    }
    this.growthLockTicksRemaining = this.options.growthPatchSettleTicks;
  }

  placeNewNodesFromSurface() {
    const newNodes = this.nodes.filter((node) => node.isNew);
    if (newNodes.length === 0) return;
    const shellCenter = this.currentCenter();
    const adjacency = new Map(this.nodes.map((_, index) => [index, new Set()]));
    for (const link of this.links) {
      adjacency.get(link.a)?.add(link.b);
      adjacency.get(link.b)?.add(link.a);
    }
    const incidentTriangles = new Map(newNodes.map((node) => [node.index, []]));
    for (const tri of this.triangles) {
      if (incidentTriangles.has(tri.a)) incidentTriangles.get(tri.a).push(tri);
      if (incidentTriangles.has(tri.b)) incidentTriangles.get(tri.b).push(tri);
      if (incidentTriangles.has(tri.c)) incidentTriangles.get(tri.c).push(tri);
    }

    for (const node of newNodes) {
      const incident = incidentTriangles.get(node.index) || [];
      const fanNeighborIndices = new Set();
      for (const tri of incident) {
        if (tri.a !== node.index && !this.nodes[tri.a]?.isNew) fanNeighborIndices.add(tri.a);
        if (tri.b !== node.index && !this.nodes[tri.b]?.isNew) fanNeighborIndices.add(tri.b);
        if (tri.c !== node.index && !this.nodes[tri.c]?.isNew) fanNeighborIndices.add(tri.c);
      }
      const neighborIndices = fanNeighborIndices.size > 0
        ? Array.from(fanNeighborIndices)
        : Array.from(adjacency.get(node.index) || []);
      const neighbors = neighborIndices
        .map((index) => this.nodes[index])
        .filter((candidate) => candidate && !candidate.isNew);
      if (neighbors.length === 0) continue;

      const centroid = mul(neighbors.reduce((acc, neighbor) => add(acc, neighbor), vec(0, 0, 0)), 1 / neighbors.length);
      let normal = deterministicDirection(node.id ?? node.index, neighbors[0].id ?? neighbors[0].index);
      const fanNormal = incident.reduce((acc, tri) => {
        const vertices = [tri.a, tri.b, tri.c].filter((index) => index !== node.index && !this.nodes[index]?.isNew);
        if (vertices.length !== 2) return acc;
        return add(acc, cross(sub(this.nodes[vertices[0]], centroid), sub(this.nodes[vertices[1]], centroid)));
      }, vec(0, 0, 0));
      if (length(fanNormal) > 1e-6) {
        normal = normalize(fanNormal);
      }
      if (neighbors.length >= 3) {
        if (length(fanNormal) <= 1e-6) {
          for (let i = 1; i + 1 < neighbors.length; i++) {
            const candidate = cross(sub(neighbors[i], neighbors[0]), sub(neighbors[i + 1], neighbors[0]));
            if (length(candidate) > 1e-6) {
              normal = normalize(candidate);
              break;
            }
          }
        }
      } else if (neighbors.length === 2) {
        const edge = sub(neighbors[1], neighbors[0]);
        const fallback = deterministicDirection(node.id ?? node.index, neighbors[0].id ?? neighbors[0].index);
        const candidate = cross(edge, fallback);
        if (length(candidate) > 1e-6) normal = normalize(candidate);
      }
      const outward = sub(centroid, shellCenter);
      if (dot(normal, outward) < 0) normal = mul(normal, -1);
      if (length(outward) > 1e-6) normal = normalize(add(normal, mul(normalize(outward), 0.35)));

      let seedScale = 1;
      if (hasActiveMorphogenesis(node)) {
        const morph = readNodeMorphogenesis(node);
        seedScale = Math.min(1.65, Math.max(0.55, finiteOr(node?.morphogenesis?.restScale, morph.restScale)));
        const polarityLength = length(morph.polarity);
        if (polarityLength > 1e-6 && Math.abs(morph.anisotropy) > 1e-3) {
          const polarityUnit = mul(morph.polarity, 1 / polarityLength);
          normal = normalize(add(normal, mul(polarityUnit, morph.anisotropy * 0.28)));
        }
      }
      const targetEdgeDistance = PHYSICS_CONFIG.linkDistance * seedScale;
      let offset = targetEdgeDistance * (fanNeighborIndices.size >= 3 ? 0.6 : 0.9);
      if (fanNeighborIndices.size >= 3) {
        const radiusToNeighbors = neighbors.reduce((sum, neighbor) => sum + length(sub(neighbor, centroid)), 0) / neighbors.length;
        const height = Math.sqrt(Math.max(0, targetEdgeDistance ** 2 - radiusToNeighbors ** 2));
        if (Number.isFinite(height) && height > offset) offset = height;
      }
      node.x = centroid.x + normal.x * offset;
      node.y = centroid.y + normal.y * offset;
      node.z = centroid.z + normal.z * offset;
      node.px = node.x;
      node.py = node.y;
      node.pz = node.z;
      node.vx = 0;
      node.vy = 0;
      node.vz = 0;
      node.ivx = 0;
      node.ivy = 0;
      node.ivz = 0;
    }
  }

  currentCenter() {
    if (this.nodes.length === 0) return vec(0, 0, 0);
    const sum = this.nodes.reduce((acc, node) => ({
      x: acc.x + finiteOr(node.x),
      y: acc.y + finiteOr(node.y),
      z: acc.z + finiteOr(node.z),
    }), vec(0, 0, 0));
    return mul(sum, 1 / this.nodes.length);
  }

  preservedState(node, index, previousById) {
    const previous = previousById.get(node.id ?? index);
    const source = previous || node;
    const velocitySource = previous || node;
    const x = finiteOr(source.x);
    const y = finiteOr(source.y);
    const z = finiteOr(source.z);
    return {
      x,
      y,
      z,
      px: x,
      py: y,
      pz: z,
      vx: finiteOr(velocitySource.vx) * this.options.topologyVelocityRetention,
      vy: finiteOr(velocitySource.vy) * this.options.topologyVelocityRetention,
      vz: finiteOr(velocitySource.vz) * this.options.topologyVelocityRetention,
      ivx: finiteOr(velocitySource.ivx, finiteOr(velocitySource.vx)) * this.options.topologyVelocityRetention,
      ivy: finiteOr(velocitySource.ivy, finiteOr(velocitySource.vy)) * this.options.topologyVelocityRetention,
      ivz: finiteOr(velocitySource.ivz, finiteOr(velocitySource.vz)) * this.options.topologyVelocityRetention,
    };
  }

  reseedClosedSurface() {
    if (!this.options.reseedClosedSurfaceOnInit || this.triangles.length === 0 || this.nodes.length < 4) return;
    const movable = this.nodes.filter((node) => inverseMass(node, this.options) > 0);
    if (movable.length === 0) return;

    const fixedRoot = this.nodes.find((node) => !this.options.ignoreFixedVertices && inverseMass(node, this.options) === 0) || this.nodes[0];
    const center = vec(
      finiteOr(fixedRoot?.x),
      finiteOr(fixedRoot?.y),
      finiteOr(fixedRoot?.z),
    );
    const radius = Math.max(
      PHYSICS_CONFIG.linkDistance * 1.25,
      PHYSICS_CONFIG.linkDistance * Math.sqrt(Math.max(1, this.nodes.length)) * 0.72,
    );
    const blend = Math.max(0, Math.min(1, this.options.reseedBlend ?? 1));
    const ordered = movable.slice().sort((a, b) => (a.id ?? a.index) - (b.id ?? b.index));

    for (let i = 0; i < ordered.length; i++) {
      const node = ordered[i];
      const direction = fibonacciDirection(i, ordered.length);
      const target = {
        x: center.x + direction.x * radius,
        y: center.y + (direction.y + 0.35) * radius,
        z: center.z + direction.z * radius,
      };
      node.x = finiteOr(node.x) * (1 - blend) + target.x * blend;
      node.y = finiteOr(node.y) * (1 - blend) + target.y * blend;
      node.z = finiteOr(node.z) * (1 - blend) + target.z * blend;
      node.px = node.x;
      node.py = node.y;
      node.pz = node.z;
      node.vx = 0;
      node.vy = 0;
      node.vz = 0;
    }
  }

  buildLinks(links) {
    const byId = new Map(this.nodes.map((node, index) => [node.id ?? index, index]));
    const seen = new Set();
    const result = [];
    const endpointIndex = (endpoint) => {
      const value = endpoint?.id ?? endpoint;
      if (byId.has(value)) return byId.get(value);
      return Number.isInteger(value) && value >= 0 && value < this.nodes.length ? value : -1;
    };
    for (const link of links || []) {
      const a = endpointIndex(link.source);
      const b = endpointIndex(link.target);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) continue;
      const key = pairKey(a, b);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        a,
        b,
        restLength: computeMorphogeneticEdgeRestLength(this.nodes[a], this.nodes[b], PHYSICS_CONFIG.linkDistance),
        lambda: 0,
      });
    }
    return result;
  }

  refreshMorphogeneticLinkRestLengths() {
    for (const link of this.links) {
      link.restLength = computeMorphogeneticEdgeRestLength(
        this.nodes[link.a],
        this.nodes[link.b],
        PHYSICS_CONFIG.linkDistance,
      );
    }
  }

  updateMorphogeneticTargets(nodes = []) {
    if (!Array.isArray(nodes) || nodes.length === 0) return;
    const byId = new Map(nodes.map((node, index) => [node.id ?? index, node]));
    for (const localNode of this.nodes) {
      const updated = byId.get(localNode.id ?? localNode.index);
      if (!updated) continue;
      if (updated.morphogenesis !== undefined) localNode.morphogenesis = updated.morphogenesis;
      if (updated.polarity !== undefined) localNode.polarity = updated.polarity;
    }
    this.refreshMorphogeneticLinkRestLengths();
    for (const tri of this.triangles) {
      tri.restArea = computeMorphogeneticTriangleRestArea(
        this.nodes[tri.a],
        this.nodes[tri.b],
        this.nodes[tri.c],
        PHYSICS_CONFIG.linkDistance,
      );
    }
    const stride = this.nodes.length;
    for (const hinge of this.hinges) {
      const linkedOpposites = this.linkPairs.has(pairCode(hinge.a, hinge.b, stride));
      const { restLength, curvature } = computeMorphogeneticHingeRest(
        this.nodes[hinge.a],
        this.nodes[hinge.b],
        this.nodes[hinge.e0],
        this.nodes[hinge.e1],
        linkedOpposites,
        PHYSICS_CONFIG.linkDistance,
      );
      hinge.restLength = restLength;
      hinge.curvature = curvature;
    }
    this.hingeRestDistances = this.hinges.map((hinge) => hinge.restLength);
    this.morphogeneticVolumeRelief = computeMorphogeneticVolumeRelief(this.nodes);
    this.updateRestVolume();
  }

  buildGraphDistances(maxDepth = 2) {
    const distances = Array.from({ length: this.nodes.length }, () => new Map());
    const adjacency = new Map(this.nodes.map((_, index) => [index, []]));
    for (const link of this.links) {
      adjacency.get(link.a)?.push(link.b);
      adjacency.get(link.b)?.push(link.a);
    }
    for (let start = 0; start < this.nodes.length; start++) {
      distances[start].set(start, 0);
      const queue = [{ index: start, distance: 0 }];
      for (let cursor = 0; cursor < queue.length; cursor++) {
        const item = queue[cursor];
        if (item.distance >= maxDepth) continue;
        for (const next of adjacency.get(item.index) || []) {
          if (distances[start].has(next)) continue;
          distances[start].set(next, item.distance + 1);
          queue.push({ index: next, distance: item.distance + 1 });
        }
      }
    }
    return distances;
  }

  isLocalPair(a, b, maxDepth = 2) {
    return (this.graphDistances[a]?.get(b) ?? Infinity) <= maxDepth;
  }

  isLocalEdgeTriangle(edgeA, edgeB, tri, maxDepth = 2) {
    return this.isLocalPair(edgeA, tri.a, maxDepth)
      || this.isLocalPair(edgeA, tri.b, maxDepth)
      || this.isLocalPair(edgeA, tri.c, maxDepth)
      || this.isLocalPair(edgeB, tri.a, maxDepth)
      || this.isLocalPair(edgeB, tri.b, maxDepth)
      || this.isLocalPair(edgeB, tri.c, maxDepth);
  }

  buildTriangles(indices) {
    const orientedIndices = orientTriangleIndices(this.nodes, indices || []);
    const triangles = [];
    for (let i = 0; i + 2 < orientedIndices.length; i += 3) {
      const a = orientedIndices[i];
      const b = orientedIndices[i + 1];
      const c = orientedIndices[i + 2];
      if (!Number.isInteger(a) || !Number.isInteger(b) || !Number.isInteger(c)) continue;
      if (a === b || b === c || a === c) continue;
      if (!this.nodes[a] || !this.nodes[b] || !this.nodes[c]) continue;
      triangles.push({
        a,
        b,
        c,
        restArea: computeMorphogeneticTriangleRestArea(
          this.nodes[a],
          this.nodes[b],
          this.nodes[c],
          PHYSICS_CONFIG.linkDistance,
        ),
        lambda: 0,
      });
    }
    return triangles;
  }

  buildHinges() {
    const edgeFaces = new Map();
    this.triangles.forEach((tri, faceIndex) => {
      for (const [a, b, opposite] of [[tri.a, tri.b, tri.c], [tri.b, tri.c, tri.a], [tri.c, tri.a, tri.b]]) {
        const key = pairKey(a, b);
        const bucket = edgeFaces.get(key) || [];
        bucket.push({ faceIndex, opposite, e0: a, e1: b });
        edgeFaces.set(key, bucket);
      }
    });

    const hinges = [];
    for (const faces of edgeFaces.values()) {
      if (faces.length !== 2) continue;
      const a = faces[0].opposite;
      const b = faces[1].opposite;
      if (a === b) continue;
      const e0 = faces[0].e0;
      const e1 = faces[0].e1;
      const flipSign = faces[1].e0 === e1 ? 1 : -1;
      const linkedOpposites = this.linkPairs.has(pairCode(a, b, this.nodes.length));
      const { restLength, curvature } = computeMorphogeneticHingeRest(
        this.nodes[a],
        this.nodes[b],
        this.nodes[e0],
        this.nodes[e1],
        linkedOpposites,
        PHYSICS_CONFIG.linkDistance,
      );
      hinges.push({ a, b, e0, e1, flipSign, restLength, curvature, lambda: 0 });
    }
    return hinges;
  }

  setAlpha(alpha) {
    this.alpha = Math.max(this.alpha, Number(alpha) || 0);
  }

  restart(alpha = this.options.resetAlpha) {
    this.setAlpha(alpha);
  }

  tick(steps = 1) {
    const count = Math.max(1, Math.round(steps || 1));
    let adjusted = 0;
    for (let i = 0; i < count; i++) {
      adjusted += this.step();
    }
    return {
      positions: this.nodes.map((node) => ({ x: node.x, y: node.y, z: node.z })),
      velocities: this.nodes.map((node) => ({ x: node.vx || 0, y: node.vy || 0, z: node.vz || 0 })),
      adjusted,
    };
  }

  step() {
    const substeps = Math.max(1, Math.round(this.options.substeps || 1));
    let adjusted = 0;
    for (let substep = 0; substep < substeps; substep++) {
      this.integrate();
      this.resetLambdas();
      for (let pass = 0; pass < Math.max(1, this.options.iterations); pass++) {
        adjusted += this.solveEdges();
        adjusted += this.solveAreas();
        adjusted += this.solveHinges();
        adjusted += this.solveVolume();
        adjusted += this.solveCollisions(pass, Math.max(1, this.options.iterations));
        for (let edgePass = 0; edgePass < Math.max(1, this.options.finalEdgeIterations || 1); edgePass++) {
          adjusted += this.solveEdges();
        }
      }
      this.applyCentroidAnchor();
      this.applyGrowthPatchAnchors();
      this.applyRootFrameAnchors();
      const cleaned = this.cleanupIntersections(substep);
      if (cleaned > 0) {
        for (let edgePass = 0; edgePass < Math.max(1, this.options.finalEdgeIterations || 1); edgePass++) {
          adjusted += this.solveEdges();
        }
        for (const node of this.nodes) {
          node.px = node.x;
          node.py = node.y;
          node.pz = node.z;
          node.ivx = 0;
          node.ivy = 0;
          node.ivz = 0;
          node.vx = 0;
          node.vy = 0;
          node.vz = 0;
        }
      }
      this.updateVelocities();
      this.dampAngularVelocityAroundRoot();
    }
    if (this.growthLockTicksRemaining > 0) {
      this.growthLockTicksRemaining -= 1;
      if (this.growthLockTicksRemaining === 0) {
        for (const node of this.nodes) node.xpbdAnchor = null;
      }
    }
    this.tickCount += 1;
    this.alpha *= 1 - Math.max(0, Math.min(1, this.options.alphaDecay));
    return adjusted;
  }

  applyCentroidAnchor() {
    const strength = Math.max(0, Math.min(1, this.options.centroidAnchorStrength ?? 0));
    if (strength <= 0 || this.nodes.length === 0) return;
    const center = this.currentCenter();
    const correction = mul(sub(this.anchorCenter, center), strength);
    for (const node of this.nodes) {
      if (inverseMass(node, this.options) <= 0) continue;
      node.x += correction.x;
      node.y += correction.y;
      node.z += correction.z;
    }
  }

  applyGrowthPatchAnchors() {
    if (this.growthLockTicksRemaining <= 0) return;
    const strength = Math.max(0, Math.min(1, this.options.growthPatchAnchorStrength ?? 0));
    if (strength <= 0) return;
    for (const node of this.nodes) {
      if (!node.xpbdAnchor || inverseMass(node, this.options) <= 0) continue;
      node.x += (node.xpbdAnchor.x - node.x) * strength;
      node.y += (node.xpbdAnchor.y - node.y) * strength;
      node.z += (node.xpbdAnchor.z - node.z) * strength;
    }
  }

  applyRootFrameAnchors() {
    const strength = Math.max(0, Math.min(1, this.options.rootFrameAnchorStrength ?? 0));
    if (strength <= 0) return;
    for (const node of this.nodes) {
      if (!node.rootFrameAnchor || inverseMass(node, this.options) <= 0) continue;
      node.x += (node.rootFrameAnchor.x - node.x) * strength;
      node.y += (node.rootFrameAnchor.y - node.y) * strength;
      node.z += (node.rootFrameAnchor.z - node.z) * strength;
    }
  }

  resetLambdas() {
    for (const edge of this.links) edge.lambda = 0;
    for (const tri of this.triangles) tri.lambda = 0;
    for (const hinge of this.hinges) hinge.lambda = 0;
    this.volumeLambda = 0;
  }

  integrate() {
    const dt = this.options.dt;
    const maxVelocity = this.options.maxVelocity;
    for (const node of this.nodes) {
      node.px = node.x;
      node.py = node.y;
      node.pz = node.z;
      if (inverseMass(node, this.options) <= 0) {
        node.x = finiteOr(node.fx, node.x);
        node.y = finiteOr(node.fy, node.y);
        node.z = finiteOr(node.fz, node.z);
        node.vx = 0;
        node.vy = 0;
        node.vz = 0;
        node.ivx = 0;
        node.ivy = 0;
        node.ivz = 0;
        continue;
      }
      const mass = finiteOr(node.mass, 1);
      const gravityScale = Math.max(0, finiteOr(this.options.gravityStrength, 0))
        / Math.max(1e-9, PHYSICS_CONFIG.xpbd.gravityStrength);
      const gravity = (PHYSICS_CONFIG.gravityBase + mass * PHYSICS_CONFIG.gravityMassInfluence) * gravityScale * this.alpha;
      node.ivx = finiteOr(node.ivx, finiteOr(node.vx));
      node.ivy = finiteOr(node.ivy, finiteOr(node.vy));
      node.ivz = finiteOr(node.ivz, finiteOr(node.vz));
      node.ivy += (PHYSICS_CONFIG.gravityY - node.y) * gravity;
      node.y += (PHYSICS_CONFIG.gravityY - node.y) * (this.options.gravityPositionBias || 0) * gravityScale * this.alpha;
      const speed = Math.hypot(node.ivx, node.ivy, node.ivz);
      if (speed > maxVelocity) {
        const scale = maxVelocity / speed;
        node.ivx *= scale;
        node.ivy *= scale;
        node.ivz *= scale;
      }
      node.x += node.ivx * dt * 60;
      node.y += node.ivy * dt * 60;
      node.z += node.ivz * dt * 60;
    }
  }

  updateVelocities() {
    const damping = this.options.velocityDamping;
    const outputScale = this.alpha < 0.05 ? Math.max(0.05, this.alpha / 0.05) : 1;
    const rootFrameVelocityDamping = Math.max(0, Math.min(1, this.options.rootFrameVelocityDamping ?? 0));
    const invDt = 1 / this.options.dt / 60;
    for (const node of this.nodes) {
      if (inverseMass(node, this.options) <= 0) continue;
      node.ivx = (node.x - node.px) * invDt * damping;
      node.ivy = (node.y - node.py) * invDt * damping;
      node.ivz = (node.z - node.pz) * invDt * damping;
      if (node.rootFrame && rootFrameVelocityDamping > 0) {
        node.ivx *= 1 - rootFrameVelocityDamping;
        node.ivy *= 1 - rootFrameVelocityDamping;
        node.ivz *= 1 - rootFrameVelocityDamping;
      }
      node.vx = node.ivx * outputScale;
      node.vy = node.ivy * outputScale;
      node.vz = node.ivz * outputScale;
    }
  }

  dampAngularVelocityAroundRoot() {
    const damping = Math.max(0, Math.min(1, this.options.angularDampingAroundRoot ?? 0));
    if (damping <= 0) return;
    const frameNodes = this.nodes.filter((node) => node.rootFrame);
    const anchorNodes = frameNodes.length >= 3
      ? frameNodes
      : this.nodes.filter((node) => nodeIsFixed(node, this.options));
    if (anchorNodes.length === 0) return;
    const origin = mul(anchorNodes.reduce((acc, node) => add(acc, vec(
      finiteOr(node.x),
      finiteOr(node.y),
      finiteOr(node.z),
    )), vec(0, 0, 0)), 1 / anchorNodes.length);
    const fixedSet = new Set(this.nodes.filter((node) => nodeIsFixed(node, this.options)));
    for (const node of this.nodes) {
      if (fixedSet.has(node) || inverseMass(node, this.options) <= 0) continue;
      const radial = sub(node, origin);
      const radius2 = dot(radial, radial);
      if (radius2 < 1e-9) continue;
      const velocity = vec(
        finiteOr(node.ivx, finiteOr(node.vx)),
        finiteOr(node.ivy, finiteOr(node.vy)),
        finiteOr(node.ivz, finiteOr(node.vz)),
      );
      const radialVelocity = mul(radial, dot(velocity, radial) / radius2);
      const tangentialVelocity = sub(velocity, radialVelocity);
      node.ivx = radialVelocity.x + tangentialVelocity.x * (1 - damping);
      node.ivy = radialVelocity.y + tangentialVelocity.y * (1 - damping);
      node.ivz = radialVelocity.z + tangentialVelocity.z * (1 - damping);
      const outputScale = this.alpha < 0.05 ? Math.max(0.05, this.alpha / 0.05) : 1;
      node.vx = node.ivx * outputScale;
      node.vy = node.ivy * outputScale;
      node.vz = node.ivz * outputScale;
    }
  }

  solveEdges() {
    let adjusted = 0;
    for (const edge of this.links) {
      const a = this.nodes[edge.a];
      const b = this.nodes[edge.b];
      let delta = sub(b, a);
      let len = length(delta);
      if (len < 1e-9) {
        delta = deterministicDirection(edge.a, edge.b);
        len = 1;
      }
      const constraint = len - edge.restLength;
      const result = applyConstraint(
        this.nodes,
        [edge.a, edge.b],
        [mul(delta, -1 / len), mul(delta, 1 / len)],
        constraint,
        this.options.edgeCompliance,
        this.options.dt,
        1,
        edge.lambda || 0,
      );
      edge.lambda = result.lambda;
      adjusted += result.adjusted;
    }
    return adjusted;
  }

  solveAreas() {
    let adjusted = 0;
    for (const tri of this.triangles) {
      const a = this.nodes[tri.a];
      const b = this.nodes[tri.b];
      const c = this.nodes[tri.c];
      const normal = cross(sub(b, a), sub(c, a));
      const area = 0.5 * length(normal);
      if (area < 1e-9) continue;
      const unit = normalize(normal);
      const ga = mul(cross(sub(b, c), unit), 0.5);
      const gb = mul(cross(sub(c, a), unit), 0.5);
      const gc = mul(cross(sub(a, b), unit), 0.5);
      const result = applyConstraint(
        this.nodes,
        [tri.a, tri.b, tri.c],
        [ga, gb, gc],
        area - tri.restArea,
        this.options.areaCompliance,
        this.options.dt,
        this.options.areaStiffness,
        tri.lambda || 0,
      );
      tri.lambda = result.lambda;
      adjusted += result.adjusted;
    }
    return adjusted;
  }

  solveHinges() {
    let adjusted = 0;
    for (const hinge of this.hinges) {
      const a = this.nodes[hinge.a];
      const b = this.nodes[hinge.b];
      const delta = sub(b, a);
      const len = length(delta);
      if (len < 1e-9) continue;
      const result = applyConstraint(
        this.nodes,
        [hinge.a, hinge.b],
        [mul(delta, -1 / len), mul(delta, 1 / len)],
        len - hinge.restLength,
        this.options.bendingCompliance,
        this.options.dt,
        this.options.bendingStiffness,
        hinge.lambda || 0,
      );
      hinge.lambda = result.lambda;
      adjusted += result.adjusted;

      if (Math.abs(hinge.curvature || 0) > 1e-6) {
        const e0 = this.nodes[hinge.e0];
        const e1 = this.nodes[hinge.e1];
        if (e0 && e1) {
          const n0Raw = cross(sub(e1, e0), sub(a, e0));
          const n1Raw = mul(cross(sub(e0, e1), sub(b, e1)), hinge.flipSign ?? 1);
          const nSum = add(
            length(n0Raw) > 1e-9 ? normalize(n0Raw) : vec(0, 0, 0),
            length(n1Raw) > 1e-9 ? normalize(n1Raw) : vec(0, 0, 0),
          );
          if (length(nSum) > 1e-9) {
            const nAvg = normalize(nSum);
            const clampedCurv = Math.max(-1.5, Math.min(1.5, hinge.curvature));
            const boundedStiffness = Math.max(0, Math.min(1, this.options.bendingStiffness ?? 0.75));
            const bias = clampedCurv * PHYSICS_CONFIG.linkDistance * 0.0336 * boundedStiffness;
            const wa = inverseMass(a, this.options);
            const wb = inverseMass(b, this.options);
            const w0 = inverseMass(e0, this.options);
            const w1 = inverseMass(e1, this.options);
            const totalW = wa + wb + w0 + w1;
            if (totalW > 1e-9) {
              const scale = 2 / totalW;
              for (const [node, w, sign] of [[a, wa, 1], [b, wb, 1], [e0, w0, -1], [e1, w1, -1]]) {
                if (w <= 0) continue;
                const shift = bias * w * scale * sign;
                node.x += nAvg.x * shift;
                node.y += nAvg.y * shift;
                node.z += nAvg.z * shift;
                adjusted++;
              }
            }
          }
        }
      }
    }
    return adjusted;
  }

  solveVolume() {
    if (this.triangles.length === 0 || Math.abs(this.restVolume) < 1e-9) return 0;
    const morphogeneticVolumeRelief = Math.max(
      0,
      Math.min(0.80, this.morphogeneticVolumeRelief ?? computeMorphogeneticVolumeRelief(this.nodes)),
    );
    const effectiveVolumeStiffness = this.options.volumeStiffness * Math.max(0.2, 1 - morphogeneticVolumeRelief);
    if (effectiveVolumeStiffness <= 1e-9) return 0;
    const gradients = this.nodes.map(() => vec(0, 0, 0));
    for (const tri of this.triangles) {
      const a = this.nodes[tri.a];
      const b = this.nodes[tri.b];
      const c = this.nodes[tri.c];
      gradients[tri.a] = add(gradients[tri.a], mul(cross(b, c), 1 / 6));
      gradients[tri.b] = add(gradients[tri.b], mul(cross(c, a), 1 / 6));
      gradients[tri.c] = add(gradients[tri.c], mul(cross(a, b), 1 / 6));
    }
    const result = applyConstraint(
      this.nodes,
      this.nodes.map((_, index) => index),
      gradients,
      signedVolume(this.nodes, this.triangles) - this.restVolume,
      this.options.volumeCompliance,
      this.options.dt,
      effectiveVolumeStiffness,
      this.volumeLambda || 0,
    );
    this.volumeLambda = result.lambda;
    return result.adjusted;
  }

  solveCollisions(pass, totalPasses) {
    let adjusted = 0;
    if (pass <= 1) {
      adjusted += this.solveVertexSeparation();
      adjusted += this.solveVertexFaceCollisions();
      adjusted += this.solveEdgeEdgeCollisions();
    }
    if (pass % 4 === 0 || pass >= totalPasses - 1) {
      adjusted += this.solveIntersectionRepairs();
    }
    return adjusted;
  }

  solveVertexSeparation() {
    const stride = this.nodes.length;
    const ignoredPairs = new Set(this.links.map((link) => pairCode(link.a, link.b, stride)));
    return separateVertices(this.nodes, {
      minDistance: this.options.collisionThickness,
      iterations: 1,
      ignoredPairs,
      ignoredPairStride: stride,
    }).adjusted;
  }

  solveVertexFaceCollisions() {
    const maxNodes = this.options.maxCollisionVertices;
    if (this.nodes.length > maxNodes || this.triangles.length === 0) return 0;

    const thickness = this.options.collisionThickness;
    const thickness2 = thickness * thickness;
    const maxTests = this.options.maxVertexFaceTests;
    let tests = 0;
    let adjusted = 0;

    for (let i = 0; i < this.nodes.length; i++) {
      const p = this.nodes[i];
      if (inverseMass(p, this.options) <= 0) continue;
      for (const tri of this.triangles) {
        if (tests++ > maxTests) return adjusted;
        if (i === tri.a || i === tri.b || i === tri.c) continue;
        if (this.isLocalPair(i, tri.a) || this.isLocalPair(i, tri.b) || this.isLocalPair(i, tri.c)) continue;
        const a = this.nodes[tri.a];
        const b = this.nodes[tri.b];
        const c = this.nodes[tri.c];
        const closest = closestPointOnTriangle(p, a, b, c);
        const delta = sub(p, closest);
        const dist2 = dot(delta, delta);
        if (dist2 >= thickness2) continue;

        const normal = dist2 > 1e-12 ? normalize(delta) : normalize(cross(sub(b, a), sub(c, a)));
        const constraint = Math.sqrt(Math.max(dist2, 1e-12)) - thickness;
        const result = applyConstraint(
          this.nodes,
          [i],
          [normal],
          constraint,
          this.options.collisionCompliance,
          this.options.dt,
        );
        adjusted += result.adjusted;
      }
    }
    return adjusted;
  }

  solveEdgeEdgeCollisions() {
    if (this.nodes.length > this.options.maxCollisionVertices || this.links.length < 2) return 0;
    const thickness = this.options.collisionThickness;
    const thickness2 = thickness * thickness;
    const maxTests = this.options.maxEdgeEdgeTests;
    let tests = 0;
    let adjusted = 0;

    for (let i = 0; i < this.links.length; i++) {
      const e1 = this.links[i];
      const a = this.nodes[e1.a];
      const b = this.nodes[e1.b];
      if (!a || !b) continue;

      for (let j = i + 1; j < this.links.length; j++) {
        if (tests++ > maxTests) return adjusted;
        const e2 = this.links[j];
        if (e1.a === e2.a || e1.a === e2.b || e1.b === e2.a || e1.b === e2.b) continue;
        const c = this.nodes[e2.a];
        const d = this.nodes[e2.b];
        if (!c || !d) continue;

        const { s, t } = segmentClosestParameters(a, b, c, d);
        const p = add(a, mul(sub(b, a), s));
        const q = add(c, mul(sub(d, c), t));
        const delta = sub(p, q);
        const dist2 = dot(delta, delta);
        if (dist2 >= thickness2) continue;

        const normal = dist2 > 1e-12 ? normalize(delta) : deterministicDirection(e1.a + e1.b, e2.a + e2.b);
        const constraint = Math.sqrt(Math.max(dist2, 1e-12)) - thickness;
        const result = applyConstraint(
          this.nodes,
          [e1.a, e1.b, e2.a, e2.b],
          [
            mul(normal, 1 - s),
            mul(normal, s),
            mul(normal, -(1 - t)),
            mul(normal, -t),
          ],
          constraint,
          this.options.collisionCompliance,
          this.options.dt,
        );
        adjusted += result.adjusted;
      }
    }
    return adjusted;
  }

  solveIntersectionRepairs() {
    if (this.triangles.length === 0 || this.links.length === 0) return 0;
    const maxTests = this.options.maxIntersectionRepairTests;
    const strength = Math.max(0, Math.min(1, this.options.intersectionRepairStrength ?? 0));
    if (strength <= 0) return 0;

    let tests = 0;
    let adjusted = 0;
    const pushDistance = PHYSICS_CONFIG.linkDistance * 0.15 * strength;

    for (const link of this.links) {
      const p0 = this.nodes[link.a];
      const p1 = this.nodes[link.b];
      if (!p0 || !p1) continue;

      for (const tri of this.triangles) {
        if (tests++ > maxTests) return adjusted;
        if (tri.a === link.a || tri.a === link.b || tri.b === link.a || tri.b === link.b || tri.c === link.a || tri.c === link.b) continue;
        if (this.isLocalEdgeTriangle(link.a, link.b, tri)) continue;
        const a = this.nodes[tri.a];
        const b = this.nodes[tri.b];
        const c = this.nodes[tri.c];
        const hit = segmentTriangleIntersection(p0, p1, a, b, c);
        if (!hit) continue;

        let normal = hit.normal;
        const midpoint = mul(add(p0, p1), 0.5);
        const triCenter = mul(add(add(a, b), c), 1 / 3);
        if (dot(sub(midpoint, triCenter), normal) < 0) normal = mul(normal, -1);

        const edgeGrad = normal;
        const triGrad = mul(normal, -1);
        const result = applyConstraint(
          this.nodes,
          [link.a, link.b, tri.a, tri.b, tri.c],
          [
            mul(edgeGrad, 0.5),
            mul(edgeGrad, 0.5),
            mul(triGrad, 1 / 3),
            mul(triGrad, 1 / 3),
            mul(triGrad, 1 / 3),
          ],
          -pushDistance,
          0,
          this.options.dt,
        );
        adjusted += result.adjusted;
      }
    }
    return adjusted;
  }

  cleanupIntersections(substep = 0) {
    const passes = Math.max(0, Math.round(this.options.finalIntersectionCleanupPasses || 0));
    if (passes <= 0 || this.triangles.length === 0 || this.links.length === 0) return 0;
    const interval = Math.max(1, Math.round(this.options.finalIntersectionCleanupInterval || 1));
    if (substep !== 0 || this.tickCount % interval !== 0) return 0;
    const distance = PHYSICS_CONFIG.linkDistance * Math.max(0, this.options.finalIntersectionCleanupDistance || 0);
    const maxTests = Math.max(0, Math.round(this.options.maxFinalIntersectionCleanupTests ?? this.options.maxIntersectionRepairTests ?? 0));
    let totalRepaired = 0;
    let tests = 0;

    for (let pass = 0; pass < passes; pass++) {
      let repaired = 0;
      const repairedNodes = new Set();
      for (const link of this.links) {
        const p0 = this.nodes[link.a];
        const p1 = this.nodes[link.b];
        if (!p0 || !p1) continue;
        for (const tri of this.triangles) {
          if (maxTests > 0 && tests++ >= maxTests) return totalRepaired;
          if (tri.a === link.a || tri.a === link.b || tri.b === link.a || tri.b === link.b || tri.c === link.a || tri.c === link.b) continue;
          if (this.isLocalEdgeTriangle(link.a, link.b, tri)) continue;
          const a = this.nodes[tri.a];
          const b = this.nodes[tri.b];
          const c = this.nodes[tri.c];
          const hit = segmentTriangleIntersection(p0, p1, a, b, c);
          if (!hit) continue;
          let normal = hit.normal;
          const midpoint = mul(add(p0, p1), 0.5);
          const triCenter = mul(add(add(a, b), c), 1 / 3);
          if (dot(sub(midpoint, triCenter), normal) < 0) normal = mul(normal, -1);

          const edgeMove = mul(normal, distance * 0.5);
          const triMove = mul(normal, -distance / 3);
          for (const node of [p0, p1]) {
            if (inverseMass(node, this.options) <= 0) continue;
            node.x += edgeMove.x;
            node.y += edgeMove.y;
            node.z += edgeMove.z;
            repairedNodes.add(node);
          }
          for (const node of [a, b, c]) {
            if (inverseMass(node, this.options) <= 0) continue;
            node.x += triMove.x;
            node.y += triMove.y;
            node.z += triMove.z;
            repairedNodes.add(node);
          }
          repaired++;
        }
      }
      totalRepaired += repaired;
      if (repaired === 0) return totalRepaired;
      for (const node of repairedNodes) {
        node.px = node.x;
        node.py = node.y;
        node.pz = node.z;
        node.ivx = 0;
        node.ivy = 0;
        node.ivz = 0;
        node.vx = 0;
        node.vy = 0;
        node.vz = 0;
      }
    }
    return totalRepaired;
  }
}
