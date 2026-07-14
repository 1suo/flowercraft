import { describe, expect, it } from 'vitest';
import specimenRepositorySource from '../../src/store/specimenRepository.js?raw';

describe('specimen repository collection boundaries', () => {
  it('keeps lineage enumeration separate from Garden-current snapshots', () => {
    expect(specimenRepositorySource).toMatch(/IDBKeyRange\?\.bound\(prefix, `\$\{prefix\}\\uffff`\)[\s\S]*getAll\(range\)/);
    expect(specimenRepositorySource).toMatch(/listSpecimens[\s\S]*!record\.garden[\s\S]*record\.userId === scopedUserId[\s\S]*startsWith\(prefix\)/);
    expect(specimenRepositorySource).toMatch(/saveGardenSpecimen[\s\S]*garden: true/);
  });
});
