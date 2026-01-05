# Cell Interface Specification (Minimalist)

## Core Concept
The Cell is a container for **Metabolism** (Chemistry) and **Regulation** (Genotype).
- **Chemistry** provides the state.
- **Genotype** provides the transition rules.
- **Hypergraph** provides the topology.

---

## 1. State Properties
These are the ONLY properties needed to persist a cell.

| Property | Type | Description |
| :--- | :--- | :--- |
| `id` | `string` | Vertex ID. |
| `genotype` | `Genotype` | Immutable ruleset. |
| `chemicalContext` | `Map<string, {chem, amount}>` | The metabolic pool. |
| `age` | `number` | Ticks since creation. |

---

## 2. Derived State (The Interface)
computed on demand from `chemicalContext`.

### The Descriptor (`BigUint64`)
A bit-packed summary of the chemical state. Used by Genotype to decide *what to do* and by Physics/Renderer to decide *how it looks/moves*.

| Bytes | Meaning | Usage |
| :--- | :--- | :--- |
| 0 | **Mass/Size** | Physics (Inertia), Hypergraph (Growth threshold) |
| 1 | **Stiffness** | Physics (Spring constant) |
| 2 | **Reactivity** | Metabolism (Reaction potential) |
| 3 | **Energy** | Structure (Division fuel) |
| 4 | **Signal** | Neighbor communication |
| 5-7 | **Signature** | Visuals / Identity |

---

## 3. Methods (API)

### `update()`
The single entry point called by the orchestrator.
1.  **Absorb**: Take chemicals from environment (gated by Descriptor).
2.  **Signal**: Push chemicals to neighbors (gated by Descriptor).
3.  **Metabolize**:
    *   Get current `Descriptor`.
    *   Find active Genes (where `Gene.condition` matches `Descriptor`).
    *   Run `ChemVM` for those genes.
4.  **React**: Run internal stochastic reactions.

### `requestStructuralChange()`
*   Returns: `{ match: string, action: string } | null`
*   Logic: Checks if `Descriptor` meets structural thresholds (e.g., Energy > X).
*   Output: Parametric rules for the Hypergraph (e.g., "Divide").

### `divide(newId)`
*   Creates daughter cell with same Genotype.
*   Splits `chemicalContext` 50/50.
