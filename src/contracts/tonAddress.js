import { Address } from '@ton/core';

export function canonicalTonAddress(value) {
  try {
    return Address.parse(String(value || '')).toRawString();
  } catch {
    return '';
  }
}

export function sameTonAddress(left, right) {
  const canonicalLeft = canonicalTonAddress(left);
  return Boolean(canonicalLeft && canonicalLeft === canonicalTonAddress(right));
}
