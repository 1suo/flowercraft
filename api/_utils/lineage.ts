import crypto from 'node:crypto';
import { ApiError } from './http.js';
import { Genotype, isCanonicalGenotypeHex } from '../../src/flower/genotype.js';
import { ELEMENTS } from '../../src/flower/chemical.js';
import { CONTEXT_VERSION } from '../../src/flower/contextChemistry.js';
import { MAX_CHAIN_GENOTYPE_BYTES } from '../../src/contracts/lineage.js';

export const MAX_CHAIN_CONTEXT_BYTES = 15_000;
export const MAX_CONTEXT_SPECIES = 16;
export const MAX_CONTEXT_MOLECULE_NODES = 32;
export const MAX_CONTEXT_MOLECULE_EDGES = 64;

const ALLOWED_ELEMENT_Z = new Set(Object.keys(ELEMENTS).map((k) => Number(k)));
const MOLECULE_ID_PATTERN = /^[A-Za-z0-9_-]{1,96}$/;

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function canonicalize(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

function validateMoleculeEntry(entry: unknown, index: number) {
  if (!isRecord(entry)) {
    throw new ApiError(400, 'invalid_context', `Context molecule ${index} must be an object`);
  }
  const id = String(entry.id || '').trim();
  if (!MOLECULE_ID_PATTERN.test(id)) {
    throw new ApiError(400, 'invalid_context', `Context molecule ${index} has an invalid id`);
  }
  const name = String(entry.name || id).trim().slice(0, 80);
  const formula = String(entry.formula || name).trim().slice(0, 64);
  const amount = Number(entry.amount);
  if (!Number.isFinite(amount) || amount < 0.001 || amount > 64) {
    throw new ApiError(400, 'invalid_context', `Context molecule ${index} amount is out of range`);
  }
  if (!Array.isArray(entry.nodes) || entry.nodes.length < 1 || entry.nodes.length > MAX_CONTEXT_MOLECULE_NODES) {
    throw new ApiError(400, 'invalid_context', `Context molecule ${index} atom count is invalid`);
  }
  if (!Array.isArray(entry.edges) || entry.edges.length > MAX_CONTEXT_MOLECULE_EDGES) {
    throw new ApiError(400, 'invalid_context', `Context molecule ${index} bond count is invalid`);
  }

  const nodes = entry.nodes.map((n: any, nIdx: number) => {
    if (!isRecord(n)) throw new ApiError(400, 'invalid_context', `Atom ${nIdx} must be an object`);
    const nodeId = Number(n.id);
    const type = Number(n.type);
    const charge = Number(n.charge ?? 0);
    if (!Number.isInteger(nodeId) || nodeId !== nIdx) {
      throw new ApiError(400, 'invalid_context', `Atom ${nIdx} index must be contiguous`);
    }
    if (!Number.isInteger(type) || !ALLOWED_ELEMENT_Z.has(type)) {
      throw new ApiError(400, 'invalid_context', `Atom ${nIdx} element Z=${type} is unsupported`);
    }
    if (!Number.isInteger(charge) || charge < -2 || charge > 2) {
      throw new ApiError(400, 'invalid_context', `Atom ${nIdx} formal charge is out of range`);
    }
    return { id: nodeId, type, charge };
  });

  const seenEdges = new Set<string>();
  const edges = entry.edges.map((e: any, eIdx: number) => {
    if (!isRecord(e)) throw new ApiError(400, 'invalid_context', `Bond ${eIdx} must be an object`);
    const a = Number(e.a);
    const b = Number(e.b);
    const order = Number(e.order ?? 1);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= nodes.length || b >= nodes.length || a === b) {
      throw new ApiError(400, 'invalid_context', `Bond ${eIdx} endpoints are invalid`);
    }
    if (!Number.isInteger(order) || order < 1 || order > 3) {
      throw new ApiError(400, 'invalid_context', `Bond ${eIdx} order is invalid`);
    }
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}:${hi}`;
    if (seenEdges.has(key)) {
      throw new ApiError(400, 'invalid_context', `Duplicate bond ${key} in molecule ${index}`);
    }
    seenEdges.add(key);
    return { a: lo, b: hi, order };
  });

  return {
    id,
    name,
    formula,
    amount: Number(amount.toFixed(4)),
    nodes,
    edges,
  };
}

export function validateContextSource(value: unknown) {
  if (!isRecord(value) || value.version !== CONTEXT_VERSION) {
    throw new ApiError(400, 'invalid_context', `Chemical context must use schema ${CONTEXT_VERSION}`);
  }
  const title = String(value.title || 'Aqueduct Infusion').trim().slice(0, 64);
  const infusionRate = Number(value.infusionRate);
  if (!Number.isFinite(infusionRate) || infusionRate < 0.01 || infusionRate > 1) {
    throw new ApiError(400, 'invalid_context', 'Chemical context infusionRate must be in [0.01, 1.0]');
  }
  if (!Array.isArray(value.molecules) || value.molecules.length < 1 || value.molecules.length > MAX_CONTEXT_SPECIES) {
    throw new ApiError(400, 'invalid_context', `Chemical context must contain 1 to ${MAX_CONTEXT_SPECIES} species`);
  }

  const seenIds = new Set<string>();
  const molecules = value.molecules.map((entry, idx) => {
    const validated = validateMoleculeEntry(entry, idx);
    if (seenIds.has(validated.id)) {
      throw new ApiError(400, 'invalid_context', `Duplicate molecule id ${validated.id} in context`);
    }
    seenIds.add(validated.id);
    return validated;
  });

  const canonical = {
    version: CONTEXT_VERSION,
    title,
    infusionRate: Number(infusionRate.toFixed(3)),
    molecules,
  };

  const encoded = JSON.stringify(canonical);
  if (Buffer.byteLength(encoded, 'utf8') > MAX_CHAIN_CONTEXT_BYTES) {
    throw new ApiError(413, 'context_too_large', `Chemical context exceeds ${MAX_CHAIN_CONTEXT_BYTES} bytes`);
  }
  return canonical;
}

export function serializeContextSource(value: unknown) {
  return JSON.stringify(validateContextSource(value));
}

export function contextDataHash(contextData: string) {
  return crypto.createHash('sha256').update(contextData, 'utf8').digest('hex');
}

export function sha256Json(value: unknown) {
  return contextDataHash(serializeContextSource(value));
}

export function parseCanonicalGenotypeData(value: unknown) {
  if (typeof value !== 'string' || !value.length) {
    throw new ApiError(409, 'invalid_chain_genotype', 'Genotype payload is missing');
  }
  if (value !== value.trim().toLowerCase()) {
    throw new ApiError(409, 'noncanonical_chain_genotype', 'Genotype must be lowercase canonical hex');
  }
  if (Buffer.byteLength(value, 'utf8') > MAX_CHAIN_GENOTYPE_BYTES) {
    throw new ApiError(409, 'chain_genotype_too_large', `Genotype exceeds ${MAX_CHAIN_GENOTYPE_BYTES} bytes`);
  }
  if (!isCanonicalGenotypeHex(value)) {
    throw new ApiError(409, 'invalid_chain_genotype', 'Genotype is not canonical hg01 bytecode');
  }
  const decoded = Genotype.fromHexString(value);
  if (decoded.toHexString() !== value) {
    throw new ApiError(409, 'noncanonical_chain_genotype', 'Genotype round-trip serialization mismatch');
  }
  return value;
}

export function parseCanonicalContextData(contextData: unknown, expectedHash?: string) {
  if (typeof contextData !== 'string' || !contextData) {
    throw new ApiError(409, 'invalid_chain_context', 'Chemical context data is unavailable');
  }
  if (Buffer.byteLength(contextData, 'utf8') > MAX_CHAIN_CONTEXT_BYTES) {
    throw new ApiError(409, 'invalid_chain_context', 'Chemical context exceeds supported byte size');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(contextData);
  } catch {
    throw new ApiError(409, 'invalid_chain_context', 'Chemical context is not valid JSON');
  }
  const canonicalData = serializeContextSource(parsed);
  if (canonicalData !== contextData) {
    throw new ApiError(409, 'noncanonical_chain_context', 'Chemical context is not canonically serialized');
  }
  const hash = contextDataHash(contextData);
  if (expectedHash && hash !== String(expectedHash).toLowerCase()) {
    throw new ApiError(409, 'chain_context_hash_mismatch', 'Chemical context SHA-256 mismatch');
  }
  return { source: validateContextSource(parsed), contextData, hash };
}
