const MAX_VERTICES = 30_000;
const MAX_TRIANGLES = 60_000;
const MAX_ENCODED_BYTES = 2_000_000;

function bytesToBase64(view) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (typeof globalThis.btoa === 'function') {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return globalThis.btoa(binary);
  }
  const BufferCtor = globalThis.Buffer;
  if (BufferCtor) return BufferCtor.from(bytes).toString('base64');
  throw new Error('Base64 encoding is unavailable.');
}

function base64ToBytes(value) {
  if (typeof value !== 'string') throw new Error('Baked mesh data is invalid.');
  if (typeof globalThis.atob === 'function') {
    const binary = globalThis.atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }
  const BufferCtor = globalThis.Buffer;
  if (BufferCtor) return new Uint8Array(BufferCtor.from(value, 'base64'));
  throw new Error('Base64 decoding is unavailable.');
}

function typedArrayFromBase64(value, Type) {
  const bytes = base64ToBytes(value);
  if (bytes.byteLength % Type.BYTES_PER_ELEMENT !== 0) throw new Error('Baked mesh byte length is invalid.');
  const copy = bytes.slice();
  return new Type(copy.buffer);
}

function finiteArray(value, size, fallback = 0) {
  return Array.from({ length: size }, (_, index) => Number.isFinite(Number(value?.[index])) ? Number(value[index]) : fallback);
}

export function encodeBakedMesh({ positions, colors, alphas, edgeColors, edgeAlphas, indices }) {
  const positionValues = Array.from(positions || [], Number);
  const vertexCount = Math.floor(positionValues.length / 3);
  if (!vertexCount || vertexCount > MAX_VERTICES || positionValues.length !== vertexCount * 3) {
    throw new Error('Baked mesh vertex count is invalid.');
  }
  if (positionValues.some((value) => !Number.isFinite(value))) throw new Error('Baked mesh positions must be finite.');

  const indexValues = Array.from(indices || [], Number);
  const triangleCount = Math.floor(indexValues.length / 3);
  if (!triangleCount || triangleCount > MAX_TRIANGLES || indexValues.length !== triangleCount * 3) {
    throw new Error('Baked mesh triangle count is invalid.');
  }
  if (indexValues.some((value) => !Number.isInteger(value) || value < 0 || value >= vertexCount)) {
    throw new Error('Baked mesh indices are invalid.');
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index < vertexCount; index++) {
    for (let axis = 0; axis < 3; axis++) {
      const value = positionValues[index * 3 + axis];
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    }
  }
  const span = max.map((value, axis) => Math.max(1e-6, value - min[axis]));
  const quantizedPositions = new Uint16Array(vertexCount * 3);
  for (let index = 0; index < quantizedPositions.length; index++) {
    const axis = index % 3;
    quantizedPositions[index] = Math.max(0, Math.min(65535, Math.round((positionValues[index] - min[axis]) / span[axis] * 65535)));
  }

  const colorValues = Array.from(colors || [], Number);
  const alphaValues = Array.from(alphas || [], Number);
  const quantizedColors = new Uint8Array(vertexCount * 4);
  const quantizedEdgeColors = new Uint8Array(vertexCount * 4);
  for (let index = 0; index < vertexCount; index++) {
    for (let channel = 0; channel < 3; channel++) {
      const value = colorValues[index * 3 + channel];
      quantizedColors[index * 4 + channel] = Math.round(Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0.65)) * 255);
    }
    const alpha = alphaValues[index];
    quantizedColors[index * 4 + 3] = Math.round(Math.max(0, Math.min(1, Number.isFinite(alpha) ? alpha : 1)) * 255);
    for (let channel = 0; channel < 3; channel++) {
      const value = Number(edgeColors?.[index * 3 + channel]);
      quantizedEdgeColors[index * 4 + channel] = Math.round(Math.max(0, Math.min(1, Number.isFinite(value) ? value : colorValues[index * 3 + channel] || 0.65)) * 255);
    }
    const edgeAlpha = Number(edgeAlphas?.[index]);
    quantizedEdgeColors[index * 4 + 3] = Math.round(Math.max(0, Math.min(1, Number.isFinite(edgeAlpha) ? edgeAlpha : (Number.isFinite(alpha) ? alpha : 1))) * 255);
  }

  const quantizedIndices = new Uint16Array(indexValues);
  return {
    version: 1,
    vertexCount,
    triangleCount,
    min: min.map((value) => Number(value.toFixed(5))),
    span: span.map((value) => Number(value.toPrecision(7))),
    positions: bytesToBase64(quantizedPositions),
    colors: bytesToBase64(quantizedColors),
    edgeColors: bytesToBase64(quantizedEdgeColors),
    indices: bytesToBase64(quantizedIndices),
  };
}

export function validateBakedMesh(value) {
  if (!value || value.version !== 1) throw new Error('Unsupported baked mesh version.');
  const vertexCount = Math.floor(Number(value.vertexCount));
  const triangleCount = Math.floor(Number(value.triangleCount));
  if (vertexCount < 3 || vertexCount > MAX_VERTICES) throw new Error('Baked mesh vertex count is invalid.');
  if (triangleCount < 1 || triangleCount > MAX_TRIANGLES) throw new Error('Baked mesh triangle count is invalid.');
  const min = finiteArray(value.min, 3);
  const span = finiteArray(value.span, 3);
  if (span.some((item) => item <= 0)) throw new Error('Baked mesh bounds are invalid.');
  const encodedSize = String(value.positions || '').length + String(value.colors || '').length + String(value.edgeColors || '').length + String(value.indices || '').length;
  if (encodedSize > MAX_ENCODED_BYTES) throw new Error('Baked mesh payload is too large.');
  const positions = typedArrayFromBase64(value.positions, Uint16Array);
  const colors = typedArrayFromBase64(value.colors, Uint8Array);
  const edgeColors = value.edgeColors ? typedArrayFromBase64(value.edgeColors, Uint8Array) : null;
  const indices = typedArrayFromBase64(value.indices, Uint16Array);
  if (positions.length !== vertexCount * 3 || colors.length !== vertexCount * 4 || (edgeColors && edgeColors.length !== vertexCount * 4) || indices.length !== triangleCount * 3) {
    throw new Error('Baked mesh payload lengths do not match its metadata.');
  }
  if (indices.some((index) => index >= vertexCount)) throw new Error('Baked mesh contains an out-of-range index.');
  return { version: 1, vertexCount, triangleCount, min, span, positions: value.positions, colors: value.colors, edgeColors: value.edgeColors || null, indices: value.indices };
}

export function decodeBakedMesh(value) {
  const baked = validateBakedMesh(value);
  const sourcePositions = typedArrayFromBase64(baked.positions, Uint16Array);
  const sourceColors = typedArrayFromBase64(baked.colors, Uint8Array);
  const sourceEdgeColors = baked.edgeColors ? typedArrayFromBase64(baked.edgeColors, Uint8Array) : sourceColors;
  const positions = new Float32Array(sourcePositions.length);
  const colors = new Float32Array(baked.vertexCount * 3);
  const alphas = new Float32Array(baked.vertexCount);
  const edgeColors = new Float32Array(baked.vertexCount * 3);
  const edgeAlphas = new Float32Array(baked.vertexCount);
  for (let index = 0; index < sourcePositions.length; index++) {
    const axis = index % 3;
    positions[index] = baked.min[axis] + sourcePositions[index] / 65535 * baked.span[axis];
  }
  for (let index = 0; index < baked.vertexCount; index++) {
    colors[index * 3] = sourceColors[index * 4] / 255;
    colors[index * 3 + 1] = sourceColors[index * 4 + 1] / 255;
    colors[index * 3 + 2] = sourceColors[index * 4 + 2] / 255;
    alphas[index] = sourceColors[index * 4 + 3] / 255;
    edgeColors[index * 3] = sourceEdgeColors[index * 4] / 255;
    edgeColors[index * 3 + 1] = sourceEdgeColors[index * 4 + 1] / 255;
    edgeColors[index * 3 + 2] = sourceEdgeColors[index * 4 + 2] / 255;
    edgeAlphas[index] = sourceEdgeColors[index * 4 + 3] / 255;
  }
  return { ...baked, positions, colors, alphas, edgeColors, edgeAlphas, indices: typedArrayFromBase64(baked.indices, Uint16Array) };
}
