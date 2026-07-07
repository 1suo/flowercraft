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
    return { x: a.x + ab.x * v, y: a.y + ab.y * v, z: a.z + ab.z * v };
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return { x: a.x + ac.x * w, y: a.y + ac.y * w, z: a.z + ac.z * w };
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) {
    const edge = sub(c, b);
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    return { x: b.x + edge.x * w, y: b.y + edge.y * w, z: b.z + edge.z * w };
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return {
    x: a.x + ab.x * v + ac.x * w,
    y: a.y + ab.y * v + ac.y * w,
    z: a.z + ab.z * v + ac.z * w,
  };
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
    this.nodeCount = 0;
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
        pad0: f32,
        center: vec4f,
      }

      @group(0) @binding(0) var<storage, read_write> positions: array<vec4f>;
      @group(0) @binding(1) var<storage, read_write> nextPositions: array<vec4f>;
      @group(0) @binding(2) var<storage, read_write> velocities: array<vec4f>;
      @group(0) @binding(3) var<storage, read> fixedPositions: array<vec4f>;
      @group(0) @binding(4) var<storage, read> neighborItems: array<u32>;
      @group(0) @binding(5) var<storage, read> topologyMeta: array<vec4u>;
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

      @compute @workgroup_size(64)
      fn integrate(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          positions[i] = vec4f(fixedPositions[i].xyz, 1.0);
          nextPositions[i] = positions[i];
          velocities[i] = vec4f(0.0, 0.0, 0.0, velocities[i].w);
          return;
        }
        let mass = max(1.0, velocities[i].w);
        var velocity = velocities[i].xyz;
        velocity.y -= (params.gravityBase + mass * params.gravityMassInfluence) * params.alpha;
        let radial = safeNormalize(positions[i].xyz - params.center.xyz, f32(i));
        velocity += radial * params.linkDistance * params.gravityPositionBias * params.alpha * 0.08;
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
        let top = topologyMeta[i * 2u];
        let start = top.x;
        let count = top.y;
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let j = neighborItems[start + k];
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
        let top = topologyMeta[i * 2u];
        let start = top.z;
        let count = top.w;
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let tri = triangleItems[start + k];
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
        let top = topologyMeta[i * 2u + 1u];
        let start = top.x;
        let count = top.y;
        var correction = vec3f(0.0);
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let hinge = hingeItems[start + k];
          let a = u32(hinge.x + 0.5);
          let b = u32(hinge.y + 0.5);
          let other = select(a, b, i == a);
          let delta = p - positions[other].xyz;
          let n = safeNormalize(delta, f32(i + other));
          let dist = max(length(delta), 0.0001);
          correction += -n * (dist - hinge.z) * params.hingeStrength / max(1.0, f32(count));
        }
        nextPositions[i] = vec4f(p + correction, 0.0);
      }

      @compute @workgroup_size(64)
      fn solveNearbyTriangles(@builtin(global_invocation_id) id: vec3u) {
        let i = id.x;
        if (i >= params.nodeCount) { return; }
        if (isFixed(i)) {
          nextPositions[i] = positions[i];
          return;
        }
        let top = topologyMeta[i * 2u + 1u];
        let start = top.z;
        let count = top.w;
        var correction = vec3f(0.0);
        var hits = 0u;
        let p = positions[i].xyz;
        for (var k = 0u; k < count; k++) {
          let tri = triangleItems[start + k];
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
            if (dist > 0.0001) {
              normal = delta / dist;
            }
            correction += normal * (params.collisionThickness - dist) * params.collisionStrength;
            hits += 1u;
          }
          let edgeStart = topologyMeta[i * 2u];
          let edgeCount = edgeStart.y;
          for (var edgeK = 0u; edgeK < edgeCount; edgeK++) {
            let j = neighborItems[edgeStart.x + edgeK];
            if (ia == j || ib == j || ic == j) { continue; }
            let other = positions[j].xyz;
            if (segmentTriangleIntersection(p, other, a, b, c)) {
              let triCenter = (a + b + c) / 3.0;
              var sideNormal = safeNormalize(cross(b - a, c - a), f32(ia + ib + ic + i + j));
              if (dot(p - triCenter, sideNormal) < 0.0) {
                sideNormal = -sideNormal;
              }
              correction += sideNormal * params.collisionThickness * params.collisionStrength;
              hits += 1u;
            }
          }
        }
        nextPositions[i] = vec4f(p + correction / max(1.0, f32(hits)), 0.0);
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

    const module = this.device.createShaderModule({ code: shader });
    this.bindGroupLayout = this.device.createBindGroupLayout({
      entries: Array.from({ length: 9 }, (_, binding) => ({
        binding,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: binding === 8 ? 'uniform' : (binding >= 3 ? 'read-only-storage' : 'storage') },
      })),
    });
    const layout = this.device.createPipelineLayout({ bindGroupLayouts: [this.bindGroupLayout] });
    const pipeline = (entryPoint) => this.device.createComputePipeline({ layout, compute: { module, entryPoint } });
    this.integratePipeline = pipeline('integrate');
    this.solveEdgesPipeline = pipeline('solveEdges');
    this.solveAreasPipeline = pipeline('solveAreas');
    this.solveHingesPipeline = pipeline('solveHinges');
    this.solveNearbyTrianglesPipeline = pipeline('solveNearbyTriangles');
    this.commitPipeline = pipeline('commit');
  }

  init(nodes = [], links = [], indices = []) {
    const hadBuffers = Boolean(this.bindGroup);
    const nextNodes = nodes.map((node, index) => ({ ...node, index }));
    const nextNodeCount = nextNodes.length;
    const nextLinks = this.normalizeLinks(links, nextNodeCount);
    const nextTriangles = this.buildTriangles(indices, nextNodeCount);
    const nextSignature = topologySignature(nextNodeCount, nextLinks, nextTriangles);

    this.nodes = nextNodes;
    this.nodeCount = nextNodeCount;
    this.links = nextLinks;
    this.triangles = nextTriangles;
    this.hinges = this.buildHinges();

    if (this.bindGroup && this.topologySignature === nextSignature) {
      this.writeHandoffState();
      if (this.options.gpuNearbyTriangleRepairEnabled === true) {
        this.refreshCollisionTopology();
      }
      return;
    }

    this.destroyBuffers();
    this.topologySignature = nextSignature;

    const { positions, velocities, fixedPositions } = this.buildDynamicArrays();
    const adjacency = this.buildAdjacency(this.links);
    const triangleIncidence = this.buildTriangleIncidence(this.triangles);
    const triangleCollision = this.buildTriangleCollisionCandidates();
    const hingeIncidence = this.buildHingeIncidence(this.hinges);
    const triangleItems = this.concatVec4U(triangleIncidence.items, triangleCollision.items);
    const collisionOffsetBase = triangleIncidence.items.length / 4;
    const topologyMeta = this.buildTopologyMeta(adjacency, triangleIncidence, triangleCollision, collisionOffsetBase, hingeIncidence);

    this.positionBuffer = this.createStorageBuffer(positions, GPUBufferUsage.COPY_SRC);
    this.nextPositionBuffer = this.createStorageBuffer(positions);
    this.velocityBuffer = this.createStorageBuffer(velocities, GPUBufferUsage.COPY_SRC);
    this.fixedPositionBuffer = this.createStorageBuffer(fixedPositions);
    this.neighborItemsBuffer = this.createStorageBuffer(adjacency.items);
    this.topologyMetaBuffer = this.createStorageBuffer(topologyMeta);
    this.triangleItemsBuffer = this.createStorageBuffer(triangleItems);
    this.hingeItemsBuffer = this.createStorageBuffer(hingeIncidence.items);
    this.paramsBuffer = this.device.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.stagingPositionBuffer = this.device.createBuffer({
      size: Math.max(16, this.nodeCount * 16),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    this.stagingVelocityBuffer = this.device.createBuffer({
      size: Math.max(16, this.nodeCount * 16),
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    this.createBindGroup();
    if (!hadBuffers) {
      this.alpha = Math.max(this.alpha || 0, this.options.initialAlpha);
    }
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

  normalizeLinks(links, nodeCount = this.nodeCount) {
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
      result.push({ source, target });
    }
    return result;
  }

  buildTriangles(indices = [], nodeCount = this.nodeCount) {
    const result = [];
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const tri = [indices[i], indices[i + 1], indices[i + 2]];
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
      result.push([opposites[0], opposites[1], rest, 0]);
    }
    return result;
  }

  buildAdjacency(links) {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    for (const link of links) {
      buckets[link.source].push(link.target);
      buckets[link.target].push(link.source);
    }
    return this.flattenU32Buckets(buckets);
  }

  buildTriangleIncidence(triangles) {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    triangles.forEach((tri) => {
      for (const index of tri) buckets[index]?.push(tri);
    });
    const flat = this.flattenVec4UBuckets(buckets);
    if (flat.items.length === 0) flat.items = new Uint32Array(4);
    return flat;
  }

  buildTriangleCollisionCandidates() {
    const buckets = Array.from({ length: this.nodeCount }, () => []);
    if (this.options.gpuNearbyTriangleRepairEnabled !== true) return this.flattenVec4UBuckets(buckets);
    if (!this.nodeCount || !this.triangles.length) return this.flattenVec4UBuckets(buckets);

    const neighborSets = Array.from({ length: this.nodeCount }, () => new Set());
    for (const link of this.links) {
      neighborSets[link.source]?.add(link.target);
      neighborSets[link.target]?.add(link.source);
    }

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
              if (tri.some((index) => neighborSets[i]?.has(index))) continue;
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

  rebuildTopologyArrays() {
    const adjacency = this.buildAdjacency(this.links);
    const triangleIncidence = this.buildTriangleIncidence(this.triangles);
    const triangleCollision = this.buildTriangleCollisionCandidates();
    const hingeIncidence = this.buildHingeIncidence(this.hinges);
    const triangleItems = this.concatVec4U(triangleIncidence.items, triangleCollision.items);
    const collisionOffsetBase = triangleIncidence.items.length / 4;
    const topologyMeta = this.buildTopologyMeta(adjacency, triangleIncidence, triangleCollision, collisionOffsetBase, hingeIncidence);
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
    const flat = this.flattenVec4FBuckets(buckets);
    if (flat.items.length === 0) flat.items = new Float32Array(4);
    return flat;
  }

  buildTopologyMeta(adjacency, triangleIncidence, triangleCollision, collisionOffsetBase, hingeIncidence) {
    const rows = new Uint32Array(Math.max(1, this.nodeCount) * 8);
    for (let i = 0; i < this.nodeCount; i++) {
      rows[i * 8] = adjacency.offsets[i] || 0;
      rows[i * 8 + 1] = adjacency.counts[i] || 0;
      rows[i * 8 + 2] = triangleIncidence.offsets[i] || 0;
      rows[i * 8 + 3] = triangleIncidence.counts[i] || 0;
      rows[i * 8 + 4] = hingeIncidence.offsets[i] || 0;
      rows[i * 8 + 5] = hingeIncidence.counts[i] || 0;
      rows[i * 8 + 6] = collisionOffsetBase + (triangleCollision.offsets[i] || 0);
      rows[i * 8 + 7] = triangleCollision.counts[i] || 0;
    }
    return rows;
  }

  concatVec4U(a, b) {
    const result = new Uint32Array(Math.max(4, a.length + b.length));
    result.set(a, 0);
    result.set(b, a.length);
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
    this.bindGroup = this.device.createBindGroup({
      layout: this.bindGroupLayout,
      entries: [
        this.positionBuffer,
        this.nextPositionBuffer,
        this.velocityBuffer,
        this.fixedPositionBuffer,
        this.neighborItemsBuffer,
        this.topologyMetaBuffer,
        this.triangleItemsBuffer,
        this.hingeItemsBuffer,
        this.paramsBuffer,
      ].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
  }

  setAlpha(alpha, mode = 'raise') {
    const next = Math.max(0, Number(alpha) || 0);
    this.alpha = mode === 'replace' ? next : Math.max(this.alpha, next);
  }

  restart(alpha = this.options.resetAlpha) {
    this.setAlpha(alpha, 'replace');
  }

  writeParams() {
    const buffer = new ArrayBuffer(96);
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
    f32[16] = finite(this.options.gpuGravityPositionBias, this.options.gravityPositionBias);
    f32[17] = Math.max(0, finite(this.options.gpuCollisionThickness, Math.min(2.5, this.options.collisionThickness ?? 2.5)));
    f32[18] = Math.max(0, finite(this.options.gpuCollisionStrength, 0.35));
    const center = this.currentCenter();
    f32[20] = center.x;
    f32[21] = center.y;
    f32[22] = center.z;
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
    const finalEdgeIterations = Math.max(1, Math.round(this.options.finalEdgeIterations || 1));
    const collisionInterval = Math.max(1, Math.round(this.options.gpuCollisionInterval ?? this.options.collisionInterval ?? 6));
    const repairEnabled = this.options.gpuNearbyTriangleRepairEnabled === true;
    for (let step = 0; step < count; step++) {
      this.tickCount++;
      this.alpha *= 1 - Math.max(0, Math.min(1, this.options.alphaDecay));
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
        if (repairEnabled && this.tickCount % collisionInterval === 0 && i === 0) {
          this.dispatchConstraint(pass, this.solveNearbyTrianglesPipeline, workgroups);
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
    const byteLength = Math.max(16, this.nodeCount * 16);
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.positionBuffer, 0, this.stagingPositionBuffer, 0, byteLength);
    encoder.copyBufferToBuffer(this.velocityBuffer, 0, this.stagingVelocityBuffer, 0, byteLength);
    this.device.queue.submit([encoder.finish()]);
    await this.stagingPositionBuffer.mapAsync(GPUMapMode.READ);
    await this.stagingVelocityBuffer.mapAsync(GPUMapMode.READ);
    const pos = new Float32Array(this.stagingPositionBuffer.getMappedRange()).slice(0, this.nodeCount * 4);
    const vel = new Float32Array(this.stagingVelocityBuffer.getMappedRange()).slice(0, this.nodeCount * 4);
    this.stagingPositionBuffer.unmap();
    this.stagingVelocityBuffer.unmap();
    this.lastReadbackRepairDisplacement = 0;
    this.readbackCount = (this.readbackCount || 0) + 1;
    const adjusted = this.shouldRunReadbackRepair()
      ? this.repairReadbackIntersections(pos, vel)
      : 0;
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
    if (adjusted > 0) {
      this.device.queue.writeBuffer(this.positionBuffer, 0, pos);
      this.device.queue.writeBuffer(this.nextPositionBuffer, 0, pos);
      this.device.queue.writeBuffer(this.velocityBuffer, 0, vel);
    }
    if (this.options.gpuNearbyTriangleRepairEnabled === true) {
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
    if (this.options.gpuIntersectionRepairEnabled !== true) return false;
    const vertexEnabled = this.options.gpuReadbackVertexSeparationEnabled === true;
    const vertexMaxNodes = Math.max(0, Math.round(this.options.gpuReadbackVertexSeparationMaxNodes ?? 0));
    const vertexInterval = Math.max(1, Math.round(this.options.gpuReadbackVertexSeparationInterval ?? 1));
    if (vertexEnabled && this.nodeCount <= vertexMaxNodes && (this.readbackCount || 0) % vertexInterval === 0) {
      return true;
    }
    const surfaceEnabled = this.options.gpuReadbackSurfaceSeparationEnabled === true;
    const surfaceMaxNodes = Math.max(0, Math.round(this.options.gpuReadbackSurfaceSeparationMaxNodes ?? 0));
    const surfaceInterval = Math.max(1, Math.round(this.options.gpuReadbackSurfaceSeparationInterval ?? 1));
    if (surfaceEnabled && this.triangles.length && this.nodeCount <= surfaceMaxNodes && (this.readbackCount || 0) % surfaceInterval === 0) {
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
    const surfaceStats = this.repairReadbackSurfaceSeparation(pos, vel);
    totalHits += surfaceStats.hits;
    totalDisplacement += surfaceStats.displacement;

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
      const center = flatCenter(pos, this.nodeCount);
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
          let normal = normalize3(cross(sub(tb, ta), sub(tc, ta)));
          const midpoint = {
            x: (p0.x + p1.x) * 0.5,
            y: (p0.y + p1.y) * 0.5,
            z: (p0.z + p1.z) * 0.5,
          };
          const triCenter = {
            x: (ta.x + tb.x + tc.x) / 3,
            y: (ta.y + tb.y + tc.y) / 3,
            z: (ta.z + tb.z + tc.z) / 3,
          };
          const radial = sub(midpoint, center);
          const orientByRadial = Math.abs(dot(radial, normal)) > 1e-6
            ? radial
            : sub(midpoint, triCenter);
          if (dot(orientByRadial, normal) < 0) {
            normal = { x: -normal.x, y: -normal.y, z: -normal.z };
          }
          const signedA = dot(sub(p0, triCenter), normal);
          const signedB = dot(sub(p1, triCenter), normal);
          const clearance = Math.max(0, thickness - Math.min(signedA, signedB));
          const scale = Math.min(maxStep, Math.max(push, clearance));
          addCorrection(corrections, weights, aIndex, normal, scale * 0.5);
          addCorrection(corrections, weights, bIndex, normal, scale * 0.5);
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
                if (j <= i || linkKeys.has(edgeKey(i, j))) continue;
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
                const correction = Math.min(PHYSICS_CONFIG.linkDistance * 0.12, (minDistance - dist) * 0.3);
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
        }, PHYSICS_CONFIG.linkDistance * 0.12);
        pos[i * 4] += correction.x;
        pos[i * 4 + 1] += correction.y;
        pos[i * 4 + 2] += correction.z;
        vel[i * 4] = 0;
        vel[i * 4 + 1] = 0;
        vel[i * 4 + 2] = 0;
        totalDisplacement += length3(correction);
      }
      totalHits += iterationHits;
    }

    if (totalHits > 0) {
      totalDisplacement += this.projectReadbackEdges(pos, vel);
    }
    return { hits: totalHits, displacement: totalDisplacement };
  }

  repairReadbackSurfaceSeparation(pos, vel) {
    if (this.options.gpuReadbackSurfaceSeparationEnabled !== true) return { hits: 0, displacement: 0 };
    if (!this.triangles.length) return { hits: 0, displacement: 0 };
    const maxNodes = Math.max(0, Math.round(this.options.gpuReadbackSurfaceSeparationMaxNodes ?? 0));
    if (this.nodeCount > maxNodes) return { hits: 0, displacement: 0 };
    const interval = Math.max(1, Math.round(this.options.gpuReadbackSurfaceSeparationInterval ?? 1));
    if ((this.readbackCount || 0) % interval !== 0) return { hits: 0, displacement: 0 };

    const minDistance = Math.max(0, finite(this.options.gpuReadbackSurfaceSeparationDistance, 0));
    if (minDistance <= 0) return { hits: 0, displacement: 0 };
    const maxCandidates = Math.max(1, Math.round(this.options.gpuReadbackSurfaceSeparationCandidatesPerVertex ?? 24));
    const cellSize = Math.max(PHYSICS_CONFIG.linkDistance, minDistance * 2);
    const linkNeighbors = Array.from({ length: this.nodeCount }, () => new Set());
    for (const link of this.links) {
      linkNeighbors[link.source]?.add(link.target);
      linkNeighbors[link.target]?.add(link.source);
    }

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
    const center = flatCenter(pos, this.nodeCount);
    let hits = 0;
    let displacement = 0;

    for (let i = 0; i < this.nodeCount; i++) {
      if (pos[i * 4 + 3] > 0.5) continue;
      const p = pointFromFlat(pos, i);
      const cx = Math.floor(p.x / cellSize);
      const cy = Math.floor(p.y / cellSize);
      const cz = Math.floor(p.z / cellSize);
      const candidates = [];
      const seen = new Set();
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            for (const tri of triangleGrid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
              if (tri.includes(i)) continue;
              if (tri.some((index) => linkNeighbors[i]?.has(index))) continue;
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
        const a = pointFromFlat(pos, tri[0]);
        const b = pointFromFlat(pos, tri[1]);
        const c = pointFromFlat(pos, tri[2]);
        const closest = closestPointOnTriangle(p, a, b, c);
        const delta = sub(p, closest);
        const dist = length3(delta);
        if (dist >= minDistance) continue;
        let normal = dist > 1e-6
          ? { x: delta.x / dist, y: delta.y / dist, z: delta.z / dist }
          : normalize3(sub(p, center), normalize3(cross(sub(b, a), sub(c, a))));
        const triCenter = { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, z: (a.z + b.z + c.z) / 3 };
        if (dot(sub(p, triCenter), normal) < 0) normal = { x: -normal.x, y: -normal.y, z: -normal.z };
        const scale = Math.min(PHYSICS_CONFIG.linkDistance * 0.1, (minDistance - dist) * 0.35);
        corrections[i * 3] += normal.x * scale;
        corrections[i * 3 + 1] += normal.y * scale;
        corrections[i * 3 + 2] += normal.z * scale;
        weights[i] += 1;
        hits++;
      }
    }

    if (hits === 0) return { hits: 0, displacement: 0 };
    for (let i = 0; i < this.nodeCount; i++) {
      if (!weights[i] || pos[i * 4 + 3] > 0.5) continue;
      const correction = clampVec3({
        x: corrections[i * 3] / weights[i],
        y: corrections[i * 3 + 1] / weights[i],
        z: corrections[i * 3 + 2] / weights[i],
      }, PHYSICS_CONFIG.linkDistance * 0.1);
      pos[i * 4] += correction.x;
      pos[i * 4 + 1] += correction.y;
      pos[i * 4 + 2] += correction.z;
      vel[i * 4] = 0;
      vel[i * 4 + 1] = 0;
      vel[i * 4 + 2] = 0;
      displacement += length3(correction);
    }
    displacement += this.projectReadbackEdges(pos, vel);
    return { hits, displacement };
  }

  projectReadbackEdges(pos, vel) {
    const passes = Math.max(0, Math.round(this.options.gpuReadbackRepairEdgePasses ?? 1));
    const target = PHYSICS_CONFIG.linkDistance;
    let totalDisplacement = 0;
    for (let pass = 0; pass < passes; pass++) {
      for (const link of this.links) {
        const a = link.source;
        const b = link.target;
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
