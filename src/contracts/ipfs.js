const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const RAW_SHA256_PREFIX = [0x01, 0x55, 0x12, 0x20];

function base32(bytes) {
  let output = '';
  let value = 0;
  let bits = 0;
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
      value &= (1 << bits) - 1;
    }
  }
  if (bits) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function rawCidV1FromSha256Hex(digestHex) {
  const normalized = String(digestHex || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) throw new Error('SHA-256 digest must contain 64 hexadecimal characters.');
  const digest = normalized.match(/../g).map((pair) => Number.parseInt(pair, 16));
  return `b${base32(Uint8Array.from([...RAW_SHA256_PREFIX, ...digest]))}`;
}
