import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import chemicalRendererSource from '../../src/components/ChemicalRenderer.vue?raw';
import { Chemical } from '../../src/flower/chemical.js';
import { useChemicalStore } from '../../src/store/chemicalStore.js';

describe('session chemical-context state', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('records and restores complete session-scoped molecule graphs', () => {
    const store = useChemicalStore();
    const chemical = new Chemical('session-fixture');
    chemical.generateRandom(4);

    const contextId = store.saveContext('Session fixture', [chemical]);
    const context = store.allContexts.find((candidate) => candidate.id === contextId);

    expect(context).toMatchObject({ name: 'Session fixture', scope: 'session' });
    expect(context?.stats).toHaveProperty('persist');
    expect(context?.stats).not.toHaveProperty('stab');
    expect(store.loadContext(contextId)).toHaveLength(1);
  });

  it('labels volatile context state and renders the emitted persistence statistic', () => {
    expect(chemicalRendererSource).toMatch(/Session Chemical Contexts/);
    expect(chemicalRendererSource).toMatch(/No session contexts/);
    expect(chemicalRendererSource).toMatch(/available until this app session ends/);
    expect(chemicalRendererSource).toMatch(/Persist: \{\{ ctx\.stats\.persist \}\}/);
    expect(chemicalRendererSource).not.toMatch(/ctx\.stats\.stab|No saved contexts/);
  });
});
