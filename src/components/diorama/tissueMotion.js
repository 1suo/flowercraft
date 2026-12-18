// Topology and pigments are unchanged between biological steps. Stream only
// the moving vertices into the existing Three.js buffers, including blossoms.
export function updateTissuePositions(physics, mesh, blooms, lift) {
  const { px, py, pz, faceIndices } = physics;
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  for (let k = 0; k < faceIndices.length; k++) {
    const i = faceIndices[k];
    position.setXYZ(k, px[i], py[i], pz[i]);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  if (!blooms?.visible) return;
  const points = blooms.geometry.getAttribute('position');
  blooms.userData.indices.forEach((i, k) => points.setXYZ(k, px[i], py[i] + lift, pz[i]));
  points.needsUpdate = true;
  blooms.geometry.computeBoundingSphere();
}
