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
        name: name || `Context ${this.savedContexts.length + 1}`,
        molecules: molecules.map(m => ({
          notation: m.generateRationalNotation(0),
          descriptor: m.getDescriptor().toString(16),
          nodes: JSON.parse(JSON.stringify(m.nodes)),
          edges: JSON.parse(JSON.stringify(m.edges))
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
      return context.molecules.map((molData, i) => {
        const chem = new Chemical(`${contextId}_${i}`);
        chem.nodes = molData.nodes;
        chem.edges = molData.edges;
        chem.initTopology();
        return chem;
      });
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
      
      let totals = { mass: 0, stab: 0, react: 0, energy: 0, fluid: 0, signal: 0 };
      molecules.forEach(m => {
        const d = m.deriveMolecularProperties();
        totals.mass += d.size;
        totals.stab += d.stability;
        totals.react += d.reactivity;
        totals.energy += d.energyDensity;
        totals.fluid += d.fluidity;
        totals.signal += d.signalPotential;
      });
      
      const count = molecules.length;
      return {
        mols: count,
        mass: Math.round(totals.mass),
        stab: (totals.stab / count).toFixed(2),
        react: (totals.react / count).toFixed(2),
        energy: (totals.energy / count).toFixed(1),
        fluid: (totals.fluid / count).toFixed(2),
        signal: (totals.signal / count).toFixed(2)
      };
    }
  }
});
