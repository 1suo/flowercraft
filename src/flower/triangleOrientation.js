function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function signedVolume(nodes = [], indices = []) {
  let total = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = nodes[indices[i]];
    const b = nodes[indices[i + 1]];
    const c = nodes[indices[i + 2]];
    if (!a || !b || !c) continue;
    total += (
      finite(a.x) * (finite(b.y) * finite(c.z) - finite(b.z) * finite(c.y))
      + finite(a.y) * (finite(b.z) * finite(c.x) - finite(b.x) * finite(c.z))
      + finite(a.z) * (finite(b.x) * finite(c.y) - finite(b.y) * finite(c.x))
    ) / 6;
  }
  return total;
}

function directedPairSign(face, a, b) {
  for (let index = 0; index < face.length; index++) {
    const current = face[index];
    const next = face[(index + 1) % face.length];
    if (current === a && next === b) return 1;
    if (current === b && next === a) return -1;
  }
  return 0;
}

function edgeKey(a, b) {
  return `${Math.min(a, b)}-${Math.max(a, b)}`;
}

export function orientTriangleIndices(nodes = [], indices = []) {
  const faces = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const face = [indices[i], indices[i + 1], indices[i + 2]].map((index) => Number(index));
    if (face.every((index) => Number.isInteger(index) && index >= 0 && index < nodes.length)
      && new Set(face).size === 3) {
      faces.push(face);
    }
  }
  if (!faces.length) return [];

  const pairToFaces = new Map();
  for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
    const face = faces[faceIndex];
    for (let i = 0; i < 3; i++) {
      const key = edgeKey(face[i], face[(i + 1) % 3]);
      const bucket = pairToFaces.get(key) || [];
      bucket.push(faceIndex);
      pairToFaces.set(key, bucket);
    }
  }

  const oriented = new Map();
  for (let start = 0; start < faces.length; start++) {
    if (oriented.has(start)) continue;
    oriented.set(start, [...faces[start]]);
    const queue = [start];
    while (queue.length) {
      const currentIndex = queue.shift();
      const current = oriented.get(currentIndex);
      for (let i = 0; i < 3; i++) {
        const a = current[i];
        const b = current[(i + 1) % 3];
        const neighbors = pairToFaces.get(edgeKey(a, b)) || [];
        for (const neighborIndex of neighbors) {
          if (neighborIndex === currentIndex || oriented.has(neighborIndex)) continue;
          const neighbor = [...faces[neighborIndex]];
          if (directedPairSign(current, a, b) === directedPairSign(neighbor, a, b)) {
            [neighbor[1], neighbor[2]] = [neighbor[2], neighbor[1]];
          }
          oriented.set(neighborIndex, neighbor);
          queue.push(neighborIndex);
        }
      }
    }
  }

  const result = faces.flatMap((_, index) => oriented.get(index));
  return signedVolume(nodes, result) < 0
    ? result.flatMap((_, index) => (index % 3 === 0 ? [result[index], result[index + 2], result[index + 1]] : []))
    : result;
}

export function triangleSignedVolume(nodes = [], indices = []) {
  return signedVolume(nodes, indices);
}
