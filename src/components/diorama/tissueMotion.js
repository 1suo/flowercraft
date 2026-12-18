// Spread the visible growth over most of a season. A paused clock still
// allows the current step to finish and the solver to continue relaxing.
export function growthProgress(flower, now, fast = false) {
  if (!flower.lastGrowAt) return 1;
  return Math.min(1, Math.max(0, (now - flower.lastGrowAt) / (fast ? 900 : 2200)));
}

// Topology and pigments are unchanged between biological steps. Stream only
// the moving vertices into the existing Three.js buffers, including blossoms.
export function updateTissuePositions(physics, mesh, blooms, lift, progress = 1) {
  const { px, py, pz, prevPx, prevPy, prevPz, faceIndices } = physics;
  const t = progress * progress * (3 - 2 * progress);
  const from = 1 - t;
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  for (let k = 0; k < faceIndices.length; k++) {
    const i = faceIndices[k];
    position.setXYZ(k, prevPx[i]*from + px[i]*t, prevPy[i]*from + py[i]*t, prevPz[i]*from + pz[i]*t);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  if (!blooms?.visible) return;
  const points = blooms.geometry.getAttribute('position');
  blooms.userData.indices.forEach((i, k) => points.setXYZ(k,
    prevPx[i]*from + px[i]*t, prevPy[i]*from + py[i]*t + lift, prevPz[i]*from + pz[i]*t));
  points.needsUpdate = true;
  blooms.geometry.computeBoundingSphere();
}
