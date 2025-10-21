### Comprehensive Emergent Molecular Properties List

Evaluated file's 10 properties: All natural (graph/8-bit based), emergent (drive reactivity/stability without arbitrary rules). Kept 8 nice ones (dropped charge/stability index as less emergent), added 5 new artificial ones (e.g., linkage variance for topology flow). Properties drive behaviors naturally (e.g., high unsaturation enables bonds, cycles stabilize). Cell context as procedural aggregates: e.g., linkage ratio = mean valence sat; density imbalance = variance of connectivity metrics.

1. **Valence Satisfaction**
   - Definition: Fraction of fulfilled atom bonding capacity.
   - Computation: `nodes.reduce((sum, n) => sum + (Chemical.extractValence(n.type) === Chemical.getUsedValence(n, edges) ? 1 : 0), 0) / nodes.length;`
   - Use: Low values enable reactions by exposing open slots.

2. **Bond Distribution**
   - Definition: Spread of bond orders.
   - Computation: `variance = edges.reduce((sum, e) => sum + (e[2] - avgBondType) ** 2, 0) / edges.length;`
   - Use: High variance weakens graphs, facilitating fragmentation.

3. **Molecular Connectivity**
   - Definition: Topology class (chain/ring/branch count).
   - Computation: `{chains: _approxMainChain().length, cycles: _cyclesJohnson().length, branches: nodes.filter(i => topo.get(i)?.adj.size > 2).length};`
   - Use: Rings stabilize, branches enable multi-interactions.

4. **Polarity Distribution**
   - Definition: EN imbalance variance.
   - Computation: `variance = nodes.reduce((sum, n) => sum + (Chemical.extractEN(n.type) - meanEN) ** 2, 0) / nodes.length;`
   - Use: High variance directs reactions to imbalance sites.

5. **Reactive Sites**
   - Definition: Open slots near high EN nodes.
   - Computation: `nodes.filter((n, i) => Chemical.getUnsaturatedSlots(n, edges) > 0 && topo.get(i)?.adj.some(j => Chemical.extractEN(nodes[j].type) > meanEN)).length;`
   - Use: Sites initiate bonds, driving assembly.

6. **Resonance Potential**
   - Definition: Multi-path bond sharing.
   - Computation: `_cyclesJohnson().length * edges.reduce((sum, e) => sum + (e[2] > 1 ? 1 : 0), 0) / edges.length;`
   - Use: High potential buffers energy, reducing breaks.

7. **Molecular Size & Shape**
   - Definition: Scale and form metrics.
   - Computation: `{size: nodes.length, shape: Math.max(...nodes.map(i => _bfsPathLength(i, 0))) / nodes.length};`
   - Use: Large size promotes aggregation.

8. **Bond Energy Sum**
   - Definition: Total bond strength.
   - Computation: `edges.reduce((sum, [a, b, t]) => sum + Chemical.bondEnergy(nodes[a], nodes[b], t), 0);`
   - Use: High sum sustains graphs under strain.

Added New Artificial Properties (graph-derived, emergent drivers):

9. **Linkage Variance**
   - Definition: Bond order variation.
   - Computation: `variance = edges.reduce((sum, e) => sum + (e[2] - meanBondOrder) ** 2, 0) / edges.length;`
   - Use: High variance enables flexible reconfigurations.

10. **Density Imbalance**
   - Definition: Adj size variance.
   - Computation: `variance = nodes.reduce((sum, _, i) => sum + (topo.get(i)?.adj.size - meanAdj) ** 2, 0) / nodes.length;`
   - Use: Imbalance creates hubs for localized reactions.

11. **Path Equilibrium**
   - Definition: Balance of path lengths.
   - Computation: `variance = nodes.reduce((sum, i) => sum + (_bfsPathLength(i, 0) - meanPath) ** 2, 0) / nodes.length;`
   - Use: Low equilibrium promotes uniform growth.

12. **Motif Ratio**
   - Definition: Cycle to chain proportion.
   - Computation: `_cyclesJohnson().length / _approxMainChain().length;`
   - Use: High ratio stabilizes, low enables extension.

13. **Energy Flow**
   - Definition: BondEnergy along paths.
   - Computation: `_approxMainChain().reduce((sum, i) => sum + Chemical.bondEnergy(nodes[i], nodes[i+1], edges.find(e => e[0] === i && e[1] === i+1)?.[2] || 0), 0) / path.length;`
   - Use: High flow directs energy transfer in gradients.

**Cell Context Aggregates** (procedural notations):
- Linkage Ratio: Mean valence sat (fulfilled/open slots proportion).
- Density Imbalance: Variance of connectivity metrics (adj size std dev).
- Flux Balance: Proportion of high/low energy bonds (sum > mean / sum < mean).
- Equilibrium Proportion: Fraction of balanced nodes (valence = degree).
- Computation: Weighted by node count, e.g., `ratio = sum(chem.prop * nodes) / total_nodes`.

These properties naturally drive behaviors: e.g., high linkage variance enables dynamic bonds for growth; cell aggregates (ratios, imbalances) trigger actions like division when imbalance > threshold, emerging from total context.
