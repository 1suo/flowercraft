import { describe, expect, it } from 'vitest';
import { renderVisualAstComposerHtml } from '../../src/dev/astComposerUi.js';
import { evalScalarOperator } from '../../src/flower/fieldOperators.js';
import { measureShellOpenness, measureSurfaceSeparation } from '../../src/flower/observableFields.js';
import {
  buildCoEvolvingWorkerPortfolio,
  calibrateProgramPreferencesOnProbes,
  evaluateExpressionProgram,
  finalizeExpressionProgram,
  generateRandomExpressionProgram,
  rescoreExpressionEvaluation,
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

  it('ignores 1-cell micro-pimples in persistence while counting multi-cell macro peaks', () => {
    // 100-vertex path graph where minPeakSupport = max(4, round(100 * 0.012)) = 4
    const V = 100;
    const offsets = new Int32Array(V + 1);
    const nbrs: number[] = [];
    for (let i = 0; i < V; i++) {
      offsets[i] = nbrs.length;
      if (i > 0) nbrs.push(i - 1);
      if (i + 1 < V) nbrs.push(i + 1);
    }
    offsets[V] = nbrs.length;

    // 1-cell pimples every 6 vertices (each local spike dies at size 1 < 4)
    const pimples = new Float32Array(V);
    for (let i = 0; i < V; i++) pimples[i] = i % 6 === 2 ? 1.0 : 0.0;

    // Two wide 12-cell macro mounds separated by a deep valley (each mound reaches size >= 10 before merging)
    const macroLobes = new Float32Array(V);
    for (let i = 10; i < 26; i++) macroLobes[i] = 1 - Math.abs(i - 18) / 10;
    for (let i = 60; i < 76; i++) macroLobes[i] = 1 - Math.abs(i - 68) / 10;

    const makeCtx = (f: Float32Array) => ({
      V,
      maxHop: 20,
      denseOffsets: offsets,
      denseNeighbors: Int32Array.from(nbrs),
      fields: { h: f },
      partitions: { branch: new Int32Array(V), band: new Int32Array(V), tissue: new Int32Array(V) },
    });
    const op = { kind: 'persistence', metric: 'prominent_peaks', expr: { op: 'field', name: 'h' } };
    expect(evalScalarOperator(op, makeCtx(pimples)).value).toBe(0);
    expect(evalScalarOperator(op, makeCtx(macroLobes)).value).toBeGreaterThan(0);
  });

  it('prefers conjunctive multi-clause satisfaction over single-clause violation and calibrates dead thresholds', () => {
    const prog = finalizeExpressionProgram({
      clauses: [
        { id: 'c1', weight: 1, operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'a' } }, preference: { mode: 'identity01' } },
        { id: 'c2', weight: 1, operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'b' } }, preference: { mode: 'identity01' } },
        { id: 'c3', weight: 1, operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'c' } }, preference: { mode: 'identity01' } },
      ],
    });
    const mkCtx = (a: number, b: number, c: number) => ({
      V: 40,
      maxHop: 10,
      fields: {
        a: new Float32Array(40).fill(a),
        b: new Float32Array(40).fill(b),
        c: new Float32Array(40).fill(c),
      },
      partitions: { branch: [], tissue: [] },
    });
    const balanced = evaluateExpressionProgram(prog, mkCtx(0.56, 0.56, 0.56)).objectiveScore;
    const violated = evaluateExpressionProgram(prog, mkCtx(0.0, 0.82, 0.96)).objectiveScore;
    expect(balanced).toBeGreaterThan(violated);

    // Dead unreachable threshold on c2 gets calibrated into active gradient range on probes
    const deadProg = finalizeExpressionProgram({
      clauses: [
        { id: 'c1', weight: 1, operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'a' } }, preference: { mode: 'maximize', floor: 0.1, ceiling: 0.8 } },
        { id: 'c2', weight: 1, operator: { kind: 'reduce', stat: 'mean', per: 'global', expr: { op: 'field', name: 'b' } }, preference: { mode: 'maximize', floor: 5.0, ceiling: 9.0 } },
      ],
    });
    const probes = [mkCtx(0.3, 0.04, 0), mkCtx(0.5, 0.08, 0), mkCtx(0.6, 0.12, 0), mkCtx(0.7, 0.18, 0)];
    const calibrated = calibrateProgramPreferencesOnProbes(deadProg, probes);
    const probeScores = probes.map(p => evaluateExpressionProgram(calibrated, p).clauseResults[1].score);
    expect(Math.max(...probeScores)).toBeGreaterThan(0.3);
    expect(Math.min(...probeScores)).toBeLessThan(0.8);

    // Generated ASTs never request uniform/bimodal distributions on sparse mitoticReadiness
    for (let s = 1; s <= 40; s++) {
      const g = generateRandomExpressionProgram(s);
      for (const cl of g.clauses) {
        if (cl.operator.kind === 'distribution_match' && cl.operator.shape !== 'heavy_tail') {
          expect(cl.operator.expr.name).not.toBe('mitoticReadiness');
        }
      }
    }
  });
});
