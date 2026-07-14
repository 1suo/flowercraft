import { describe, expect, it } from 'vitest';
import botSource from '../../api/bot.ts?raw';
import databaseSource from '../../api/_utils/database.ts?raw';
import authenticationGateSource from '../../src/components/layout/AuthenticationGate.vue?raw';
import specimenRepositorySource from '../../src/store/specimenRepository.js?raw';
import rebrandMigrationSource from '../../supabase/migrations/202607140001_edenica_rebrand.sql?raw';
import { readMigratedStorage, removeMigratedStorage, writeMigratedStorage } from '../../src/store/storageMigration.js';

function memoryStorage(entries: Record<string, string> = {}) {
  const values = new Map(Object.entries(entries));
  return {
    getItem: (key: string) => values.has(key) ? values.get(key)! : null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    values,
  };
}

describe('Edenica rebrand contracts', () => {
  it('uses Edenica for active app, bot, and database surfaces', () => {
    expect(authenticationGateSource).toContain('<h1>EDENICA</h1>');
    expect(authenticationGateSource).not.toMatch(/FlowerCraft/i);
    expect(botSource).toContain('Welcome to Edenica!');
    expect(botSource).toContain('https://edenica.vercel.app');
    expect(botSource).not.toMatch(/FlowerCraft/i);
    expect(databaseSource).toContain('public.edenica_documents');
    expect(databaseSource).not.toContain('public.flowercraft_documents');
  });

  it('moves legacy localStorage values to Edenica keys without overwriting current data', () => {
    const legacy = memoryStorage({ 'flowercraft:garden-state:42': '{"legacy":true}' });
    expect(readMigratedStorage(legacy, 'edenica:garden-state:42')).toBe('{"legacy":true}');
    expect(legacy.values.get('edenica:garden-state:42')).toBe('{"legacy":true}');
    expect(legacy.values.has('flowercraft:garden-state:42')).toBe(false);

    const current = memoryStorage({
      'edenica:lineage-selection:42': 'new-node',
      'flowercraft:lineage-selection:42': 'old-node',
    });
    expect(readMigratedStorage(current, 'edenica:lineage-selection:42')).toBe('new-node');
    expect(current.values.has('flowercraft:lineage-selection:42')).toBe(false);

    writeMigratedStorage(current, 'edenica:lineage-tip:42', 'tip');
    expect(current.values.get('edenica:lineage-tip:42')).toBe('tip');
    removeMigratedStorage(current, 'edenica:lineage-tip:42');
    expect(current.values.has('edenica:lineage-tip:42')).toBe(false);
  });

  it('copies legacy IndexedDB records before deleting the old database', () => {
    expect(specimenRepositorySource).toContain("const DB_NAME = 'edenica-specimens'");
    expect(specimenRepositorySource).toContain("const LEGACY_DB_NAME = 'flowercraft-specimens'");
    expect(specimenRepositorySource).toMatch(/await copyMissing\(database, records\);[\s\S]*await deleteLegacyDatabase\(\);/);
  });

  it('renames an existing Supabase table instead of discarding documents', () => {
    expect(rebrandMigrationSource).toMatch(/alter table public\.flowercraft_documents rename to edenica_documents/);
    expect(rebrandMigrationSource).toContain('comment on table public.edenica_documents');
  });
});
