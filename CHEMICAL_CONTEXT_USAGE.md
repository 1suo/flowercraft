# How to Use Chemical Context in FlowerRenderer

The chemical context is now stored in Pinia (`chemicalStore`) and can be accessed from any component.

## Import and Use

```js
import { useChemicalStore } from '../store/chemicalStore';

const chemicalStore = useChemicalStore();
```

## Available Properties

```js
// Array of Chemical objects
chemicalStore.contextMolecules

// Stats object with bars and colors
chemicalStore.contextStats
// Returns: { mols, mass, stab, react, energy, fluid, signal }
// Each has: { val, max, color }

// Environment settings
chemicalStore.environment.temperature
```

## Available Actions

```js
// Initialize with 4 random molecules
chemicalStore.initDefault()

// Add one molecule
chemicalStore.addMolecule(chemical)

// Add multiple molecules
chemicalStore.addMolecules([chem1, chem2])

// Remove molecule by index
chemicalStore.removeMolecule(idx)

// Clear all molecules
chemicalStore.clear()

// React random pair, returns result or null
const result = chemicalStore.reactRandomPair()
if (result) {
  // result.reactants: "H2O + CO2"
  // result.products: [Chemical, Chemical]
  // result.thermodynamics: { energyDelta, stabilityDelta, isExothermic, type }
}
```

## Example: Use in FlowerRenderer

```js
// Instead of generating random chemicals:
const chemicalStore = useChemicalStore();

// Get chemicals from context for flower
const chemicals = chemicalStore.contextMolecules;

// Use their properties
chemicals.forEach(chem => {
  const props = chem.deriveMolecularProperties();
  // props.stability, props.reactivity, props.fluidity, etc.
});

// Or get aggregated stats
const stats = chemicalStore.contextStats;
console.log('Average stability:', stats.stab.val);
console.log('Total mass:', stats.mass.val);
```

## The Store is Reactive

When you modify the store in ChemicalRenderer (add/remove/react), FlowerRenderer will automatically see the changes because it's the same Pinia store instance.

```js
// In FlowerRenderer, watch for changes:
watch(() => chemicalStore.contextMolecules, (newMolecules) => {
  console.log('Context updated!', newMolecules.length);
  // Update flower visualization
}, { deep: true });
```
