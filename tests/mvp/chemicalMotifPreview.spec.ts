import { describe, expect, it } from 'vitest';
import {
  buildMotifPreviewExamples,
  buildMotifPreviewReport,
  formatMotifPreviewReport,
  previewMoleculeDefinitions,
} from '../../scripts/preview-chemical-motifs.mjs';
import chemistryTabSource from '../../src/components/ChemistryTab.vue?raw';

describe('chemical motif development preview', () => {
  it('explains concrete large diverse molecules from live motif fingerprints', () => {
    const definitions = previewMoleculeDefinitions();
    const report = buildMotifPreviewReport();
    const formatted = formatMotifPreviewReport(report);

    expect(definitions).toHaveLength(4);
    expect(report.version).toBe('fc-chemical-motif-fingerprint-9');
    expect(report.examples.every((example) => example.atoms >= 14)).toBe(true);
    expect(report.examples.every((example) => example.bonds >= 14)).toBe(true);
    expect(report.examples.every((example) => example.featureCount > 80)).toBe(true);
    expect(report.distances.every((item) => item.distance > 0.45)).toBe(true);
    expect(report.contrasts.every((contrast) => contrast.explanation.length >= 6)).toBe(true);
    expect(formatted).toMatch(/charged bridged macrocycle/);
    expect(formatted).toMatch(/labile branched polyion/);
    expect(formatted).toMatch(/fused ring amphiphile/);
    expect(formatted).toMatch(/cage with repeated polar arms/);
    expect(formatted).toMatch(/topology\.fieldCorrelation|topology\.pathState|topology\.block/);
    expect(formatted).toMatch(/Computed on demand/);
  });

  it('keeps the Chemistry tab preview as an actual 3D molecule surface', () => {
    const examples = buildMotifPreviewExamples({ resetRegistry: false });

    expect(examples).toHaveLength(4);
    expect(examples.every((example) => example.chemical?.nodes?.length >= 14)).toBe(true);
    expect(examples.every((example) => example.fingerprint?.features?.length > 80)).toBe(true);
    expect(chemistryTabSource).toMatch(/Chemical3DPreview/);
    expect(chemistryTabSource).toMatch(/buildMotifPreviewExamples/);
    expect(chemistryTabSource).toMatch(/import\.meta\.env\.DEV/);
    expect(chemistryTabSource).toMatch(/motif-dev-preview/);
  });
});
