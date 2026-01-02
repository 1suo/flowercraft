# Cell Lifecycle in Flowercraft

## Mermaid Diagram

```mermaid
graph TB
    Start([Cell Created]) --> Init[Initialize Cell State]
    Init --> ChemPool[chemicalContext: ~100 random chemicals]
    Init --> Metrics[metrics: age=0, size=0.1, organ=null]
    Init --> Epigenetics[epigenetics: methylation, pH=8.0]
    
    ChemPool --> Growth[Growth Loop: Flower.grow]
    
    Growth --> Phase1[Phase 1: Absorption]
    Phase1 --> AbsorbExt[absorbChemicals from environment]
    AbsorbExt --> AbsorbCalc[amount × permeability × rate]
    
    AbsorbCalc --> Phase2[Phase 2: Signaling - 1/3 cells per frame]
    Phase2 --> Signal[signalNeighbors]
    Signal --> Diffuse[Transfer high signalStrength chemicals]
    Diffuse --> DiffuseCalc[amount × diffusibility × 0.1 / neighbors]
    
    DiffuseCalc --> Phase3[Phase 3: Update - same 1/3 cells]
    Phase3 --> Update[cell.update]
    
    Update --> AgeInc[age++]
    AgeInc --> ChemVM[ChemVM: execute gene sequence]
    ChemVM --> SizeGrow[size += totalChemicals × 0.01]
    
    SizeGrow --> CheckDivide{shouldDivide?}
    CheckDivide -->|No| CheckDeath{size=0 OR genes exhausted?}
    CheckDivide -->|Yes| Divide[divide]
    
    Divide --> SplitSize[parent.size /= 2]
    SplitSize --> SplitChem[Split chemicals 50/50]
    SplitChem --> CreateDaughter[Create daughter cell]
    CreateDaughter --> IncGene[daughter.activeGeneIndex++]
    IncGene --> ModGraph[modifyGraph: applyProceduralRule]
    ModGraph --> HyperRewrite[Hypergraph adds new vertex & edge]
    HyperRewrite --> Growth
    
    CheckDeath -->|No| NextTick[Wait for next grow call]
    CheckDeath -->|Yes| Apoptosis[Apoptosis]
    Apoptosis --> Death([Cell Dies])
    
    NextTick --> Growth

    style Start fill:#90EE90
    style Death fill:#FF6B6B
    style Divide fill:#FFD700
    style Update fill:#87CEEB
```

## Text Description

### Cell Initialization
1. **Created** with: id, genotype, position, environment, modifyGraph callback
2. **chemicalContext**: Map of ~100 random Chemical objects (2-5 atoms each) with random amounts
3. **metrics**: age=0, size=0.1, organ=null, growthStage=0
4. **epigenetics**: chromatinState, methylation, pH=8.0
5. **activeGeneIndex**: tracks which gene in genotype is active

### Growth Loop (called by Flower.grow())

#### **Phase 1: Absorption** (ALL cells, every tick)
- `absorbChemicals(environment, rate=0.1)`
- For each external chemical:
  - `amountToAbsorb = externalAmount × permeability × rate`
  - Add to cell's chemicalContext or update existing
  - Deduct from environment

#### **Phase 2: Signaling** (1/3 of cells per tick - batched for performance)
- `signalNeighbors(neighbors)`
- For each chemical with `signalStrength > 0.5`:
  - `amountToTransfer = amount × diffusibility × 0.1`
  - Split equally among all neighbors
  - Neighbors absorb via `absorbChemicals(transferMap, 1.0)`

#### **Phase 3: Update** (same 1/3 of cells)
- `cell.update()`:
  1. **Age**: `age++`
  2. **ChemVM**: Execute current gene sequence (currently commented out)
  3. **Size Growth**: `size += totalChemicalAmount × 0.01`
  4. **Division Check**: `shouldDivide()`
     - Condition: `totalAmount > 1.5 && 0.4 < avgReactivity < 0.7`
     - If true: call `divide()`
  5. **Apoptosis Check**: `size === 0 || activeGeneIndex >= genes.length`

### Division Process
1. **Parent**:
   - `size /= 2`
   - `activeGeneIndex++`
   - Split all chemicals 50/50
2. **Daughter**:
   - New Cell with `activeGeneIndex = parent.index + 1`
   - Receives 50% of each chemical
   - Copies epigenetics state
3. **Graph Update**:
   - `modifyGraph({ type: 'applyProceduralRule', args: { id, match, action } })`
   - Hypergraph adds new vertex and edge
   - Physics simulation creates new node/link

### Apoptosis
- Triggered when: `size === 0` OR `activeGeneIndex >= genotype.genes.length`
- Sets `size = 0` and `activeGeneIndex = max`
- Cell stops participating in simulation

### Key Chemical Interactions
- **Permeability**: How easily cell absorbs from environment
- **Diffusibility**: How readily chemical spreads to neighbors
- **SignalStrength**: Whether chemical acts as signaling molecule (>0.5)
- **Reactivity, Polarity, pH, Stability**: Affect cell color and division decisions

### Performance Optimization
- **Batching**: Only 1/3 of cells update signaling/metabolism per tick
- **Caching**: Aggregate chemical properties cached per age tick
- **Absorption**: Always happens (cheap), but signaling/update are batched
