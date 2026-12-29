import { clamp, clamp01 } from './determinism.js';
import { Flower } from './flower.js';
import { PhysicsXPBD } from './physicsXPBD.js';

function rgbToOklab(rRaw, gRaw, bRaw) {
  const r = clamp(rRaw, 0, 1.5);
  const g = clamp(gRaw, 0, 1.5);
  const b = clamp(bRaw, 0, 1.5);

  const l = Math.cbrt(Math.max(0, 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b));
  const m = Math.cbrt(Math.max(0, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b));
  const s = Math.cbrt(Math.max(0, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b));

  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const okb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return [L, a, okb, Math.hypot(a, okb)];
}

/**
 * Layer A Catalog of 31 per-vertex observable fields across 8 families.
 * `extrinsic: true` triggers a short deterministic 3D XPBD geometric settle
 * only when referenced by a selection expression.
 */
export const OBSERVABLE_FIELD_SPECS = Object.freeze({
  // 1. Intrinsic geometry
  valenceDefect: { family: 'intrinsic', extrinsic: false, label: '6 − deg(v)' },
  absValenceDefect: { family: 'intrinsic', extrinsic: false, label: '|6 − deg(v)|' },
  geodesicHeight: { family: 'intrinsic', extrinsic: false, label: 'Geodesic Height h/H' },
  shellExpansion: { family: 'intrinsic', extrinsic: false, label: 'Local Shell Flare' },
  ringCrowding: { family: 'intrinsic', extrinsic: false, label: 'Geodesic Shell Crowding κ_h' },

  // 2. Extrinsic 3D geometry
  angleDefect: { family: 'extrinsic', extrinsic: true, label: '3D Gaussian Angle Defect K(v)' },
  meanCurvature: { family: 'extrinsic', extrinsic: true, label: 'Signed Dihedral Mean Curvature H(v)' },
  absDihedralFold: { family: 'extrinsic', extrinsic: true, label: 'Unsigned Dihedral Crease' },
  normalUp: { family: 'extrinsic', extrinsic: true, label: 'Surface Normal Verticality n_y' },

  // 3. Topology & Reeb skeleton
  branchOrder: { family: 'topology', extrinsic: false, label: 'Reeb Branch Bifurcation Depth' },
  branchPersistence: { family: 'topology', extrinsic: false, label: 'Reeb Subtree Persistence' },
  distToTip: { family: 'topology', extrinsic: false, label: 'Normalized Distance to Branch Tip' },
  neckPinch: { family: 'topology', extrinsic: false, label: 'Contour Constriction Ratio' },

  // 4. Material
  structuralMass: { family: 'material', extrinsic: false, label: 'Cell Wall Mass' },
  lignification: { family: 'material', extrinsic: false, label: 'Secondary Lignification' },
  turgor: { family: 'material', extrinsic: false, label: 'Hydrostatic Turgor' },
  anisotropy: { family: 'material', extrinsic: false, label: 'Morphogenetic Anisotropy' },

  // 5. Optical
  oklabL: { family: 'optical', extrinsic: false, label: 'OKLab Lightness L' },
  oklabChroma: { family: 'optical', extrinsic: false, label: 'OKLab Chroma C' },
  oklabA: { family: 'optical', extrinsic: false, label: 'OKLab Green–Red a' },
  oklabB: { family: 'optical', extrinsic: false, label: 'OKLab Blue–Yellow b' },
  luminescence: { family: 'optical', extrinsic: false, label: 'Bioluminescence' },

  // 6. Regulatory
  epigenetic0: { family: 'regulatory', extrinsic: false, label: 'Epigenetic Channel 0' },
  epigenetic1: { family: 'regulatory', extrinsic: false, label: 'Epigenetic Channel 1' },
  epigenetic2: { family: 'regulatory', extrinsic: false, label: 'Epigenetic Channel 2' },
  polarPump: { family: 'regulatory', extrinsic: false, label: 'Polar Auxin/Solute Pump' },

  // 7. Metabolic
  energy: { family: 'metabolic', extrinsic: false, label: 'Cellular Energy' },
  novelChemLoad: { family: 'metabolic', extrinsic: false, label: 'De Novo Molecule Concentration' },
  surfaceExport: { family: 'metabolic', extrinsic: false, label: 'Surface Exudate Load' },

  // 8. Developmental
  cellAgeNorm: { family: 'developmental', extrinsic: false, label: 'Normalized Cell Age' },
  mitoticReadiness: { family: 'developmental', extrinsic: false, label: 'Meristematic Division Readiness' },
});

export const OBSERVABLE_FIELD_NAMES = Object.freeze(Object.keys(OBSERVABLE_FIELD_SPECS));

/**
 * Deterministically builds a settled 3D PhysicsXPBD pose from a graph-grown Flower
 * without mutating `flower.hypergraph` or `flower.cells` (used identically by
 * cloud extrinsic evaluation and Studio `Eval Cap` 3D preview).
 */
export function buildSettledExtrinsicPhysics(flower, {
  settleSteps = 18,
  maxCascadeDrop = 0.28,
} = {}) {
  if (flower.physics instanceof PhysicsXPBD) {
    return flower.physics;
  }
  const proxy = flower.physics;
  const shell = new Flower({
    genotype: flower.genotype,
    context: flower.context,
    maxVertices: Math.max(flower.hypergraph.maxVertices || 2800, flower.hypergraph.vertexCount + 16),
    maxCascadeDrop,
  });
  const realPhys = shell.physics;
  realPhys.syncFromFlower(flower.hypergraph, flower.cells);
  if (proxy && typeof proxy.hasVertex === 'function') {
    for (let i = 0; i < realPhys.count; i++) {
      const vId = realPhys.indexToId[i];
      const pIdx = proxy.hasVertex(vId) ? proxy._idToIdx[vId] : -1;
      if (pIdx >= 0 && vId > 0) {
        realPhys.px[i] = proxy.px[pIdx];
        realPhys.py[i] = proxy.py[pIdx];
        realPhys.pz[i] = proxy.pz[pIdx];
        realPhys.prevPx[i] = proxy.px[pIdx];
        realPhys.prevPy[i] = proxy.py[pIdx];
        realPhys.prevPz[i] = proxy.pz[pIdx];
      }
    }
  }
  realPhys.reference = null;
  if (settleSteps > 0) {
    realPhys.step(settleSteps);
  }
  return realPhys;
}

function computeExtrinsicCurvatureFields(hg, phys, V, vIds, idToDense) {
  const angleDefect = new Float32Array(V);
  const meanCurvature = new Float32Array(V);
  const absDihedralFold = new Float32Array(V);
  const normalUp = new Float32Array(V);

  if (!phys || V < 4) {
    return { angleDefect, meanCurvature, absDihedralFold, normalUp };
  }

  const TWO_PI = Math.PI * 2;
  const angleSum = new Float32Array(V);
  const nxSum = new Float32Array(V);
  const nySum = new Float32Array(V);
  const nzSum = new Float32Array(V);

  const px = phys.px;
  const py = phys.py;
  const pz = phys.pz;
  const idToPhys = phys._idToIdx;

  const fCount = hg.faceCount;
  const heVert = hg.heVert;
  const heTwin = hg.heTwin;

  const fNx = new Float32Array(fCount);
  const fNy = new Float32Array(fCount);
  const fNz = new Float32Array(fCount);
  const fCx = new Float32Array(fCount);
  const fCy = new Float32Array(fCount);
  const fCz = new Float32Array(fCount);

  for (let f = 0; f < fCount; f++) {
    const va = heVert[f * 3];
    const vb = heVert[f * 3 + 1];
    const vc = heVert[f * 3 + 2];
    const ia = va < idToPhys.length ? idToPhys[va] : -1;
    const ib = vb < idToPhys.length ? idToPhys[vb] : -1;
    const ic = vc < idToPhys.length ? idToPhys[vc] : -1;
    if (ia < 0 || ib < 0 || ic < 0) continue;

    const ax = px[ia], ay = py[ia], az = pz[ia];
    const bx = px[ib], by = py[ib], bz = pz[ib];
    const cx = px[ic], cy = py[ic], cz = pz[ic];

    fCx[f] = (ax + bx + cx) / 3;
    fCy[f] = (ay + by + cy) / 3;
    fCz[f] = (az + bz + cz) / 3;

    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const bCx = cx - bx, bCy = cy - by, bCz = cz - bz;

    // Face normal
    let nx = aby * acz - abz * acy;
    let ny = abz * acx - abx * acz;
    let nz = abx * acy - aby * acx;
    const nLen = Math.hypot(nx, ny, nz) || 1e-8;
    nx /= nLen; ny /= nLen; nz /= nLen;
    fNx[f] = nx; fNy[f] = ny; fNz[f] = nz;

    const da = idToDense[va];
    const db = idToDense[vb];
    const dc = idToDense[vc];
    if (da >= 0) { nxSum[da] += nx; nySum[da] += ny; nzSum[da] += nz; }
    if (db >= 0) { nxSum[db] += nx; nySum[db] += ny; nzSum[db] += nz; }
    if (dc >= 0) { nxSum[dc] += nx; nySum[dc] += ny; nzSum[dc] += nz; }

    // Interior corner angles for exact Gauss-Bonnet angle defect K(v) = 2pi - sum(theta)
    const lab = Math.hypot(abx, aby, abz) || 1e-8;
    const lac = Math.hypot(acx, acy, acz) || 1e-8;
    const lbc = Math.hypot(bCx, bCy, bCz) || 1e-8;

    const cosA = clamp((abx * acx + aby * acy + abz * acz) / (lab * lac), -1, 1);
    const cosB = clamp(((-abx) * bCx + (-aby) * bCy + (-abz) * bCz) / (lab * lbc), -1, 1);
    const angA = Math.acos(cosA);
    const angB = Math.acos(cosB);
    const angC = Math.max(0, Math.PI - angA - angB);

    if (da >= 0) angleSum[da] += angA;
    if (db >= 0) angleSum[db] += angB;
    if (dc >= 0) angleSum[dc] += angC;
  }

  for (let i = 0; i < V; i++) {
    angleDefect[i] = TWO_PI - angleSum[i];
    const nl = Math.hypot(nxSum[i], nySum[i], nzSum[i]) || 1e-8;
    normalUp[i] = nySum[i] / nl;
  }

  // Signed & unsigned dihedral hinge folding across half-edge twins
  const degAcc = new Int32Array(V);
  const signedSum = new Float32Array(V);
  const absSum = new Float32Array(V);
  const totalHe = fCount * 3;
  for (let he = 0; he < totalHe; he++) {
    const tw = heTwin[he];
    if (tw < 0 || tw <= he) continue;
    const f1 = (he / 3) | 0;
    const f2 = (tw / 3) | 0;
    const dot = clamp(fNx[f1] * fNx[f2] + fNy[f1] * fNy[f2] + fNz[f1] * fNz[f2], -1, 1);
    const fold = Math.acos(dot); // 0 = flat coplanar, >0 = folded
    // Sign via vector from f1 centroid to f2 centroid dotted with f1 normal: negative -> convex ridge, positive -> concave crease
    const dx = fCx[f2] - fCx[f1];
    const dy = fCy[f2] - fCy[f1];
    const dz = fCz[f2] - fCz[f1];
    const sign = (dx * fNx[f1] + dy * fNy[f1] + dz * fNz[f1]) <= 0 ? 1 : -1;
    const signedFold = fold * sign;

    const u = idToDense[heVert[he]];
    const v = idToDense[heVert[tw]];
    if (u >= 0) {
      signedSum[u] += signedFold;
      absSum[u] += fold;
      degAcc[u]++;
    }
    if (v >= 0) {
      signedSum[v] += signedFold;
      absSum[v] += fold;
      degAcc[v]++;
    }
  }

  for (let i = 0; i < V; i++) {
    if (degAcc[i] > 0) {
      meanCurvature[i] = signedSum[i] / degAcc[i];
      absDihedralFold[i] = absSum[i] / degAcc[i];
    }
  }

  return { angleDefect, meanCurvature, absDihedralFold, normalUp };
}

/**
 * Captures a lightweight snapshot of key per-vertex fields (keyed by persistent
 * hypergraph vertexId) at an intermediate developmental checkpoint so temporal
 * derivative operators `temporalDelta(field)` can measure ontogenetic change.
 */
export function snapshotCheckpointFields(flower, initialContextKeys = null) {
  const ctx = extractObservableFieldContext(flower, {
    needsExtrinsic: false,
    initialContextKeys,
  });
  const byVertexId = new Map();
  const tracked = ['structuralMass', 'turgor', 'oklabChroma', 'oklabL', 'luminescence', 'valenceDefect', 'epigenetic0', 'novelChemLoad'];
  for (let i = 0; i < ctx.V; i++) {
    const row = {};
    for (const name of tracked) {
      row[name] = ctx.fields[name][i];
    }
    byVertexId.set(ctx.vIds[i], row);
  }
  return { age: flower.age, vertexCount: ctx.V, byVertexId };
}

// Occupancy at several radii prevents a single long tendril from hiding a
// congested core. Weight each shell by its population without preferring any valence.
export function measureShellOpenness(shellCounts) {
  let total = 0;
  let weighted = 0;
  for (let h = 0; h < shellCounts.length; h++) {
    total += shellCounts[h];
    const density = total / (2.4 * h * h + 6);
    weighted += shellCounts[h] * Math.min(1, 1.8 / density);
  }
  return total ? weighted / total : 0;
}

// Spatial hash in units of the median edge length. Count each vertex at most
// once, even when several sheets pile up. This is a proximity proxy only.
export function measureSurfaceSeparation(phys, vIds, offsets, neighbors) {
  const { px, py, pz, _idToIdx } = phys;
  const ids = vIds.map(v => _idToIdx[v]);
  const dist2 = (i, j) => {
    const a = ids[i], b = ids[j];
    return (px[a] - px[b]) ** 2 + (py[a] - py[b]) ** 2 + (pz[a] - pz[b]) ** 2;
  };
  const lengths = [];
  for (let i = 0; i < ids.length; i++) {
    for (let k = offsets[i]; k < offsets[i + 1]; k++) {
      if (neighbors[k] > i) lengths.push(dist2(i, neighbors[k]));
    }
  }
  lengths.sort((a, b) => a - b);
  const radius = 0.25 * Math.sqrt(lengths[Math.floor(lengths.length / 2)]);
  if (!Number.isFinite(radius) || radius <= 0) return 0;
  const bins = new Map();
  const close = new Uint8Array(ids.length);
  const adjacent = new Int32Array(ids.length);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const x = Math.floor(px[id] / radius);
    const y = Math.floor(py[id] / radius);
    const z = Math.floor(pz[id] / radius);
    if (!Number.isFinite(x + y + z)) return 0;
    for (let k = offsets[i]; k < offsets[i + 1]; k++) adjacent[neighbors[k]] = i + 1;
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (let c = -1; c <= 1; c++) {
          const bucket = bins.get(`${x+a},${y+b},${z+c}`);
          if (!bucket) continue;
          for (const j of bucket) {
            if (adjacent[j] !== i + 1 && dist2(i, j) < radius * radius) close[i] = close[j] = 1;
          }
        }
      }
    }
    const key = `${x},${y},${z}`;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(i);
  }
  return 1 - close.reduce((sum, hit) => sum + hit, 0) / ids.length;
}

/**
 * Extracts the complete compact CSR graph + 27 per-vertex `Float32Array` fields +
 * regional grouping partitions (`global`, `branch`, `band`, `tissue`) for Layer B/C operators.
 */
export function extractObservableFieldContext(flower, {
  needsExtrinsic = false,
  initialContextKeys = null,
  prevSnapshot = null,
  contourTree = null,
  organDecomp = null,
  protoAssignments = null,
} = {}) {
  const hg = flower.hypergraph;
  const vIds = [...hg.vertexSet].sort((a, b) => a - b);
  const V = vIds.length;
  const maxId = hg.maxVertexId + 2;
  const idToDense = new Int32Array(maxId).fill(-1);
  for (let i = 0; i < V; i++) idToDense[vIds[i]] = i;

  const { edgePairs, edgeCount, degrees, adjOffsets, adjTargets } = hg.getUndirectedEdgeTable();
  const hopArr = hg.computeRootDistanceArray();

  // Build compact dense CSR adjacency + normalized random-walk degree inverse
  const denseOffsets = new Int32Array(V + 1);
  let totalDirected = 0;
  for (let i = 0; i < V; i++) {
    const vId = vIds[i];
    denseOffsets[i] = totalDirected;
    for (let a = adjOffsets[vId]; a < adjOffsets[vId + 1]; a++) {
      const nb = adjTargets[a];
      if (nb < maxId && idToDense[nb] >= 0) totalDirected++;
    }
  }
  denseOffsets[V] = totalDirected;
  const denseNeighbors = new Int32Array(totalDirected);
  const denseDeg = new Int32Array(V);
  const invSqrtDeg = new Float32Array(V);
  for (let i = 0; i < V; i++) {
    const vId = vIds[i];
    let cur = denseOffsets[i];
    for (let a = adjOffsets[vId]; a < adjOffsets[vId + 1]; a++) {
      const nb = adjTargets[a];
      const dNb = nb < maxId ? idToDense[nb] : -1;
      if (dNb >= 0) denseNeighbors[cur++] = dNb;
    }
    const d = cur - denseOffsets[i];
    denseDeg[i] = d;
    invSqrtDeg[i] = d > 0 ? 1 / Math.sqrt(d) : 0;
  }

  const uEdges = new Int32Array(edgeCount);
  const vEdges = new Int32Array(edgeCount);
  let validEdges = 0;
  for (let e = 0; e < edgeCount; e++) {
    const u = edgePairs[e * 2] < maxId ? idToDense[edgePairs[e * 2]] : -1;
    const v = edgePairs[e * 2 + 1] < maxId ? idToDense[edgePairs[e * 2 + 1]] : -1;
    if (u >= 0 && v >= 0) {
      uEdges[validEdges] = u;
      vEdges[validEdges] = v;
      validEdges++;
    }
  }

  // Hop shell statistics & local tip BFS distance
  let maxHop = 1;
  const denseHop = new Int32Array(V);
  for (let i = 0; i < V; i++) {
    const h = Math.max(0, hopArr[vIds[i]] || 0);
    denseHop[i] = h;
    if (h > maxHop) maxHop = h;
  }
  const shellCounts = new Int32Array(maxHop + 2);
  for (let i = 0; i < V; i++) shellCounts[denseHop[i]]++;

  // Multi-source BFS distance from local geodesic maxima (branch/lobe tips)
  const tipDist = new Int32Array(V).fill(-1);
  const bfsQ = new Int32Array(V);
  let qHead = 0;
  let qTail = 0;
  for (let i = 0; i < V; i++) {
    const h = denseHop[i];
    if (h < 2) continue;
    let isMax = true;
    for (let a = denseOffsets[i]; a < denseOffsets[i + 1]; a++) {
      if (denseHop[denseNeighbors[a]] > h) {
        isMax = false;
        break;
      }
    }
    if (isMax) {
      tipDist[i] = 0;
      bfsQ[qTail++] = i;
    }
  }
  if (qTail === 0 && V > 0) {
    tipDist[V - 1] = 0;
    bfsQ[qTail++] = V - 1;
  }
  let maxTipDist = 1;
  while (qHead < qTail) {
    const cur = bfsQ[qHead++];
    const nextD = tipDist[cur] + 1;
    for (let a = denseOffsets[cur]; a < denseOffsets[cur + 1]; a++) {
      const nb = denseNeighbors[a];
      if (tipDist[nb] < 0) {
        tipDist[nb] = nextD;
        if (nextD > maxTipDist) maxTipDist = nextD;
        bfsQ[qTail++] = nb;
      }
    }
  }

  // Reeb contour-tree branch order, persistence, neck pinch & branch partition
  const branchOrder = new Float32Array(V);
  const branchPersistence = new Float32Array(V);
  const neckPinch = new Float32Array(V);
  const branchGroup = new Int32Array(V);

  if (contourTree?.nodes && contourTree?.compIdByVertex) {
    const nodes = contourTree.nodes;
    const compArr = contourTree.compIdByVertex;
    const depthByNode = new Int32Array(nodes.length);
    const branchRootByNode = new Int32Array(nodes.length);
    let nextBranchLabel = 1;
    let maxDepth = 1;
    for (let nId = 1; nId < nodes.length; nId++) {
      const nd = nodes[nId];
      const pId = nd.parentId >= 0 ? nd.parentId : 0;
      const pKids = nodes[pId]?.children?.length || 1;
      depthByNode[nId] = depthByNode[pId] + (pKids > 1 ? 1 : 0);
      if (depthByNode[nId] > maxDepth) maxDepth = depthByNode[nId];
      if (pKids > 1 && nd.persistence >= 2) {
        branchRootByNode[nId] = nextBranchLabel++;
      } else {
        branchRootByNode[nId] = branchRootByNode[pId];
      }
    }
    for (let i = 0; i < V; i++) {
      const vId = vIds[i];
      const cId = vId < compArr.length ? compArr[vId] : 0;
      const nd = nodes[cId] || nodes[0];
      branchOrder[i] = depthByNode[cId] / Math.max(1, maxDepth);
      branchPersistence[i] = clamp01((nd.persistence || 1) / Math.max(1, maxHop));
      neckPinch[i] = clamp01(1 - (nd.size || 1) / Math.max(2, Math.sqrt(nd.subtreeVertices || 1) * 2.2));
      branchGroup[i] = branchRootByNode[cId] || 0;
    }
  } else {
    for (let i = 0; i < V; i++) {
      branchPersistence[i] = 1 - denseHop[i] / Math.max(1, maxHop);
      branchGroup[i] = Math.min(4, Math.floor((denseHop[i] / Math.max(1, maxHop + 1)) * 5));
    }
  }

  // Allocate remaining per-vertex fields
  const valenceDefect = new Float32Array(V);
  const absValenceDefect = new Float32Array(V);
  const geodesicHeight = new Float32Array(V);
  const shellExpansion = new Float32Array(V);
  const ringCrowding = new Float32Array(V);
  const distToTip = new Float32Array(V);

  const structuralMass = new Float32Array(V);
  const lignification = new Float32Array(V);
  const turgor = new Float32Array(V);
  const anisotropy = new Float32Array(V);

  const oklabL = new Float32Array(V);
  const oklabChroma = new Float32Array(V);
  const oklabA = new Float32Array(V);
  const oklabB = new Float32Array(V);
  const luminescence = new Float32Array(V);

  const epigenetic0 = new Float32Array(V);
  const epigenetic1 = new Float32Array(V);
  const epigenetic2 = new Float32Array(V);
  const polarPump = new Float32Array(V);

  const energy = new Float32Array(V);
  const novelChemLoad = new Float32Array(V);
  const surfaceExport = new Float32Array(V);

  const cellAgeNorm = new Float32Array(V);
  const mitoticReadiness = new Float32Array(V);

  const bandGroup = new Int32Array(V);
  const tissueGroup = new Int32Array(V);

  const springKeys = initialContextKeys
    || new Set((flower.context?.molecules || []).map((m) => (m.chemical || m)?.getStructuralKey?.()).filter(Boolean));
  const flwAge = Math.max(1, flower.age || 1);

  for (let i = 0; i < V; i++) {
    const vId = vIds[i];
    const deg = degrees[vId] || denseDeg[i] || 6;
    const h = denseHop[i];
    const def = vId === 0 ? 0 : (6 - deg);
    valenceDefect[i] = def;
    absValenceDefect[i] = Math.abs(def);
    geodesicHeight[i] = h / Math.max(1, maxHop);
    const prevS = shellCounts[Math.max(0, h - 1)] || 1;
    const nextS = shellCounts[Math.min(maxHop, h + 1)] || shellCounts[h] || 1;
    shellExpansion[i] = clamp(Math.log2((nextS + 1) / (prevS + 1)), -2.5, 2.5);
    ringCrowding[i] = (shellCounts[h] || 1) / (4.8 * h + 8);
    distToTip[i] = tipDist[i] >= 0 ? tipDist[i] / Math.max(1, maxTipDist) : 1;

    bandGroup[i] = Math.min(4, Math.floor(geodesicHeight[i] * 5));
    tissueGroup[i] = protoAssignments ? (protoAssignments.get(vId) ?? 0) : 0;

    const cell = flower.cells.get(vId);
    if (!cell) continue;

    structuralMass[i] = clamp01(cell.structuralMass ?? 0);
    lignification[i] = clamp01(cell.lignification ?? cell.structuralMass ?? 0);
    turgor[i] = clamp01(cell.turgor ?? 0);
    anisotropy[i] = clamp((cell.morphogenesis?.anisotropy ?? 1) - 1, -1, 1);

    const app = cell.getAppearance();
    const lab = rgbToOklab(app.r, app.g, app.b);
    oklabL[i] = clamp01(lab[0]);
    oklabA[i] = lab[1];
    oklabB[i] = lab[2];
    oklabChroma[i] = lab[3];
    luminescence[i] = clamp01(app.luminescence ?? 0);

    epigenetic0[i] = Math.tanh(cell.epigenetic?.[0] || 0);
    epigenetic1[i] = Math.tanh(cell.epigenetic?.[1] || 0);
    epigenetic2[i] = Math.tanh(cell.epigenetic?.[2] || 0);
    polarPump[i] = clamp(cell.polarPump ?? 0, -1, 1);

    energy[i] = clamp01(cell.energy ?? 0);
    surfaceExport[i] = clamp01((cell.surfacePollenAmount?.() || 0) * 0.5);

    let novelAmt = 0;
    const cCount = cell._chemCount || 0;
    const cRefs = cell._chemRefs;
    const cAmts = cell._chemAmts;
    for (let c = 0; c < cCount; c++) {
      const chem = cRefs[c];
      const amt = cAmts[c];
      if (chem && amt > 0.005 && !springKeys.has(chem.getStructuralKey())) {
        novelAmt += amt;
      }
    }
    novelChemLoad[i] = Math.tanh(novelAmt * 0.65);

    cellAgeNorm[i] = clamp01((cell.age || 0) / flwAge);
    mitoticReadiness[i] = clamp01(1 - (cell.divisionCooldown || 0) / 8) * clamp01(cell.energy * 1.2);
  }

  let surfaceSeparation = null;
  let extrinsicFields;
  if (needsExtrinsic) {
    const settledPhys = buildSettledExtrinsicPhysics(flower, { settleSteps: 18 });
    surfaceSeparation = measureSurfaceSeparation(settledPhys, vIds, denseOffsets, denseNeighbors);
    extrinsicFields = computeExtrinsicCurvatureFields(hg, settledPhys, V, vIds, idToDense);
  } else {
    const z = new Float32Array(V);
    extrinsicFields = { angleDefect: z, meanCurvature: z, absDihedralFold: z, normalUp: z };
  }

  const fields = {
    valenceDefect,
    absValenceDefect,
    geodesicHeight,
    shellExpansion,
    ringCrowding,
    ...extrinsicFields,
    branchOrder,
    branchPersistence,
    distToTip,
    neckPinch,
    structuralMass,
    lignification,
    turgor,
    anisotropy,
    oklabL,
    oklabChroma,
    oklabA,
    oklabB,
    luminescence,
    epigenetic0,
    epigenetic1,
    epigenetic2,
    polarPump,
    energy,
    novelChemLoad,
    surfaceExport,
    cellAgeNorm,
    mitoticReadiness,
  };

  // Precompute temporal deltas for any tracked field when an earlier snapshot exists
  const temporalDeltas = {};
  if (prevSnapshot?.byVertexId) {
    for (const name of Object.keys(fields)) {
      const curArr = fields[name];
      const delta = new Float32Array(V);
      for (let i = 0; i < V; i++) {
        const prevRow = prevSnapshot.byVertexId.get(vIds[i]);
        delta[i] = prevRow && prevRow[name] !== undefined ? curArr[i] - prevRow[name] : curArr[i] * 0.35;
      }
      temporalDeltas[name] = delta;
    }
  }

  return {
    V,
    shellOpenness: measureShellOpenness(shellCounts),
    surfaceSeparation,
    maxHop,
    vIds,
    idToDense,
    denseHop,
    denseOffsets,
    denseNeighbors,
    denseDeg,
    invSqrtDeg,
    uEdges: uEdges.subarray(0, validEdges),
    vEdges: vEdges.subarray(0, validEdges),
    edgeCount: validEdges,
    fields,
    temporalDeltas,
    organDecomp,
    partitions: {
      global: new Int32Array(V),
      branch: branchGroup,
      band: bandGroup,
      tissue: tissueGroup,
    },
  };
}
