// Spread the visible growth over the interval until the next growth step so
// the mesh moves continuously instead of pulsing once per season. The third
// argument is the duration in ms (legacy boolean: fast 900 ms / normal 2200 ms).
// A paused clock still allows the current step to finish and relaxation to continue.
export function growthProgress(flower, now, duration = 2200) {
  if (!flower.lastGrowAt) return 1;
  const ms = duration === true ? 900 : duration === false ? 2200 : Math.max(1, duration);
  return Math.min(1, Math.max(0, (now - flower.lastGrowAt) / ms));
}

// Linear blend weight shared with Flower.toRenderBuffers. Linear motion over
// the whole season interval has no per-step acceleration/deceleration pulse.
export function growthEase(progress) {
  return Math.min(1, Math.max(0, progress));
}

// Views low-pass the drawn pose with this time constant. Vertex slots are
// append-only, so the filter state survives divisions and topology rebuilds.
export const DISPLAY_SMOOTHING_SEC = 0.12;
export function displaySmoothing(dt, rate = 1) {
  if (!(dt > 0)) return 1;
  const speedScale = rate > 1 ? Math.min(2.2, 1 + Math.log2(rate) * 0.26) : 1;
  return 1 - Math.exp((-dt * speedScale) / DISPLAY_SMOOTHING_SEC);
}

// Topology and pigments are unchanged between biological steps. Stream only
// the moving vertices into the existing Three.js buffers, including blossoms.
// Plant materials use flatShading (normals from screen-space derivatives), so
// vertex normals are rebuilt only when topology or colours are rebuilt, not
// per frame. The bounding sphere is derived from the vertex bounds in one pass.
// smoothing (0..1] moves each drawn vertex that fraction toward its target
// (prev -> live blend); 1 draws the target exactly.
export function updateTissuePositions(physics, mesh, blooms, lift, progress = 1, smoothing = 1) {
  const { px, py, pz, prevPx, prevPy, prevPz, faceIndices, count } = physics;
  const t = growthEase(progress);
  const from = 1 - t;
  // Remember what is targeted on screen so the next growth step starts from it.
  physics.displayProgress = t;

  let display = mesh.userData.tissueDisplay;
  if (!display || display.physics !== physics || display.x.length < count) {
    const cap = Math.max(64, physics.capacity || count);
    const grown = { physics, count: 0, x: new Float32Array(cap), y: new Float32Array(cap), z: new Float32Array(cap) };
    if (display && display.physics === physics) {
      grown.x.set(display.x.subarray(0, display.count));
      grown.y.set(display.y.subarray(0, display.count));
      grown.z.set(display.z.subarray(0, display.count));
      grown.count = display.count;
    }
    display = mesh.userData.tissueDisplay = grown;
  }
  const dx = display.x, dy = display.y, dz = display.z;
  const filtered = smoothing < 1 ? Math.min(display.count, count) : 0;
  const keep = 1 - smoothing;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    let x = t >= 1 ? px[i] : prevPx[i] * from + px[i] * t;
    let y = t >= 1 ? py[i] : prevPy[i] * from + py[i] * t;
    let z = t >= 1 ? pz[i] : prevPz[i] * from + pz[i] * t;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      x = Number.isFinite(px[i]) ? px[i] : 0;
      y = Number.isFinite(py[i]) ? py[i] : 0;
      z = Number.isFinite(pz[i]) ? pz[i] : 0;
    }
    if (i < filtered) {
      x = dx[i] * keep + x * smoothing;
      y = dy[i] * keep + y * smoothing;
      z = dz[i] * keep + z * smoothing;
    }
    dx[i] = x;
    dy[i] = y;
    dz[i] = z;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  display.count = count;

  const position = mesh.geometry.getAttribute('position');
  const out = position.array;
  const isIndexed = Boolean(mesh.geometry.index);
  let activeFloats = 0;

  if (isIndexed) {
    const verts = Math.min(count, (out.length / 3) | 0);
    for (let i = 0, o = 0; i < verts; i++, o += 3) {
      out[o] = dx[i];
      out[o + 1] = dy[i];
      out[o + 2] = dz[i];
    }
    activeFloats = verts * 3;
  } else {
    const corners = Math.min(faceIndices.length, (out.length / 3) | 0);
    for (let k = 0, o = 0; k < corners; k++, o += 3) {
      const i = faceIndices[k];
      out[o] = dx[i];
      out[o + 1] = dy[i];
      out[o + 2] = dz[i];
    }
    activeFloats = corners * 3;
  }

  if (activeFloats < out.length && position.clearUpdateRanges) {
    position.clearUpdateRanges();
    position.addUpdateRange(0, activeFloats);
  }
  position.needsUpdate = true;
  setBoundingSphere(mesh.geometry, minX, minY, minZ, maxX, maxY, maxZ);
  if (!blooms?.visible) return;
  const points = blooms.geometry.getAttribute('position');
  const bloomOut = points.array;
  const indices = blooms.userData.indices;
  let bMinX = Infinity, bMinY = Infinity, bMinZ = Infinity;
  let bMaxX = -Infinity, bMaxY = -Infinity, bMaxZ = -Infinity;
  for (let k = 0, o = 0; k < indices.length && o < bloomOut.length; k++, o += 3) {
    const i = indices[k];
    const x = dx[i], y = dy[i] + lift, z = dz[i];
    bloomOut[o] = x;
    bloomOut[o + 1] = y;
    bloomOut[o + 2] = z;
    if (x < bMinX) bMinX = x;
    if (x > bMaxX) bMaxX = x;
    if (y < bMinY) bMinY = y;
    if (y > bMaxY) bMaxY = y;
    if (z < bMinZ) bMinZ = z;
    if (z > bMaxZ) bMaxZ = z;
  }
  points.needsUpdate = true;
  setBoundingSphere(blooms.geometry, bMinX, bMinY, bMinZ, bMaxX, bMaxY, bMaxZ);
}

// Sphere enclosing the axis-aligned bounds; reuses the geometry's Sphere.
function setBoundingSphere(geometry, minX, minY, minZ, maxX, maxY, maxZ) {
  if (!(maxX >= minX)) {
    geometry.computeBoundingSphere();
    return;
  }
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const sphere = geometry.boundingSphere;
  sphere.center.set((minX + maxX) * .5, (minY + maxY) * .5, (minZ + maxZ) * .5);
  sphere.radius = .5 * Math.sqrt((maxX - minX) ** 2 + (maxY - minY) ** 2 + (maxZ - minZ) ** 2);
}
