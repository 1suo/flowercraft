import { describe, expect, it } from 'vitest';
import {
  buildMotifPreviewReport,
  formatMotifPreviewReport,
  previewMoleculeDefinitions,
} from '../../scripts/preview-chemical-motifs.mjs';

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
});
