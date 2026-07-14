import { defineStore } from 'pinia';
import { Chemical } from '../flower/chemical.js';

export const useChemicalStore = defineStore('chemical', {
  state: () => ({
    savedContexts: [], // Array of saved chemical contexts
    currentContextId: null
  }),
  
  getters: {
    currentContext: (state) => {
      return state.savedContexts.find(c => c.id === state.currentContextId);
    },
    
    allContexts: (state) => state.savedContexts
  },
  
  actions: {
    saveContext(name, molecules) {
      const context = {
        id: `ctx_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        scope: 'session',
        name: name || `Context ${this.savedContexts.length + 1}`,
        molecules: molecules.map(m => ({
          ...m.serialize(),
          descriptor: m.getDescriptor().toString(16),
        })),
        createdAt: Date.now(),
        stats: this._calculateStats(molecules)
      };
      
      this.savedContexts.push(context);
      return context.id;
    },
    
    loadContext(contextId) {
      const context = this.savedContexts.find(c => c.id === contextId);
      if (!context) return null;
      
      // Reconstruct Chemical objects
      return context.molecules.map((molData, i) => Chemical.fromSerialized({
        ...molData,
        id: molData.id || `${contextId}_${i}`,
      }));
    },
    
    deleteContext(contextId) {
      const idx = this.savedContexts.findIndex(c => c.id === contextId);
      if (idx !== -1) {
        this.savedContexts.splice(idx, 1);
        if (this.currentContextId === contextId) {
          this.currentContextId = null;
        }
      }
    },
    
    setCurrentContext(contextId) {
      this.currentContextId = contextId;
    },
    
    _calculateStats(molecules) {
      if (molecules.length === 0) return null;
      
      let totals = { mass: 0, persist: 0, react: 0, energy: 0, mobility: 0, field: 0, motif: 0 };
      molecules.forEach(m => {
        const d = m.getFormalSummary?.();
        if (d) {
          totals.mass += d.mass;
          totals.persist += d.persistence;
          totals.react += d.reactivity;
          totals.energy += d.energy;
          totals.mobility += d.mobility;
          totals.field += d.field;
          totals.motif += d.motifEntropy;
          return;
        }
        const legacy = m.deriveMolecularProperties();
        totals.mass += legacy.size;
        totals.persist += legacy.stability;
        totals.react += legacy.reactivity;
        totals.energy += legacy.energyDensity;
        totals.mobility += legacy.fluidity;
        totals.field += legacy.signalPotential;
      });
      
      const count = molecules.length;
      return {
        mols: count,
        mass: (totals.mass / count).toFixed(2),
        persist: (totals.persist / count).toFixed(2),
        react: (totals.react / count).toFixed(2),
        energy: (totals.energy / count).toFixed(2),
        mobility: (totals.mobility / count).toFixed(2),
        field: (totals.field / count).toFixed(2),
        motif: (totals.motif / count).toFixed(2)
      };
    }
  }
});
