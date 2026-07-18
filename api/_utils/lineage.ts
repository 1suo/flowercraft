import crypto from 'node:crypto';
import { ApiError } from './http.js';
import { Genotype } from '../../src/flower/genotype.js';
import { MAX_CHAIN_GENOTYPE_BYTES } from '../../src/contracts/lineage.js';

export const MAX_CHAIN_CONTEXT_BYTES = 15_000;
export const MAX_CONTEXT_MOLECULE_NODES = 64;
export const MAX_CONTEXT_MOLECULE_EDGES = 256;
export const MAX_CONTEXT_COORDINATE = 1_000_000;
export const MIN_CONTEXT_ENTRY_QUANTITY = 0.000001;
export const MAX_CONTEXT_ENTRY_QUANTITY = 512;
export const MAX_CONTEXT_TOTAL_MATTER = 64;

const MAX_GENOTYPE_GENES = 256;
const MAX_GENOTYPE_GENE_LENGTH = 512;
const MAX_MOLECULE_ID_BYTES = 256;
const MAX_MOLECULE_NAME_BYTES = 256;
const MAX_MOLECULE_NOTATION_BYTES = 4_096;
const MOLECULE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const CONTEXT_MODES = new Set(['autoinject', 'endless', 'manual']);
const CONTEXT_VERSIONS = new Set(['fc-context-1', 'fc-context-2', 'fc-context-3']);
const CONTEXT_MATTER_BASIS = 'atom-count-v1';

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requireExactKeys(
  value: unknown,
  required: string[],
  optional: string[],
  label: string,
): asserts value is Record<string, any> {
  if (!isRecord(value)) throw new ApiError(400, 'invalid_context', `${label} must be an object`);
  const keys = Object.keys(value);
  const allowed = new Set([...required, ...optional]);
  if (required.some((key) => !Object.prototype.hasOwnProperty.call(value, key))
    || keys.some((key) => !allowed.has(key))) {
    throw new ApiError(400, 'invalid_context', `${label} has an unsupported schema`);
  }
}

function requireBoundedString(value: unknown, maxBytes: number, label: string, allowEmpty = false) {
  if (typeof value !== 'string'
    || (!allowEmpty && !value.length)
    || Buffer.byteLength(value, 'utf8') > maxBytes) {
    throw new ApiError(400, 'invalid_context', `${label} is invalid`);
  }
}

function requireInteger(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new ApiError(400, 'invalid_context', `${label} is invalid`);
  }
}

function requireCoordinate(value: unknown, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX_CONTEXT_COORDINATE) {
    throw new ApiError(400, 'invalid_context', `${label} is invalid`);
  }
}

function validateReplayContext(value: unknown, entryIndex: number) {
  if (entryIndex !== 0) {
    throw new ApiError(400, 'invalid_context', 'Chemical context replay metadata is allowed only on the first molecule');
  }
  if (!isRecord(value)) throw new ApiError(400, 'invalid_context', 'Chemical context replay metadata must be an object');
  const isCurrentMatterEnvelope = value.version === 'fc-context-3';
  requireExactKeys(
    value,
    isCurrentMatterEnvelope ? ['version', 'mode', 'fluxRate', 'matterBasis'] : ['version', 'mode', 'fluxRate'],
    [],
    'Chemical context replay metadata',
  );
  if (!CONTEXT_VERSIONS.has(value.version)
    || !CONTEXT_MODES.has(value.mode)
    || (isCurrentMatterEnvelope && value.matterBasis !== CONTEXT_MATTER_BASIS)
    || typeof value.fluxRate !== 'number'
    || !Number.isFinite(value.fluxRate)
    || value.fluxRate < 0
    || value.fluxRate > 1) {
    throw new ApiError(400, 'invalid_context', 'Chemical context replay metadata is invalid');
  }
}

function validateMolecule(value: unknown, entryIndex: number) {
  requireExactKeys(value, ['id', 'notation', 'position', 'nodes', 'edges'], ['name'], `Chemical context molecule ${entryIndex}`);
  requireBoundedString(value.id, MAX_MOLECULE_ID_BYTES, `Chemical context molecule ${entryIndex} id`);
  if (!MOLECULE_ID_PATTERN.test(value.id)) {
    throw new ApiError(400, 'invalid_context', `Chemical context molecule ${entryIndex} id is invalid`);
  }
  requireBoundedString(value.notation, MAX_MOLECULE_NOTATION_BYTES, `Chemical context molecule ${entryIndex} notation`);
  if (Object.prototype.hasOwnProperty.call(value, 'name')) {
    requireBoundedString(value.name, MAX_MOLECULE_NAME_BYTES, `Chemical context molecule ${entryIndex} name`, true);
  }
  requireExactKeys(value.position, ['x', 'y', 'z'], [], `Chemical context molecule ${entryIndex} position`);
  for (const axis of ['x', 'y', 'z']) {
    requireCoordinate(value.position[axis], `Chemical context molecule ${entryIndex} position ${axis}`);
  }
  if (!Array.isArray(value.nodes)
    || value.nodes.length < 1
    || value.nodes.length > MAX_CONTEXT_MOLECULE_NODES) {
    throw new ApiError(400, 'invalid_context', `Chemical context molecule ${entryIndex} atom count is invalid`);
  }
  if (!Array.isArray(value.edges) || value.edges.length > MAX_CONTEXT_MOLECULE_EDGES) {
    throw new ApiError(400, 'invalid_context', `Chemical context molecule ${entryIndex} bond count is invalid`);
  }
  value.nodes.forEach((node: unknown, nodeIndex: number) => {
    requireExactKeys(
      node,
      ['atomId', 'id', 'type', 'charge', 'x', 'y', 'z', 'chirality'],
      [],
      `Chemical context molecule ${entryIndex} atom ${nodeIndex}`,
    );
    requireInteger(node.atomId, 0, Number.MAX_SAFE_INTEGER, `Chemical context molecule ${entryIndex} atomId`);
    requireInteger(node.id, nodeIndex, nodeIndex, `Chemical context molecule ${entryIndex} atom id`);
    requireInteger(node.type, 0, 255, `Chemical context molecule ${entryIndex} atom type`);
    requireInteger(node.charge, -3, 3, `Chemical context molecule ${entryIndex} atom charge`);
    requireInteger(node.chirality, -1, 1, `Chemical context molecule ${entryIndex} atom chirality`);
    for (const axis of ['x', 'y', 'z']) {
      requireCoordinate(node[axis], `Chemical context molecule ${entryIndex} atom ${axis}`);
    }
  });
  const edgeKeys = new Set<string>();
  value.edges.forEach((edge: unknown, edgeIndex: number) => {
    requireExactKeys(edge, ['a', 'b', 'type'], [], `Chemical context molecule ${entryIndex} bond ${edgeIndex}`);
    requireInteger(edge.a, 0, value.nodes.length - 1, `Chemical context molecule ${entryIndex} bond endpoint`);
    requireInteger(edge.b, 0, value.nodes.length - 1, `Chemical context molecule ${entryIndex} bond endpoint`);
    requireInteger(edge.type, 0, 2, `Chemical context molecule ${entryIndex} bond type`);
    if (edge.a === edge.b) throw new ApiError(400, 'invalid_context', `Chemical context molecule ${entryIndex} has a self bond`);
    const edgeKey = edge.a < edge.b ? `${edge.a}:${edge.b}` : `${edge.b}:${edge.a}`;
    if (edgeKeys.has(edgeKey)) throw new ApiError(400, 'invalid_context', `Chemical context molecule ${entryIndex} has a duplicate bond`);
    edgeKeys.add(edgeKey);
  });
}

export function canonicalize(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

export function sha256Json(value: unknown) {
  return contextDataHash(serializeContextSource(value));
}

export function validateContextSource(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 64) {
    throw new ApiError(400, 'invalid_context', 'Chemical context must contain 1 to 64 molecules');
  }
  const moleculeIds = new Set<string>();
  value.forEach((entry: unknown, entryIndex: number) => {
    requireExactKeys(entry, ['molecule', 'amount', 'quantity'], ['context'], `Chemical context entry ${entryIndex}`);
    if (typeof entry.amount !== 'number'
      || !Number.isFinite(entry.amount)
      || entry.amount < MIN_CONTEXT_ENTRY_QUANTITY
      || entry.amount > MAX_CONTEXT_ENTRY_QUANTITY
      || typeof entry.quantity !== 'number'
      || !Number.isFinite(entry.quantity)
      || entry.quantity < MIN_CONTEXT_ENTRY_QUANTITY
      || entry.quantity > MAX_CONTEXT_ENTRY_QUANTITY
      || entry.amount !== entry.quantity) {
      throw new ApiError(400, 'invalid_context', `Chemical context entry ${entryIndex} quantity is invalid`);
    }
    validateMolecule(entry.molecule, entryIndex);
    if (moleculeIds.has(entry.molecule.id)) {
      throw new ApiError(400, 'invalid_context', `Chemical context molecule ${entryIndex} id is duplicated`);
    }
    moleculeIds.add(entry.molecule.id);
    if (Object.prototype.hasOwnProperty.call(entry, 'context')) validateReplayContext(entry.context, entryIndex);
  });
  if (value[0]?.context?.version === 'fc-context-3') {
    const totalMatter = value.reduce((sum, entry) => (
      sum + entry.amount * entry.molecule.nodes.length
    ), 0);
    if (!Number.isFinite(totalMatter) || totalMatter > MAX_CONTEXT_TOTAL_MATTER) {
      throw new ApiError(
        400,
        'invalid_context',
        `fc-context-3 atom matter exceeds the ${MAX_CONTEXT_TOTAL_MATTER}-unit limit`,
      );
    }
  }
  const canonical = canonicalize(value);
  const encoded = JSON.stringify(canonical);
  if (Buffer.byteLength(encoded) > MAX_CHAIN_CONTEXT_BYTES) {
    throw new ApiError(413, 'context_too_large', `Chemical context exceeds the ${MAX_CHAIN_CONTEXT_BYTES}-byte chain limit`);
  }
  return canonical;
}

export function parseCanonicalGenotypeData(value: unknown) {
  if (typeof value !== 'string' || !value.length) {
    throw new ApiError(409, 'invalid_chain_genotype', 'TON genotype data is unavailable');
  }
  if (value !== value.trim().toLowerCase()) {
    throw new ApiError(409, 'noncanonical_chain_genotype', 'TON genotype is not canonically serialized');
  }
  if (Buffer.byteLength(value, 'utf8') > MAX_CHAIN_GENOTYPE_BYTES) {
    throw new ApiError(409, 'chain_genotype_too_large', `TON genotype exceeds the ${MAX_CHAIN_GENOTYPE_BYTES}-byte application limit`);
  }
  if (!/^fc01[0-9a-f]+$/.test(value) || value.length < 12) {
    throw new ApiError(409, 'invalid_chain_genotype', 'TON genotype encoding is invalid');
  }
  let cursor = 4;
  const geneCount = Number.parseInt(value.slice(cursor, cursor + 4), 16);
  cursor += 4;
  if (!Number.isInteger(geneCount) || geneCount < 1 || geneCount > MAX_GENOTYPE_GENES) {
    throw new ApiError(409, 'invalid_chain_genotype', 'TON genotype gene count is unsupported');
  }
  for (let geneIndex = 0; geneIndex < geneCount; geneIndex += 1) {
    if (cursor + 4 > value.length) throw new ApiError(409, 'invalid_chain_genotype', 'TON genotype encoding is truncated');
    const geneLength = Number.parseInt(value.slice(cursor, cursor + 4), 16);
    cursor += 4;
    if (!Number.isInteger(geneLength) || geneLength < 1 || geneLength > MAX_GENOTYPE_GENE_LENGTH) {
      throw new ApiError(409, 'invalid_chain_genotype', 'TON genotype gene length is unsupported');
    }
    cursor += Math.ceil((geneLength * 2) / 8) * 2;
    if (cursor > value.length) throw new ApiError(409, 'invalid_chain_genotype', 'TON genotype encoding is truncated');
  }
  if (cursor !== value.length) throw new ApiError(409, 'invalid_chain_genotype', 'TON genotype encoding has trailing data');
  try {
    const genotype = Genotype.fromHexString(value);
    if (genotype.toHexString() !== value) {
      throw new ApiError(409, 'noncanonical_chain_genotype', 'TON genotype is not canonically serialized');
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(409, 'invalid_chain_genotype', 'TON genotype encoding is invalid');
  }
  return value;
}

export function serializeContextSource(value: unknown) {
  return JSON.stringify(validateContextSource(value));
}

export function contextDataHash(contextData: string) {
  return crypto.createHash('sha256').update(contextData, 'utf8').digest('hex');
}

export function parseCanonicalContextData(contextData: unknown, expectedHash?: string) {
  if (typeof contextData !== 'string' || !contextData) {
    throw new ApiError(409, 'invalid_chain_context', 'TON chemical context data is unavailable');
  }
  if (Buffer.byteLength(contextData, 'utf8') > MAX_CHAIN_CONTEXT_BYTES) {
    throw new ApiError(409, 'invalid_chain_context', 'TON chemical context exceeds the supported size');
  }
  let source: unknown;
  try {
    source = JSON.parse(contextData);
  } catch {
    throw new ApiError(409, 'invalid_chain_context', 'TON chemical context is not valid JSON');
  }
  const canonicalData = serializeContextSource(source);
  if (canonicalData !== contextData) {
    throw new ApiError(409, 'noncanonical_chain_context', 'TON chemical context is not canonically serialized');
  }
  const hash = contextDataHash(contextData);
  if (expectedHash && hash !== String(expectedHash).toLowerCase()) {
    throw new ApiError(409, 'chain_context_hash_mismatch', 'TON chemical context does not match its registered hash');
  }
  return { source: source as any[], contextData, hash };
}
