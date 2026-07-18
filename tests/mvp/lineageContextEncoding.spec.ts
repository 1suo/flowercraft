import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  MAX_CHAIN_CONTEXT_BYTES,
  canonicalize,
  contextDataHash,
  parseCanonicalContextData,
  parseCanonicalGenotypeData,
  serializeContextSource,
  validateContextSource,
} from '../../api/_utils/lineage';
import { Chemical, ChemicalRegistry } from '../../src/flower/chemical';

const molecule = (patch: Record<string, unknown> = {}) => ({
  id: 'ctx_atom',
  notation: '[Aa]',
  position: { x: 0, y: 0, z: 0 },
  nodes: [{ atomId: 0, id: 0, type: 1, charge: 0, x: 0, y: 0, z: 0, chirality: 0 }],
  edges: [],
  ...patch,
});

const sourceEntry = (moleculePatch: Record<string, unknown> = {}, patch: Record<string, unknown> = {}) => ({
  molecule: molecule(moleculePatch),
  amount: 1,
  quantity: 1,
  ...patch,
});

describe('canonical TON chemical context encoding', () => {
  it('hashes the exact deterministic UTF-8 JSON sent to DNA Store v5', () => {
    const source = [sourceEntry()];
    const contextData = serializeContextSource(source);
    expect(contextData).toBe('[{"amount":1,"molecule":{"edges":[],"id":"ctx_atom","nodes":[{"atomId":0,"charge":0,"chirality":0,"id":0,"type":1,"x":0,"y":0,"z":0}],"notation":"[Aa]","position":{"x":0,"y":0,"z":0}},"quantity":1}]');
    expect(contextDataHash(contextData)).toBe(crypto.createHash('sha256').update(contextData, 'utf8').digest('hex'));
    expect(parseCanonicalContextData(contextData, contextDataHash(contextData))).toEqual({
      source: JSON.parse(contextData),
      contextData,
      hash: contextDataHash(contextData),
    });
  });

  it('rejects noncanonical, mismatched, and over-limit chain chemistry', () => {
    const noncanonical = JSON.stringify([sourceEntry()]);
    expect(() => parseCanonicalContextData(noncanonical, contextDataHash(noncanonical))).toThrow(/canonically serialized/);
    const canonical = serializeContextSource([sourceEntry()]);
    expect(() => parseCanonicalContextData(canonical, '0'.repeat(64))).toThrow(/registered hash/);
    const oversized = Array.from({ length: 4 }, (_, index) => sourceEntry({
      id: `ctx_${index}`,
      notation: 'x'.repeat(4_000),
    }));
    expect(() => serializeContextSource(oversized)).toThrow(new RegExp(`${MAX_CHAIN_CONTEXT_BYTES}-byte chain limit`));
  });

  it('rejects unknown fields and unsafe molecule graphs without coercion', () => {
    expect(() => validateContextSource([sourceEntry({}, { unexpected: true })])).toThrow(/unsupported schema/);
    expect(() => validateContextSource([sourceEntry({ unexpected: true })])).toThrow(/unsupported schema/);
    expect(() => validateContextSource([sourceEntry({ id: 'unsafe:id' })])).toThrow(/id is invalid/);
    expect(() => validateContextSource([sourceEntry(), sourceEntry()])).toThrow(/id is duplicated/);
    expect(() => validateContextSource([sourceEntry({
      nodes: [{ atomId: 0, id: 0, type: 256, charge: 0, x: 0, y: 0, z: 0, chirality: 0 }],
    })])).toThrow(/atom type/);
    expect(() => validateContextSource([sourceEntry({
      nodes: [{ atomId: 0, id: 0, type: 1, charge: 4, x: 0, y: 0, z: 0, chirality: 0 }],
    })])).toThrow(/atom charge/);
    expect(() => validateContextSource([sourceEntry({
      nodes: [{ atomId: 0, id: 0, type: 1, charge: 0, x: 1_000_001, y: 0, z: 0, chirality: 0 }],
    })])).toThrow(/atom x/);
    expect(() => validateContextSource([sourceEntry({
      nodes: Array.from({ length: 65 }, (_, id) => ({ atomId: id, id, type: 1, charge: 0, x: 0, y: 0, z: 0, chirality: 0 })),
    })])).toThrow(/atom count/);
    expect(() => validateContextSource([sourceEntry({
      nodes: [
        { atomId: 0, id: 0, type: 1, charge: 0, x: 0, y: 0, z: 0, chirality: 0 },
        { atomId: 1, id: 1, type: 1, charge: 0, x: 0, y: 0, z: 0, chirality: 0 },
      ],
      edges: [{ a: 0, b: 1, type: 3 }],
    })])).toThrow(/bond type/);
    const invalidCanonical = JSON.stringify(canonicalize([sourceEntry({ unexpected: true })]));
    expect(() => parseCanonicalContextData(invalidCanonical, contextDataHash(invalidCanonical))).toThrow(/unsupported schema/);
  });

  it('does not substitute a prior graph when molecule ids collide across contexts', () => {
    ChemicalRegistry.clear();
    const first = Chemical.fromSerialized(molecule({ id: 'shared_chain_id' }));
    const second = Chemical.fromSerialized(molecule({
      id: 'shared_chain_id',
      nodes: [{ atomId: 0, id: 0, type: 2, charge: 0, x: 0, y: 0, z: 0, chirality: 0 }],
    }));
    expect(first.getStructuralKey()).not.toBe(second.getStructuralKey());
    expect(ChemicalRegistry.register(first)).toBe(first);
    expect(ChemicalRegistry.register(second)).toBe(second);
    expect(ChemicalRegistry.register(first)).toBe(first);
    expect(ChemicalRegistry.register(second)).toBe(second);
    expect(ChemicalRegistry.get('shared_chain_id')).toBeNull();
    ChemicalRegistry.clear();
  });

  it('accepts exact supported replay envelopes and rejects cross-version fields', () => {
    const source = [sourceEntry({}, {
      context: {
        version: 'fc-context-3',
        mode: 'autoinject',
        fluxRate: 0.08,
        matterBasis: 'atom-count-v1',
      },
    })];
    expect(validateContextSource(source)).toHaveLength(source.length);
    expect(source[0].context).toEqual({
      version: 'fc-context-3',
      mode: 'autoinject',
      fluxRate: 0.08,
      matterBasis: 'atom-count-v1',
    });
    const missingMatterBasis = structuredClone(source);
    delete missingMatterBasis[0].context.matterBasis;
    expect(() => validateContextSource(missingMatterBasis)).toThrow(/unsupported schema/);
    const legacyWithMatterBasis = structuredClone(source);
    legacyWithMatterBasis[0].context.version = 'fc-context-2';
    expect(() => validateContextSource(legacyWithMatterBasis)).toThrow(/unsupported schema/);
    const legacy = structuredClone(source);
    legacy[0].context = { version: 'fc-context-2', mode: 'manual', fluxRate: 0.25 };
    expect(validateContextSource(legacy)).toHaveLength(1);
  });

  it('enforces the v3 atom-matter cap at the canonical server boundary', () => {
    const source = [sourceEntry({}, {
      amount: 64,
      quantity: 64,
      context: {
        version: 'fc-context-3',
        mode: 'autoinject',
        fluxRate: 0.08,
        matterBasis: 'atom-count-v1',
      },
    })];
    expect(validateContextSource(source)).toHaveLength(1);
    source[0].amount = 65;
    source[0].quantity = 65;
    expect(() => validateContextSource(source)).toThrow(/64-unit limit/);
  });

  it('accepts only exact bounded canonical fc01 chain genotypes', () => {
    const canonical = 'fc01000100041b';
    expect(parseCanonicalGenotypeData(canonical)).toBe(canonical);
    expect(() => parseCanonicalGenotypeData(canonical.toUpperCase())).toThrow(/canonically serialized/);
    expect(() => parseCanonicalGenotypeData(` ${canonical}`)).toThrow(/canonically serialized/);
    expect(() => parseCanonicalGenotypeData('1b')).toThrow(/encoding is invalid/);
    expect(() => parseCanonicalGenotypeData('fc01000100011f')).toThrow(/canonically serialized/);
    expect(() => parseCanonicalGenotypeData('fc010101000100')).toThrow(/gene count/);
    expect(() => parseCanonicalGenotypeData('fc0100010201')).toThrow(/gene length/);
    const oversized = `fc01${(64).toString(16).padStart(4, '0')}${Array.from(
      { length: 64 },
      () => `0200${'00'.repeat(128)}`,
    ).join('')}`;
    expect(() => parseCanonicalGenotypeData(oversized)).toThrow(/16000-byte application limit/);
  });
});
