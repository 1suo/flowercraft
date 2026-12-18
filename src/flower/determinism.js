export function stableHashUint(value) {
  const input = String(value ?? '');
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function hashCombine(seed, value) {
  let h = (seed >>> 0) ^ ((value >>> 0) + 0x9e3779b9 + ((seed << 6) >>> 0) + (seed >>> 2));
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function stableHashString(value) {
  return stableHashUint(value).toString(36).padStart(7, '0');
}

export class DeterministicRng {
  constructor(seed = 1) {
    const numeric = typeof seed === 'number' && Number.isFinite(seed)
      ? (seed >>> 0)
      : stableHashUint(seed);
    this.state = numeric || 0x9e3779b9;
  }

  next() {
    this.state = Math.imul(this.state ^ (this.state >>> 15), 2246822519) >>> 0;
    this.state = Math.imul(this.state ^ (this.state >>> 13), 3266489917) >>> 0;
    this.state = (this.state ^ (this.state >>> 16)) >>> 0;
    return this.state / 0x100000000;
  }

  range(min, max) {
    return min + this.next() * (max - min);
  }

  int(min, maxInclusive) {
    if (maxInclusive <= min) return min;
    return min + Math.floor(this.next() * (maxInclusive - min + 1));
  }

  pick(list) {
    if (!Array.isArray(list) || list.length === 0) return undefined;
    return list[Math.floor(this.next() * list.length)];
  }

  chance(probability) {
    return this.next() < probability;
  }

  fork(salt = '') {
    return new DeterministicRng(hashCombine(this.state, stableHashUint(salt)));
  }
}

export function structuralKeyOf(value) {
  if (!value) return '';
  if (typeof value.getStructuralKey === 'function') return value.getStructuralKey();
  if (typeof value === 'object' && value.chemical) return structuralKeyOf(value.chemical);
  return String(value.id ?? value.key ?? value);
}

export function compareStructuralKey(a, b) {
  return structuralKeyOf(a).localeCompare(structuralKeyOf(b));
}

export function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}
