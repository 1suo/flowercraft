import { Address } from '@ton/core';

export function canonicalTonAddress(value) {
  try {
    return Address.parse(String(value || '')).toRawString();
  } catch {
    return '';
  }
}

export function tonMessageAddress(value, testOnly = false) {
  try {
    return Address.parse(String(value || '')).toString({ bounceable: true, testOnly: Boolean(testOnly), urlSafe: true });
  } catch {
    return '';
  }
}

export function sameTonAddress(left, right) {
  const canonicalLeft = canonicalTonAddress(left);
  return Boolean(canonicalLeft && canonicalLeft === canonicalTonAddress(right));
}
