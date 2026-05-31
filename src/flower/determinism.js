export function stableHashUint(value) {
  const input = String(value ?? "");
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function stableHashString(value) {
  return stableHashUint(value).toString(36).padStart(7, "0");
}

export class DeterministicRng {
  constructor(seed) {
    this.state = stableHashUint(seed) || 0x9e3779b9;
  }

  next() {
    this.state = Math.imul(this.state ^ (this.state >>> 15), 2246822519) >>> 0;
    this.state = Math.imul(this.state ^ (this.state >>> 13), 3266489917) >>> 0;
    this.state = (this.state ^ (this.state >>> 16)) >>> 0;
    return this.state / 0x100000000;
  }
}

export function structuralKeyOf(value) {
  if (!value) return "";
  if (typeof value.getStructuralKey === "function") return value.getStructuralKey();
  if (typeof value === "object" && value.chemical) return structuralKeyOf(value.chemical);
  return String(value.id ?? value.key ?? value);
}

export function compareStructuralKey(a, b) {
  return structuralKeyOf(a).localeCompare(structuralKeyOf(b));
}

export function orderedMapEntries(map, keyFn = ([key, item]) => `${key}:${structuralKeyOf(item)}`) {
  return Array.from(map?.entries?.() || [])
    .sort((a, b) => String(keyFn(a)).localeCompare(String(keyFn(b))));
}

export function topologyPlacement({
  parentPosition,
  neighborPositions = [],
  topologyBytes = [],
  siblingIndex = 0,
  siblingCount = 1,
  tieKey = "",
}) {
  const parent = {
    x: Number(parentPosition?.x) || 0,
    y: Number(parentPosition?.y) || 0,
    z: Number(parentPosition?.z) || 0,
  };
  const neighbors = neighborPositions
    .filter(Boolean)
    .map((position) => ({
      x: Number(position.x) || 0,
      y: Number(position.y) || 0,
      z: Number(position.z) || 0,
    }));

  let dx = 0;
  let dy = 1;
  if (neighbors.length) {
    const centroid = neighbors.reduce(
      (sum, position) => ({
        x: sum.x + position.x,
        y: sum.y + position.y,
      }),
      { x: 0, y: 0 },
    );
    centroid.x /= neighbors.length;
    centroid.y /= neighbors.length;
    dx = parent.x - centroid.x;
    dy = parent.y - centroid.y;
  }

  let length = Math.hypot(dx, dy);
  if (length < 1e-6) {
    const turn = stableHashUint(`${tieKey}:${topologyBytes.join(",")}`) / 0xffffffff;
    const angle = turn * Math.PI * 2;
    dx = Math.cos(angle);
    dy = Math.sin(angle);
    length = 1;
  }

  dx /= length;
  dy /= length;
  const tx = -dy;
  const ty = dx;
  const openRatio = (Number(topologyBytes[5]) || 0) / 255;
  const distance = 0.08 + openRatio * 0.08;
  const spread = siblingCount > 1
    ? ((siblingIndex / Math.max(1, siblingCount - 1)) - 0.5) * 0.14
    : 0;

  return {
    x: parent.x + dx * distance + tx * spread,
    y: parent.y + dy * distance + ty * spread,
    z: parent.z,
  };
}
