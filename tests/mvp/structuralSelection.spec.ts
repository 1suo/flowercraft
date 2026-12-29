import { describe, expect, it } from 'vitest';
import { renderVisualAstComposerHtml } from '../../src/dev/astComposerUi.js';
import { measureShellOpenness, measureSurfaceSeparation } from '../../src/flower/observableFields.js';
import {
  buildCoEvolvingWorkerPortfolio, evaluateExpressionProgram, finalizeExpressionProgram, rescoreExpressionEvaluation,
} from '../../src/flower/selectionExpressions.js';

describe('Structural selection', () => {
  it('distinguishes a congested core with a long tail from distributed growth', () => {
    const core = [1, 6, 12, 180, ...Array(10).fill(1)];
    const distributed = [1, 6, 12, ...Array(10).fill(18), 10];
    expect(measureShellOpenness(core)).toBeLessThan(measureShellOpenness(distributed));
  });

  it('counts contacts across disconnected sheets independent of scale, ignoring direct edges', () => {
    const separation = (gap: number, scale = 1) => measureSurfaceSeparation({
      px: [0, scale, 0, scale], py: [0, 0, gap * scale, gap * scale], pz: [0, 0, 0, 0],
      _idToIdx: [0, 1, 2, 3],
    }, [0, 1, 2, 3], [0, 1, 2, 3, 4], [1, 0, 3, 2]);
    expect(separation(1)).toBe(1);
    expect(separation(0.1)).toBe(0);
    expect(separation(0.1, 10)).toBe(0);
    expect(measureSurfaceSeparation({
      px: [0, 0.01, 1, 2], py: [0, 0, 0, 0], pz: [0, 0, 0, 0], _idToIdx: [0, 1, 2, 3],
    }, [0, 1, 2, 3], [0, 1, 3, 5, 6], [1, 0, 2, 1, 3, 2])).toBe(1);
  });

  it('keeps the penalty soft, optional and stable across archive refreshes', () => {
    const evaluation = { objectiveScore: 0.8, signatureVector: [0], organizationScore: 0.25 };
    const program = finalizeExpressionProgram({ organizationWeight: 0.8, clauses: [] });
    expect(program.needsExtrinsic).toBe(true);
    const scored = rescoreExpressionEvaluation(program, evaluation);
    expect(scored.score).toBe(0.32);
    expect(rescoreExpressionEvaluation(program, scored, [[1]]).score).toBe(0.32);
    expect(rescoreExpressionEvaluation({}, scored).score).toBe(0.8);
    expect(rescoreExpressionEvaluation(program, { ...evaluation, organizationScore: 0 }).score).toBe(0.16);
  });

  it('retains independent graph and pose signals in the Studio and scorer', () => {
    const program = finalizeExpressionProgram({ organizationWeight: 0.8, clauses: [] });
    const evaluate = (shellOpenness: number, surfaceSeparation: number) =>
      evaluateExpressionProgram(program, {
        V: 60, maxHop: 8, fields: {}, partitions: { branch: [], tissue: [] }, shellOpenness, surfaceSeparation,
      });
    const folded = evaluate(1, 0);
    expect(folded.organizationFactor).toBeGreaterThan(evaluate(0, 0).organizationFactor);
    expect(folded.organizationFactor).toBeLessThan(evaluate(1, 1).organizationFactor);
    expect(renderVisualAstComposerHtml(program, folded)).toContain('Open 1.00 · Separated 0.00 · ×0.72');
  });

  it('reserves controls and free exploration alongside organized novelty workers', () => {
    const programs = buildCoEvolvingWorkerPortfolio({
      workerCount: 12, controlCount: 3, organizationWeights: [...Array(10).fill(0.8), 0, 0],
    });
    expect(programs.slice(0, 3)).toEqual([null, null, null]);
    expect(programs.slice(3, 10).every(p => p.organizationWeight === 0.8)).toBe(true);
    expect(programs.slice(8, 10).every(p => p.strategy === 'novelty-search')).toBe(true);
    expect(programs.slice(10).every(p => p.organizationWeight === 0)).toBe(true);
  });
});
