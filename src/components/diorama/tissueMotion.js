// Spread the visible growth over most of a season. A paused clock still
// allows the current step to finish and the solver to continue relaxing.
export function growthProgress(flower, now, fast = false) {
  if (!flower.lastGrowAt) return 1;
  return Math.min(1, Math.max(0, (now - flower.lastGrowAt) / (fast ? 900 : 2200)));
}

// Topology and pigments are unchanged between biological steps. Stream only
// the moving vertices into the existing Three.js buffers, including blossoms.
// Plant materials use flatShading (normals from screen-space derivatives), so
// vertex normals are rebuilt only when topology or colours are rebuilt, not
// per frame. The bounding sphere is derived from the vertex bounds in one pass.
export function updateTissuePositions(physics, mesh, blooms, lift, progress = 1) {
  const { px, py, pz, prevPx, prevPy, prevPz, faceIndices, count } = physics;
  const t = progress * progress * (3 - 2 * progress);
  const from = 1 - t;
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  const out = position.array;
  const corners = Math.min(faceIndices.length, out.length / 3);
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  if (t >= 1) {
    for (let k = 0, o = 0; k < corners; k++, o += 3) {
      const i = faceIndices[k];
      out[o] = px[i];
      out[o + 1] = py[i];
      out[o + 2] = pz[i];
    }
    for (let i = 0; i < count; i++) {
      const x = px[i], y = py[i], z = pz[i];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  } else {
    for (let k = 0, o = 0; k < corners; k++, o += 3) {
      const i = faceIndices[k];
      const x = prevPx[i] * from + px[i] * t;
      const y = prevPy[i] * from + py[i] * t;
      const z = prevPz[i] * from + pz[i] * t;
      out[o] = x;
      out[o + 1] = y;
      out[o + 2] = z;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  position.needsUpdate = true;
  setBoundingSphere(geometry, minX, minY, minZ, maxX, maxY, maxZ);
  if (!blooms?.visible) return;
  const points = blooms.geometry.getAttribute('position');
  const bloomOut = points.array;
  const indices = blooms.userData.indices;
  let bMinX = Infinity, bMinY = Infinity, bMinZ = Infinity;
  let bMaxX = -Infinity, bMaxY = -Infinity, bMaxZ = -Infinity;
  for (let k = 0, o = 0; k < indices.length && o < bloomOut.length; k++, o += 3) {
    const i = indices[k];
    const x = prevPx[i] * from + px[i] * t;
    const y = prevPy[i] * from + py[i] * t + lift;
    const z = prevPz[i] * from + pz[i] * t;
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
