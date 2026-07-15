import { describe, expect, it } from 'vitest';
import {
  buildMotifPreviewExamples,
  buildMotifPreviewReport,
  formatMotifPreviewReport,
  previewMoleculeDefinitions,
} from '../../scripts/preview-chemical-motifs.mjs';
import chemicalRendererSource from '../../src/components/ChemicalRenderer.vue?raw';
import chemical3dPreviewSource from '../../src/components/lab/Chemical3DPreview.vue?raw';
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

  it('keeps motif inspection inside the existing Chemistry renderer', () => {
    const examples = buildMotifPreviewExamples({ resetRegistry: false });

    expect(examples).toHaveLength(4);
    expect(examples.every((example) => example.chemical?.nodes?.length >= 14)).toBe(true);
    expect(examples.every((example) => example.fingerprint?.features?.length > 80)).toBe(true);
    expect(chemicalRendererSource).toMatch(/Motifs: \{\{ motifDisplayMode \? 'On' : 'Off' \}\}/);
    expect(chemicalRendererSource).toMatch(/'Builder', 'Registry', 'Logs'/);
    expect(chemicalRendererSource).not.toMatch(/'Builder', 'Registry', 'Motifs', 'Logs'/);
    expect(chemicalRendererSource).toMatch(/class="motif-inspector fc-surface"/);
    expect(chemicalRendererSource).toMatch(/chemicalContextPreviewCells/);
    expect(chemicalRendererSource).toMatch(/motifPreviewCells/);
    expect(chemicalRendererSource).toMatch(/selectedMotifMolecule/);
    expect(chemicalRendererSource).toMatch(/Same source preview map as Lab context dropdown/);
    expect(chemicalRendererSource).toMatch(/buildChemicalMotifFingerprint/);
    expect(chemicalRendererSource).toMatch(/cloneChemicalForMotif/);
    expect(chemicalRendererSource).toMatch(/toRaw/);
    expect(chemicalRendererSource).toMatch(/motifSnapshot = ref\(null\)/);
    expect(chemicalRendererSource).toMatch(/refreshMotifSnapshot/);
    expect(chemicalRendererSource).toMatch(/selectedMotifScope/);
    expect(chemicalRendererSource).not.toMatch(/const motifFingerprint = computed/);
    expect(chemistryTabSource).not.toMatch(/motif-dev-preview|buildMotifPreviewExamples|Chemical3DPreview/);
  });

  it('does not mutate molecule props while rendering motif preview coordinates', () => {
    expect(chemical3dPreviewSource).toMatch(/function nodePosition/);
    expect(chemical3dPreviewSource).not.toMatch(/n\.x = Math\.cos/);
    expect(chemical3dPreviewSource).not.toMatch(/n\.y = Math\.sin/);
    expect(chemical3dPreviewSource).not.toMatch(/n\.z = \(\(i % 2\)/);
  });
});
