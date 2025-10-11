Integrate chemical.js into cell lifecycle. It will change architecture and processes. Initial cell in a flower need to have starting chemicals set, defined in config for now. 

### High-Level Architecture
- Genotype Transcription: instead of genevm, ChemVM.js opcodes deterministically build/modify Chemicals from cell's existing Chemicals (no new atoms; reuse via slotsFree/combine). 
- Cell Layer: Cell holds Chemicals, has it's state and actions set. State includes age, size, color, neighbors, need to be expandable. Actions are mostly encoded and triggered by computed chemical state, which is average and emergent from Cell's chemicals; can be triggered by signals from other cells.
- Chemical Layer: Derive props (connectivity/resonance/polarity); props trigger emergent actions (high unsat slots → seek combine with matching EN graphs) on Cell's run chemistry method. Also can trigger Cell's actions like SignalToNeighbors(chem, params)
- Mesh Layer: Hypergraph; rewrite from aggregate chem connectivity. Triggered from Cell after it's chemical context params computation, and encoded by it procedurally.

### Low-Level Core Processes/Actions
- Initialization: Soup with basic graphs (e.g., linear chains for fluidity).
- Tick Cycle (Cell.update()):
- React: Pairs with enDiff < polarity thresh and slotsFree >0 → reactWith, updating topology.
- Chem actions: High resonance (cycle-derived) → stabilize aggregate (raise reaction thresh); high connectivity (adj size) → bind fragments for carry.
- Aggregate: If sum resonance > thresh, divide (split cell graphs by low bondEnergy edges, create new vertex with half graphs).
- Chemical Actions (prop-based, deterministic):
- High fluidity (low bondEnergy, chain topology): Bind low-resonance fragments via slotsFree.
- Polarity imbalance: Adjust aggregate thresh for reactions.
- Topology: Cycles → persist graph; hubs → enable multi-bind.
- Cell Actions (from avg props):
- Division: Sum resonance + valence sat > thresh → proceduralRule with "1010" (cycle-based action).
- Color: Derive from avg bondEnergy (high → bright, low → dark).

### GeneVM Opcodes (registers: R=prop thresh, X=graph idx, C=chem ref)
- READ_PROP: X=prop idx (resonance=0, polarity=1); to R.
- FIND_BY_PROP: R=min thresh, X=prop; ref to C if match.
- STORE_REF: Found to C.
- COMBINE_GRAPHS: Merge C with X-ref if slotsFree >0 and bondEnergy >R.
- FRAGMENT_GRAPH: Split C at low bondEnergy (X=edge thresh); new graphs from fragments.
- DUPLICATE_TOPOLOGY: Copy C structure if resonance >R; fill slots from existing fragments.
- ADD_EDGE: In C, nodes from X/R if slotsFree allow.
- REMOVE_EDGE: In C, edge from X.
- MODIFY_NODE_PROP: Adjust node valence/EN in C from R (emergent shift via topology balance, not creation; e.g., delocalize charge across adj).
- SET_NEXT_PARAM: Set R as thresh for next opcode.
