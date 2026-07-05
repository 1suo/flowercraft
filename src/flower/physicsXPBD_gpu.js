import { PHYSICS_CONFIG } from './physicsConfig.js';

function edgeKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function triangleAreaTarget() {
  return (Math.sqrt(3) / 4) * PHYSICS_CONFIG.linkDistance * PHYSICS_CONFIG.linkDistance;
}

function signedVolume(nodes, triangles) {
  let total = 0;
  for (const tri of triangles) {
    const a = nodes[tri[0]];
    const b = nodes[tri[1]];
    const c = nodes[tri[2]];
    if (!a || !b || !c) continue;
    total += (
      a.x * (b.y * c.z - b.z * c.y)
      + a.y * (b.z * c.x - b.x * c.z)
      + a.z * (b.x * c.y - b.y * c.x)
    ) / 6;
  }
  return total;
}

function targetVolumeFromArea(area) {
  if (!Number.isFinite(area) || area <= 0) return 0;
  return Math.pow(area, 1.5) / (6 * Math.sqrt(Math.PI));
}

export class PhysicsXPBDGPU {
  constructor(device, options = {}) {
    this.device = device;
    this.options = { ...PHYSICS_CONFIG.xpbd, ...options };
    this.nodes = [];
    this.links = [];
    this.triangles = [];
    this.hinges = [];
    this.restVolume = 0;
    this.nodeCount = 0;
    this.alpha = this.options.initialAlpha;
    this.tickCount = 0;
    this.setupPipeline();
  }

  dispose() {
    for (const buffer of [
      this.positionBuffer,
      this.nextPositionBuffer,
      this.velocityBuffer,
      this.graphDataBuffer,
      this.paramsBuffer,
      this.stagingPositionBuffer,
      this.stagingVelocityBuffer,
    ]) {
      try { buffer?.destroy?.(); } catch (error) {}
    }
    this.bindGroup = null;
  }

  setupPipeline() {
    const shader = `
      struct Params {
        nodeCount: u32,
        triangleCount: u32,
        edgeCount: u32,
        pad0: u32,
        alpha: f32,
        dtScale: f32,
        linkDistance: f32,
        edgeStrength: f32,
        areaTarget: f32,
        areaStrength: f32,
        hingeStrength: f32,
        collisionThickness: f32,
        gravityY: f32,
        gravityBase: f32,
        gravityMassInfluence: f32,
        velocityDamping: f32,
        maxVelocity: f32,
        vertexSeparationStrength: f32,
        vertexFaceStrength: f32,
        gravityPositionBias: f32,
        restVolume: f32,
        volumeStrength: f32,
        edgeEdgeStrength: f32,
        intersectionStrength: f32,
        neighborMetaOffset: u32,
        neighborItemOffset: u32,
        triangleOffset: u32,
        triangleMetaOffset: u32,
        triangleIncidentOffset: u32,
        hingeOffset: u32,
        hingeMetaOffset: u32,
        hingeIncidentOffset: u32,
        edgeOffset: u32,
        pad1: u32,
      }

      @group(0) @binding(0) var<storage, read_write> positions: array<vec4f>;
      @group(0) @binding(1) var<storage, read_write> nextPositions: array<vec4f>;
      @group(0) @binding(2) var<storage, read_write> velocities: array<vec4f>;
      @group(0) @binding(3) var<storage, read> graphData: array<vec4f>;
      @group(0) @binding(4) var<uniform> params: Params;

      fn isFixed(i: u32) -> bool {
        return positions[i].w > 0.5;
      }

      fn readGraphU(index: u32) -> u32 {
        return u32(graphData[index].x + 0.5);
      }

      fn readGraphVec(index: u32) -> vec4f {
        return graphData[index];
      }

      fn neighborOffset(i: u32) -> u32 {
        return u32(graphData[params.neighborMetaOffset + i].x + 0.5);
      }

      fn neighborCount(i: u32) -> u32 {
        return u32(graphData[params.neighborMetaOffset + i].y + 0.5);
      }

      fn neighborAt(offset: u32) -> u32 {
        return readGraphU(params.neighborItemOffset + offset);
      }

      fn triangleAt(index: u32) -> vec4u {
        let item = readGraphVec(params.triangleOffset + index);
        return vec4u(u32(item.x + 0.5), u32(item.y + 0.5), u32(item.z + 0.5), 0u);
      }

      fn triangleOffsetFor(i: u32) -> u32 {
        return u32(graphData[params.triangleMetaOffset + i].x + 0.5);
      }

      fn triangleCountFor(i: u32) -> u32 {
        return u32(graphData[params.triangleMetaOffset + i].y + 0.5);
      }

      fn triangleIncidentAt(offset: u32) -> u32 {
        return readGraphU(params.triangleIncidentOffset + offset);
      }

      fn hingeAt(index: u32) -> vec4f {
        return readGraphVec(params.hingeOffset + index);
      }

      fn hingeOffsetFor(i: u32) -> u32 {
        return u32(graphData[params.hingeMetaOffset + i].x + 0.5);
      }

      fn hingeCountFor(i: u32) -> u32 {
        return u32(graphData[params.hingeMetaOffset + i].y + 0.5);
      }

      fn hingeIncidentAt(offset: u32) -> u32 {
        return readGraphU(params.hingeIncidentOffset + offset);
      }

      fn edgeAt(index: u32) -> vec4u {
        let item = readGraphVec(params.edgeOffset + index);
        return vec4u(u32(item.x + 0.5), u32(item.y + 0.5), 0u, 0u);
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

      fn isNeighbor(a: u32, b: u32) -> bool {
        let start = neighborOffset(a);
        let count = neighborCount(a);
        for (var k = 0u; k < count; k++) {
          if (neighborAt(start + k) == b) { return true; }
        }
        return false;
      }

      fn isLocalPair2(a: u32, b: u32) -> bool {
        if (a == b) { return true; }
        if (isNeighbor(a, b)) { return true; }
        let start = neighborOffset(a);
        let count = neighborCount(a);
        for (var k = 0u; k < count; k++) {
          if (isNeighbor(neighborAt(start + k), b)) { return true; }
        }
        return false;
      }

      fn isLocalVertexTriangle(i: u32, tri: vec4u) -> bool {
        return isLocalPair2(i, tri.x) || isLocalPair2(i, tri.y) || isLocalPair2(i, tri.z);
      }

      fn isLocalEdgeTriangle(a: u32, b: u32, tri: vec4u) -> bool {
        return isLocalPair2(a, tri.x) || isLocalPair2(a, tri.y) || isLocalPair2(a, tri.z)
          || isLocalPair2(b, tri.x) || isLocalPair2(b, tri.y) || isLocalPair2(b, tri.z);
      }

      fn signedTetraVolume(a: vec3f, b: vec3f, c: vec3f) -> f32 {
        return dot(a, cross(b, c)) / 6.0;
      }

      fn currentSignedVolume() -> f32 {
        var total = 0.0;
        for (var t = 0u; t < params.triangleCount; t++) {
          let tri = triangleAt(t);
          total += signedTetraVolume(positions[tri.x].xyz, positions[tri.y].xyz, positions[tri.z].xyz);
        }
        return total;
      }

      fn segmentClosestParameters(p1: vec3f, q1: vec3f, p2: vec3f, q2: vec3f) -> vec2f {
        let d1 = q1 - p1;
        let d2 = q2 - p2;
        let r = p1 - p2;
        let a = dot(d1, d1);
        let e = dot(d2, d2);
        let f = dot(d2, r);
        var s = 0.0;
        var t = 0.0;
        if (a <= 0.000000000001 && e <= 0.000000000001) { return vec2f(0.0, 0.0); }
        if (a <= 0.000000000001) {
          t = clamp(f / e, 0.0, 1.0);
          return vec2f(0.0, t);
        }
        let c = dot(d1, r);
        if (e <= 0.000000000001) {
          s = clamp(-c / a, 0.0, 1.0);
          return vec2f(s, 0.0);
        }
        let b = dot(d1, d2);
        let denom = a * e - b * b;
        if (abs(denom) > 0.000000000001) {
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
        return vec2f(s, t);
      }

      fn segmentTriangleIntersection(p0: vec3f, p1: vec3f, a: vec3f, b: vec3f, c: vec3f) -> vec4f {
        let epsilon = 0.0000001;
        let direction = p1 - p0;
        let edge1 = b - a;
        let edge2 = c - a;
        let h = cross(direction, edge2);
        let det = dot(edge1, h);
        if (abs(det) < epsilon) { return vec4f(0.0); }
        let invDet = 1.0 / det;
        let s = p0 - a;
        let u = invDet * dot(s, h);
        if (u <= epsilon || u >= 1.0 - epsilon) { return vec4f(0.0); }
        let q = cross(s, edge1);
        let v = invDet * dot(direction, q);
        if (v <= epsilon || u + v >= 1.0 - epsilon) { return vec4f(0.0); }
        let t = invDet * dot(edge2, q);
        if (t <= epsilon || t >= 1.0 - epsilon) { return vec4f(0.0); }
        return vec4f(1.0, t, u, v);
      }

      @compute @workgroup_size(64)
      fn integrate(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          positions[i] = vec4f(positions[i].xyz, 1.0);
          nextPositions[i] = positions[i];
          velocities[i] = vec4f(0.0, 0.0, 0.0, velocities[i].w);
          return;
        }
        let mass = max(1.0, velocities[i].w);
        var velocity = velocities[i].xyz;
        velocity.y += (params.gravityY - positions[i].y) * (params.gravityBase + mass * params.gravityMassInfluence) * params.alpha;
        positions[i].y += (params.gravityY - positions[i].y) * params.gravityPositionBias * params.alpha;
        let speed = length(velocity);
        if (speed > params.maxVelocity) {
          velocity *= params.maxVelocity / speed;
        }
        let next = positions[i].xyz + velocity * params.dtScale;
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
        let start = neighborOffset(i);
        let count = neighborCount(i);
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let j = neighborAt(start + k);
          let delta = p - positions[j].xyz;
          let n = safeNormalize(delta, f32(i + j));
          let dist = max(length(delta), 0.0001);
          correction += -n * (dist - params.linkDistance) * params.edgeStrength / max(1.0, f32(count));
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
        let start = triangleOffsetFor(i);
        let count = triangleCountFor(i);
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let tri = triangleAt(triangleIncidentAt(start + k));
          let ia = tri.x;
          let ib = tri.y;
          let ic = tri.z;
          let a = positions[ia].xyz;
          let b = positions[ib].xyz;
          let c = positions[ic].xyz;
          let normalRaw = cross(b - a, c - a);
          let area = 0.5 * length(normalRaw);
          let unit = safeNormalize(normalRaw, f32(ia + ib + ic));
          var grad = vec3f(0.0);
          if (i == ia) {
            grad = cross(b - c, unit) * 0.5;
          } else if (i == ib) {
            grad = cross(c - a, unit) * 0.5;
          } else {
            grad = cross(a - b, unit) * 0.5;
          }
          let denom = max(dot(grad, grad), 0.0001);
          correction += -grad * ((area - params.areaTarget) / denom) * params.areaStrength / max(1.0, f32(count));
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
        let start = hingeOffsetFor(i);
        let count = hingeCountFor(i);
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let hinge = hingeAt(hingeIncidentAt(start + k));
          let a = u32(hinge.x);
          let b = u32(hinge.y);
          let other = select(a, b, i == a);
          let delta = p - positions[other].xyz;
          let n = safeNormalize(delta, f32(i + other));
          let dist = max(length(delta), 0.0001);
          correction += -n * (dist - hinge.z) * params.hingeStrength / max(1.0, f32(count));
        }
        nextPositions[i] = vec4f(p + correction, 0.0);
      }

      @compute @workgroup_size(64)
      fn solveVolume(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i) || abs(params.restVolume) < 0.0001) {
          nextPositions[i] = positions[i];
          return;
        }
        let currentVolume = currentSignedVolume();
        var gradient = vec3f(0.0);
        let start = triangleOffsetFor(i);
        let count = triangleCountFor(i);
        for (var k = 0u; k < count; k++) {
          let tri = triangleAt(triangleIncidentAt(start + k));
          let a = positions[tri.x].xyz;
          let b = positions[tri.y].xyz;
          let c = positions[tri.z].xyz;
          if (i == tri.x) {
            gradient += cross(b, c) / 6.0;
          } else if (i == tri.y) {
            gradient += cross(c, a) / 6.0;
          } else {
            gradient += cross(a, b) / 6.0;
          }
        }
        let denom = max(dot(gradient, gradient) * max(1.0, f32(params.nodeCount)), 0.0001);
        let correction = -gradient * ((currentVolume - params.restVolume) / denom) * params.volumeStrength;
        nextPositions[i] = vec4f(positions[i].xyz + correction, 0.0);
      }

      @compute @workgroup_size(64)
      fn solveVertexSeparation(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        let p = positions[i].xyz;
        var correction = vec3f(0.0);
        var hits = 0u;
        for (var j = 0u; j < params.nodeCount; j++) {
          if (i == j) { continue; }
          if (isLocalPair2(i, j)) { continue; }
          let delta = p - positions[j].xyz;
          let dist = length(delta);
          if (dist > 0.0001 && dist < params.collisionThickness) {
            correction += normalize(delta) * (params.collisionThickness - dist) * params.vertexSeparationStrength;
            hits += 1u;
          }
        }
        nextPositions[i] = vec4f(p + correction / max(1.0, f32(hits)), 0.0);
      }

      @compute @workgroup_size(64)
      fn solveVertexFace(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        let p = positions[i].xyz;
        var correction = vec3f(0.0);
        var hits = 0u;
        for (var t = 0u; t < params.triangleCount; t++) {
          let tri = triangleAt(t);
          if (tri.x == i || tri.y == i || tri.z == i) { continue; }
          if (isLocalVertexTriangle(i, tri)) { continue; }
          let a = positions[tri.x].xyz;
          let b = positions[tri.y].xyz;
          let c = positions[tri.z].xyz;
          let closest = closestPointOnTriangle(p, a, b, c);
          let delta = p - closest;
          let dist = length(delta);
          if (dist > 0.0001 && dist < params.collisionThickness) {
            correction += normalize(delta) * (params.collisionThickness - dist) * params.vertexFaceStrength;
            hits += 1u;
          }
        }
        nextPositions[i] = vec4f(p + correction / max(1.0, f32(hits)), 0.0);
      }

      @compute @workgroup_size(64)
      fn solveEdgeEdge(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        var correction = vec3f(0.0);
        var hits = 0u;
        for (var e1i = 0u; e1i < params.edgeCount; e1i++) {
          let e1 = edgeAt(e1i);
          if (e1.x != i && e1.y != i) { continue; }
          let a = e1.x;
          let b = e1.y;
          let pa = positions[a].xyz;
          let pb = positions[b].xyz;
          for (var e2i = 0u; e2i < params.edgeCount; e2i++) {
            if (e1i == e2i) { continue; }
            let e2 = edgeAt(e2i);
            let c = e2.x;
            let d = e2.y;
            if (a == c || a == d || b == c || b == d) { continue; }
            if (isLocalPair2(a, c) || isLocalPair2(a, d) || isLocalPair2(b, c) || isLocalPair2(b, d)) { continue; }
            let pc = positions[c].xyz;
            let pd = positions[d].xyz;
            let st = segmentClosestParameters(pa, pb, pc, pd);
            let p = pa + (pb - pa) * st.x;
            let q = pc + (pd - pc) * st.y;
            let delta = p - q;
            let dist = length(delta);
            if (dist > 0.0001 && dist < params.collisionThickness) {
              let endpointWeight = select(1.0 - st.x, st.x, i == b);
              correction += normalize(delta) * (params.collisionThickness - dist) * endpointWeight * params.edgeEdgeStrength;
              hits += 1u;
            }
          }
        }
        nextPositions[i] = vec4f(positions[i].xyz + correction / max(1.0, f32(hits)), 0.0);
      }

      @compute @workgroup_size(64)
      fn solveIntersectionRepair(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        var correction = vec3f(0.0);
        var hits = 0u;
        for (var e = 0u; e < params.edgeCount; e++) {
          let edge = edgeAt(e);
          let edgeA = edge.x;
          let edgeB = edge.y;
          let isEdgeEndpoint = i == edgeA || i == edgeB;
          let p0 = positions[edgeA].xyz;
          let p1 = positions[edgeB].xyz;
          for (var t = 0u; t < params.triangleCount; t++) {
            let tri = triangleAt(t);
            if (tri.x == edgeA || tri.x == edgeB || tri.y == edgeA || tri.y == edgeB || tri.z == edgeA || tri.z == edgeB) { continue; }
            let isTriVertex = i == tri.x || i == tri.y || i == tri.z;
            if (!isEdgeEndpoint && !isTriVertex) { continue; }
            if (isLocalEdgeTriangle(edgeA, edgeB, tri)) { continue; }
            let a = positions[tri.x].xyz;
            let b = positions[tri.y].xyz;
            let c = positions[tri.z].xyz;
            let hit = segmentTriangleIntersection(p0, p1, a, b, c);
            if (hit.x < 0.5) { continue; }
            var normal = safeNormalize(cross(b - a, c - a), f32(edgeA + edgeB + tri.x + tri.y + tri.z));
            let midpoint = (p0 + p1) * 0.5;
            let triCenter = (a + b + c) / 3.0;
            if (dot(midpoint - triCenter, normal) < 0.0) { normal = -normal; }
            let push = params.linkDistance * 0.15 * params.intersectionStrength;
            if (isEdgeEndpoint) {
              correction += normal * push * 0.5;
              hits += 1u;
            } else if (isTriVertex) {
              correction += -normal * push / 3.0;
              hits += 1u;
            }
          }
        }
        nextPositions[i] = vec4f(positions[i].xyz + correction / max(1.0, f32(hits)), 0.0);
      }

      @compute @workgroup_size(64)
      fn commit(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          positions[i] = vec4f(positions[i].xyz, 1.0);
          velocities[i] = vec4f(0.0, 0.0, 0.0, velocities[i].w);
          return;
        }
        let previous = positions[i].xyz;
        let next = nextPositions[i].xyz;
        positions[i] = vec4f(next, 0.0);
        velocities[i] = vec4f((next - previous) * params.velocityDamping, velocities[i].w);
      }
    `;

    const module = this.device.createShaderModule({ code: shader });
    this.bindGroupLayout = this.device.createBindGroupLayout({
      entries: Array.from({ length: 5 }, (_, binding) => ({
        binding,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: binding === 4 ? 'uniform' : (binding === 3 ? 'read-only-storage' : 'storage') },
      })),
    });
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [this.bindGroupLayout] });
    const pipeline = (entryPoint) => this.device.createComputePipeline({ layout, compute: { module, entryPoint } });
    this.integratePipeline = pipeline('integrate');
    this.solveEdgesPipeline = pipeline('solveEdges');
    this.solveAreasPipeline = pipeline('solveAreas');
    this.solveHingesPipeline = pipeline('solveHinges');
    this.solveVolumePipeline = pipeline('solveVolume');
    this.solveVertexSeparationPipeline = pipeline('solveVertexSeparation');
    this.solveVertexFacePipeline = pipeline('solveVertexFace');
    this.solveEdgeEdgePipeline = pipeline('solveEdgeEdge');
    this.solveIntersectionRepairPipeline = pipeline('solveIntersectionRepair');
    this.commitPipeline = pipeline('commit');
  }

  init(nodes = [], links = [], indices = []) {
    this.dispose();
    this.nodes = nodes.map((node, index) => ({ ...node, index }));
    this.nodeCount = this.nodes.length;
    this.links = this.normalizeLinks(links);
    this.triangles = this.buildTriangles(indices);
    this.hinges = this.buildHinges();
    this.restVolume = this.computeRestVolume();

    const positions = new Float32Array(Math.max(1, this.nodeCount) * 4);
    const velocities = new Float32Array(Math.max(1, this.nodeCount) * 4);
    for (let i = 0; i < this.nodeCount; i++) {
      const node = this.nodes[i];
      const isFixed = node.fx !== undefined || node.fy !== undefined || node.fz !== undefined;
      positions[i * 4] = finite(node.x);
      positions[i * 4 + 1] = finite(node.y);
      positions[i * 4 + 2] = finite(node.z);
      positions[i * 4 + 3] = isFixed ? 1 : 0;
      velocities[i * 4] = finite(node.vx);
      velocities[i * 4 + 1] = finite(node.vy);
      velocities[i * 4 + 2] = finite(node.vz);
      velocities[i * 4 + 3] = Math.max(1, finite(node.mass, 1));
    }

    const adjacency = this.buildAdjacency(this.links);
    const triangleIncidence = this.buildIncidence(this.triangles, 3);
    const hingeIncidence = this.buildIncidence(this.hinges, 2);
    this.graphOffsets = {};
    const graphRows = [];
    const pushRow = (x = 0, y = 0, z = 0, w = 0) => {
      graphRows.push(x, y, z, w);
      return graphRows.length / 4 - 1;
    };
    this.graphOffsets.neighborMeta = graphRows.length / 4;
    for (let i = 0; i < Math.max(1, this.nodeCount); i++) pushRow(adjacency.offsets[i] || 0, adjacency.counts[i] || 0);
    this.graphOffsets.neighborItems = graphRows.length / 4;
    for (const item of adjacency.items) pushRow(item);
    this.graphOffsets.triangles = graphRows.length / 4;
    for (const tri of this.triangles) pushRow(tri[0], tri[1], tri[2]);
    if (this.triangles.length === 0) pushRow();
    this.graphOffsets.triangleMeta = graphRows.length / 4;
    for (let i = 0; i < Math.max(1, this.nodeCount); i++) pushRow(triangleIncidence.offsets[i] || 0, triangleIncidence.counts[i] || 0);
    this.graphOffsets.triangleIncidents = graphRows.length / 4;
    for (const item of triangleIncidence.items) pushRow(item);
    this.graphOffsets.hinges = graphRows.length / 4;
    for (const hinge of this.hinges) pushRow(hinge[0], hinge[1], hinge[2]);
    if (this.hinges.length === 0) pushRow();
    this.graphOffsets.hingeMeta = graphRows.length / 4;
    for (let i = 0; i < Math.max(1, this.nodeCount); i++) pushRow(hingeIncidence.offsets[i] || 0, hingeIncidence.counts[i] || 0);
    this.graphOffsets.hingeIncidents = graphRows.length / 4;
    for (const item of hingeIncidence.items) pushRow(item);
    this.graphOffsets.edges = graphRows.length / 4;
    for (const link of this.links) pushRow(link.source, link.target);
    if (this.links.length === 0) pushRow();
    const graphData = Float32Array.from(graphRows.length > 0 ? graphRows : [0, 0, 0, 0]);

    this.positionBuffer = this.createStorageBuffer(positions, GPUBufferUsage.COPY_SRC);
    this.nextPositionBuffer = this.createStorageBuffer(positions);
    this.velocityBuffer = this.createStorageBuffer(velocities, GPUBufferUsage.COPY_SRC);
    this.graphDataBuffer = this.createStorageBuffer(graphData);
    this.paramsBuffer = this.device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.stagingPositionBuffer = this.device.createBuffer({
      size: Math.max(16, this.nodeCount * 16),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    this.stagingVelocityBuffer = this.device.createBuffer({
      size: Math.max(16, this.nodeCount * 16),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    this.createBindGroup();
    this.alpha = Math.max(this.alpha || 0, this.options.initialAlpha);
    this.tickCount = 0;
  }

  normalizeLinks(links) {
    const seen = new Set();
    const result = [];
    for (const link of links || []) {
      const source = link.source;
      const target = link.target;
      if (!Number.isInteger(source) || !Number.isInteger(target)) continue;
      if (source < 0 || target < 0 || source >= this.nodeCount || target >= this.nodeCount || source === target) continue;
      const key = edgeKey(source, target);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ source, target });
    }
    return result;
  }

  buildTriangles(indices = []) {
    const result = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const tri = [indices[i], indices[i + 1], indices[i + 2]];
      if (tri.every((index) => Number.isInteger(index) && index >= 0 && index < this.nodeCount)) result.push(tri);
    }
    return result;
  }

  buildHinges() {
    const facesByEdge = new Map();
    this.triangles.forEach((tri) => {
      for (const [a, b, opposite] of [[tri[0], tri[1], tri[2]], [tri[1], tri[2], tri[0]], [tri[2], tri[0], tri[1]]]) {
        const key = edgeKey(a, b);
        const bucket = facesByEdge.get(key) || [];
        bucket.push(opposite);
        facesByEdge.set(key, bucket);
      }
    });
    const linkKeys = new Set(this.links.map((link) => edgeKey(link.source, link.target)));
    const result = [];
    for (const opposites of facesByEdge.values()) {
      if (opposites.length !== 2 || opposites[0] === opposites[1]) continue;
      const rest = linkKeys.has(edgeKey(opposites[0], opposites[1]))
        ? PHYSICS_CONFIG.linkDistance
        : Math.sqrt(3) * PHYSICS_CONFIG.linkDistance;
      result.push([opposites[0], opposites[1], rest]);
    }
    return result;
  }

  computeRestVolume() {
    const volume = signedVolume(this.nodes, this.triangles);
    const targetArea = this.triangles.length * triangleAreaTarget();
    const minimumVolume = targetVolumeFromArea(targetArea);
    const sign = volume < 0 ? -1 : 1;
    return sign * Math.max(Math.abs(volume), minimumVolume);
  }

  buildAdjacency(links) {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    for (const link of links) {
      buckets[link.source].push(link.target);
      buckets[link.target].push(link.source);
    }
    return this.flattenBuckets(buckets);
  }

  buildIncidence(items, arity) {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    items.forEach((item, index) => {
      for (let i = 0; i < arity; i++) buckets[item[i]]?.push(index);
    });
    return this.flattenBuckets(buckets);
  }

  flattenBuckets(buckets) {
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
    this.bindGroup = this.device.createBindGroup({
      layout: this.bindGroupLayout,
      entries: [
        this.positionBuffer,
        this.nextPositionBuffer,
        this.velocityBuffer,
        this.graphDataBuffer,
        this.paramsBuffer,
      ].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
  }

  setAlpha(alpha) {
    this.alpha = Math.max(this.alpha, Number(alpha) || 0);
  }

  restart(alpha = this.options.resetAlpha) {
    this.setAlpha(alpha);
  }

  writeParams() {
    const buffer = new ArrayBuffer(160);
    const u32 = new Uint32Array(buffer);
    const f32 = new Float32Array(buffer);
    u32[0] = this.nodeCount;
    u32[1] = this.triangles.length;
    u32[2] = this.links.length;
    u32[3] = 0;
    f32[4] = this.alpha;
    f32[5] = this.options.dt * 60;
    f32[6] = PHYSICS_CONFIG.linkDistance;
    f32[7] = 0.8;
    f32[8] = triangleAreaTarget();
    f32[9] = this.options.areaStiffness;
    f32[10] = this.options.bendingStiffness;
    f32[11] = this.options.collisionThickness;
    f32[12] = PHYSICS_CONFIG.gravityY;
    const gravityScale = Math.max(0, finite(this.options.gravityStrength, 0))
      / Math.max(1e-9, PHYSICS_CONFIG.xpbd.gravityStrength);
    f32[13] = PHYSICS_CONFIG.gravityBase * gravityScale;
    f32[14] = PHYSICS_CONFIG.gravityMassInfluence * gravityScale;
    f32[15] = this.options.velocityDamping;
    f32[16] = this.options.maxVelocity;
    f32[17] = 0.35;
    f32[18] = 0.35;
    f32[19] = this.options.gravityPositionBias * gravityScale;
    f32[20] = this.restVolume;
    f32[21] = this.options.volumeStiffness;
    f32[22] = 0.25;
    f32[23] = this.options.intersectionRepairStrength;
    u32[24] = this.graphOffsets?.neighborMeta || 0;
    u32[25] = this.graphOffsets?.neighborItems || 0;
    u32[26] = this.graphOffsets?.triangles || 0;
    u32[27] = this.graphOffsets?.triangleMeta || 0;
    u32[28] = this.graphOffsets?.triangleIncidents || 0;
    u32[29] = this.graphOffsets?.hinges || 0;
    u32[30] = this.graphOffsets?.hingeMeta || 0;
    u32[31] = this.graphOffsets?.hingeIncidents || 0;
    u32[32] = this.graphOffsets?.edges || 0;
    this.device.queue.writeBuffer(this.paramsBuffer, 0, buffer);
  }

  async tick(steps = 1) {
    if (!this.bindGroup || this.nodeCount === 0) return { positions: [], velocities: [], adjusted: 0 };
    const count = Math.max(1, Math.round(steps || 1));
    const workgroups = Math.ceil(this.nodeCount / 64);
    const volumeInterval = Math.max(1, Math.round(this.options.volumeInterval || 1));
    const collisionInterval = Math.max(1, Math.round(this.options.collisionInterval || 1));
    const maxGlobalConstraintNodes = Math.max(0, Math.round(this.options.maxGlobalConstraintNodes ?? this.options.maxCollisionVertices ?? Infinity));
    const finalEdgeIterations = Math.max(1, Math.round(this.options.finalEdgeIterations || 1));
    for (let step = 0; step < count; step++) {
      this.tickCount++;
      this.alpha *= 1 - Math.max(0, Math.min(1, this.options.alphaDecay));
      const allowGlobalConstraints = this.options.enableGlobalConstraints !== false && this.nodeCount <= maxGlobalConstraintNodes;
      const runVolume = allowGlobalConstraints && this.tickCount % volumeInterval === 0;
      const runCollisions = allowGlobalConstraints && this.tickCount % collisionInterval === 0;
      this.writeParams();
      const encoder = this.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setBindGroup(0, this.bindGroup);
      pass.setPipeline(this.integratePipeline);
      pass.dispatchWorkgroups(workgroups);
      for (let i = 0; i < Math.max(1, this.options.iterations); i++) {
        this.dispatchConstraint(pass, this.solveEdgesPipeline, workgroups);
        this.dispatchConstraint(pass, this.solveAreasPipeline, workgroups);
        this.dispatchConstraint(pass, this.solveHingesPipeline, workgroups);
        if (runVolume) {
          this.dispatchConstraint(pass, this.solveVolumePipeline, workgroups);
        }
        if (runCollisions && i < 1) {
          this.dispatchConstraint(pass, this.solveVertexSeparationPipeline, workgroups);
          this.dispatchConstraint(pass, this.solveVertexFacePipeline, workgroups);
          this.dispatchConstraint(pass, this.solveEdgeEdgePipeline, workgroups);
        }
        if (runCollisions && (i % 4 === 0 || i >= Math.max(1, this.options.iterations) - 1)) {
          this.dispatchConstraint(pass, this.solveIntersectionRepairPipeline, workgroups);
        }
        for (let edgePass = 0; edgePass < finalEdgeIterations; edgePass++) {
          this.dispatchConstraint(pass, this.solveEdgesPipeline, workgroups);
        }
      }
      pass.end();
      this.device.queue.submit([encoder.finish()]);
    }
    await this.device.queue.onSubmittedWorkDone();
    return this.readState();
  }

  dispatchConstraint(pass, pipeline, workgroups) {
    pass.setPipeline(pipeline);
    pass.dispatchWorkgroups(workgroups);
    pass.setPipeline(this.commitPipeline);
    pass.dispatchWorkgroups(workgroups);
  }

  async readState() {
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.positionBuffer, 0, this.stagingPositionBuffer, 0, Math.max(16, this.nodeCount * 16));
    encoder.copyBufferToBuffer(this.velocityBuffer, 0, this.stagingVelocityBuffer, 0, Math.max(16, this.nodeCount * 16));
    this.device.queue.submit([encoder.finish()]);
    await this.stagingPositionBuffer.mapAsync(GPUMapMode.READ);
    await this.stagingVelocityBuffer.mapAsync(GPUMapMode.READ);
    const pos = new Float32Array(this.stagingPositionBuffer.getMappedRange()).slice(0, this.nodeCount * 4);
    const vel = new Float32Array(this.stagingVelocityBuffer.getMappedRange()).slice(0, this.nodeCount * 4);
    this.stagingPositionBuffer.unmap();
    this.stagingVelocityBuffer.unmap();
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
      adjusted: 0,
    };
  }
}
