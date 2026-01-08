import { defineStore } from 'pinia';
import { Chemical } from '../flower/chemical.js';

export const useChemicalStore = defineStore('chemical', {
  state: () => ({
    contextMolecules: [],
    environment: {
      temperature: 298
    }
  }),
  
  getters: {
    moleculeCount: (state) => state.contextMolecules.length,
    
    contextStats: (state) => {
      if (state.contextMolecules.length === 0) {
        return {
          mols: { val: 0, max: 10, color: 'primary' },
          mass: { val: 0, max: 100, color: 'primary' },
          stab: { val: 0, max: 1, color: 'green' },
          react: { val: 0, max: 1, color: 'red' },
          energy: { val: 0, max: 100, color: 'yellow' },
          fluid: { val: 0, max: 1, color: 'blue' },
          signal: { val: 0, max: 1, color: 'purple' }
        };
      }
      
      const count = state.contextMolecules.length;
      const totals = { mass: 0, stab: 0, react: 0, energy: 0, fluid: 0, signal: 0 };
      
      state.contextMolecules.forEach(m => {
        const d = m.deriveMolecularProperties();
        totals.mass += d.size;
        totals.stab += d.stability;
        totals.react += d.reactivity;
        totals.energy += d.energyDensity;
        totals.fluid += d.fluidity;
        totals.signal += d.signalPotential;
      });
      
      return {
        mols: { val: count, max: 20, color: 'primary' },
        mass: { val: Math.round(totals.mass), max: 200, color: 'primary' },
        stab: { val: totals.stab / count, max: 1, color: 'green' },
        react: { val: totals.react / count, max: 1, color: 'red' },
        energy: { val: totals.energy / count, max: 100, color: 'yellow' },
        fluid: { val: totals.fluid / count, max: 1, color: 'blue' },
        signal: { val: totals.signal / count, max: 1, color: 'purple' }
      };
    }
  },
  
  actions: {
    initDefault() {
      if (this.contextMolecules.length === 0) {
        for (let i = 0; i < 4; i++) {
          const c = new Chemical(`init_${i}`);
          c.generateRandom(Math.floor(4 + Math.random() * 4));
          this.contextMolecules.push(c);
        }
      }
    },
    
    addMolecule(chemical) {
      this.contextMolecules.push(chemical);
    },
    
    addMolecules(chemicals) {
      this.contextMolecules.push(...chemicals);
    },
    
    removeMolecule(index) {
      this.contextMolecules.splice(index, 1);
    },
    
    clear() {
      this.contextMolecules = [];
    },
    
    reactRandomPair() {
      if (this.contextMolecules.length < 2) return null;
      
      const i = Math.floor(Math.random() * this.contextMolecules.length);
      const j = (i + 1) % this.contextMolecules.length;
      const molA = this.contextMolecules[i];
      const molB = this.contextMolecules[j];
      
      const posMap = new Map();
      molA.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
      molB.nodes.forEach(n => posMap.set(n.atomId, { x: n.x, y: n.y, z: n.z }));
      
      const result = molA.reactWith(molB, { temperature: this.environment.temperature });
      
      if (result.thermodynamics) {
        const toRemove = [i, j].sort((a, b) => b - a);
        toRemove.forEach(idx => this.contextMolecules.splice(idx, 1));
        
        const allProducts = [];
        result.products.forEach(p => {
          p.nodes.forEach(n => {
            const saved = posMap.get(n.atomId);
            if (saved) {
              n.x = saved.x;
              n.y = saved.y;
              n.z = saved.z;
            }
          });
          allProducts.push(...p.splitIntoFragments());
        });
        
        this.contextMolecules.push(...allProducts);
        
        return {
          type: result.thermodynamics.type,
          reactants: `${molA.generateRationalNotation(0)} + ${molB.generateRationalNotation(0)}`,
          products: allProducts,
          thermodynamics: result.thermodynamics
        };
      }
      
      return null;
    }
  }
});
