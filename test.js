// === VM + Grammar Config =====================================================
export const config = {
  vm: {
    base: 2,
    maxLoops: 16,

    // Registers are fully data-driven: init + kind (helps debugging/invariants)
    registers: {
      R: { init: 0.0, kind: "float01" },
      X: { init: 0,   kind: "int"     },
      F: { init: false, kind: "flag"  },
      P: { init: 0,   kind: "ip"      },   // instruction pointer
      L: { init: 0,   kind: "int"     },   // loop depth / scratch
    },

    // Encoding for "opcode + (optional) register operand"
    encoding: {
      operandPrefix: "GT",                   // 1 pair
      regCodeMap: {                          // 1 pair after GT
        R: "AA",
        X: "AC",
        F: "AG",
        P: "AT",
        L: "CA",
      },
      // Reverse map derived at runtime
    },

    // Instruction table (ISA): all semantics are pure functions (vm, reg?)
    // If an instruction needs a register operand, set needsReg: true.
    instructions: [
      // ---- Register & arithmetic ops (no operand) ----
      { code: "AA", name: "MOV_X_to_R_scaled", needsReg: false, exec: (vm) => {
          vm.R = Math.abs(vm.X % 10) / 10.0; // [0..0.9]
        } },
      { code: "AT", name: "MOV_R_to_X_int", needsReg: false, exec: (vm) => {
          vm.X = Math.floor(vm.R * 10); // [0..10]
        } },
      { code: "AG", name: "R_add_scaledX", needsReg: false, exec: (vm) => {
          vm.R = Math.min(1.0, vm.R + Math.abs(vm.X % 10)/10.0);
        } },
      { code: "AC", name: "R_sub_scaledX", needsReg: false, exec: (vm) => {
          vm.R = Math.max(0.0, vm.R - Math.abs(vm.X % 10)/10.0);
        } },

      { code: "TG", name: "X_inc", needsReg: false, exec: (vm) => { vm.X += 1; } },
      { code: "TC", name: "R_inc01", needsReg: false, exec: (vm) => { vm.R = Math.min(1.0, vm.R + 0.1); } },
      { code: "TA", name: "R_dec01", needsReg: false, exec: (vm) => { vm.R = Math.max(0.0, vm.R - 0.1); } },

      // ---- Compare / flag ----
      { code: "TT", name: "CMP_R_lt_X", needsReg: false, exec: (vm) => { vm.F = vm.R < vm.X; } },

      // ---- Control flow (no operand, use VM state) ----
      { code: "CC", name: "JUMP_FWD_by_X", needsReg: false, exec: (vm, _, host) => {
          if (vm.L < host.maxLoops) { vm.P = (vm.P + vm.X * host.base) % host.seqLen; vm.L++; }
        } },
      { code: "CA", name: "CJUMP_FWD_if_F_by_X", needsReg: false, exec: (vm, _, host) => {
          if (vm.F && vm.L < host.maxLoops) { vm.P = (vm.P + vm.X * host.base) % host.seqLen; vm.L++; }
          vm.F = false;
        } },
      { code: "CT", name: "JUMP_BACK_by_X", needsReg: false, exec: (vm, _, host) => {
          if (vm.L < host.maxLoops) {
            vm.P = (vm.P - vm.X * host.base + host.seqLen) % host.seqLen; vm.L++;
          }
        } },
      { code: "CG", name: "JUMP_to_X", needsReg: false, exec: (vm, _, host) => {
          if (vm.L < host.maxLoops) { vm.P = (vm.X * host.base) % host.seqLen; vm.L++; }
        } },

      // ---- System / misc ----
      { code: "GC", name: "ReadChemMetric_into_R", needsReg: true, exec: (vm, r, host) => {
          // read a metric from soup/chemistry into R depending on operand register r
          // Example: r picks which metric to read on active chemical
          vm.R = host.api.chem.readMetric(r, vm);
        } },
      { code: "GT", name: "ZERO_RX", needsReg: false, exec: (vm) => { vm.R = 0.0; vm.X = 0; } },

      // ---- Actions (these are where chemistry & mesh happen) ----
      { code: "GG", name: "HypergraphAction", needsReg: true, exec: (vm, r, host) => {
          // Use 'r' to choose a hypergraph action variant or target
          host.api.mesh.applyHypergraphRule(vm, r);
        } },
      { code: "GA", name: "ChemicalAction", needsReg: true, exec: (vm, r, host) => {
          // Use 'r' to choose chemical op family and parameters based on VM state
          host.api.chem.applyChemicalOpcode(vm, r);
        } },
    ],
  },

  pcfg: {
    blockWeights: { accumulate: 0.35, branch: 0.25, loop: 0.20, toggle: 0.20 },
    accumulateAdjustGeomP: 0.3, // P(stop), geometric on k>=1
    branchHasControlP: 0.7,
    branchHasActionP: 0.4,
    loopHasActionP: 0.5,
    toggleHasEvaluateP: 0.6,
    toggleHasActionP: 0.4,
    evaluateAdjustCount: [1, 2, 3], // sampled uniformly
  },
};

// === Utility =================================================================

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickWeighted(obj) {
  // obj: {key: weight, ...}
  const entries = Object.entries(obj);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [k, w] of entries) {
    if ((r -= w) <= 0) return k;
  }
  return entries[entries.length - 1][0];
}

function encodeRegisterTok(reg) {
  const { operandPrefix } = config.vm.opcodes;
  const code = config.vm.regCodeMap[reg];
  return [operandPrefix, code]; // two pairs
}

function encodeOpWithReg(opcode, reg) {
  // returns an array of pairs: [opcode, "GT", "<code>"]
  return [opcode, ...encodeRegisterTok(reg)];
}

function randomRegister() {
  return pickRandom(config.vm.registers);
}

function randGeomK_ge1(pStop) {
  // geometric with support {1,2,3,...}, P(K=k) = (1-p)^(k-1) * p
  let k = 1;
  while (Math.random() > pStop) k++;
  return k;
}

// === Cost model ===============================================================
// Pairs per construct:
const COST = {
  SetupR: 3, AdjustR: 3, ControlR: 3, ActionR: 3, Compare: 1,
};

// Minimal cost of a final action (we always end with one)
const FINAL_ACTION_COST = COST.ActionR;

// === Block constructors (cost-aware) =========================================

function makeAccumulate(pairsLeft) {
  // <SetupOrAdjustR> <AdjustSeqR(k>=1)> <ActionR>
  // minimal cost = 3 + 3 + 3 = 9 pairs
  if (pairsLeft < 9) return null;

  const { setup, adjust, action } = config.vm.opcodes;
  const pStop = config.pcfg.accumulateAdjustGeomP;

  const seq = [];

  // SetupOrAdjustR
  const firstIsSetup = Math.random() < 0.5;
  const firstOp = firstIsSetup ? pickRandom(setup) : pickRandom(adjust);
  const firstReg = randomRegister();
  seq.push(...encodeOpWithReg(firstOp, firstReg));
  let cost = COST.SetupR;

  // AdjustSeqR(k)
  let k = randGeomK_ge1(pStop);
  // clamp k so we can still fit an ActionR (3)
  // current cost: 3; each adjust adds 3
  while (cost + k * COST.AdjustR + COST.ActionR > pairsLeft) k--;
  if (k < 1) k = 1;

  for (let i = 0; i < k; i++) {
    const adjOp = pickRandom(adjust);
    seq.push(...encodeOpWithReg(adjOp, randomRegister()));
    cost += COST.AdjustR;
  }

  // ActionR
  const actOp = pickRandom(action);
  seq.push(...encodeOpWithReg(actOp, randomRegister()));
  cost += COST.ActionR;

  return { seq, cost };
}

function makeBranch(pairsLeft) {
  // <SetupOrAdjustR> <Compare> <ControlR>? <ActionR>?
  // min cost = 3 + 1 = 4; max cost = 3 + 1 + 3 + 3 = 10
  if (pairsLeft < 4) return null;
  const { setup, adjust, control, action, compare } = config.vm.opcodes;
  const { branchHasControlP, branchHasActionP } = config.pcfg;
  let seq = [];
  let cost = 0;

  const firstIsSetup = Math.random() < 0.5;
  const firstOp = firstIsSetup ? pickRandom(setup) : pickRandom(adjust);
  seq.push(...encodeOpWithReg(firstOp, randomRegister()));
  cost += COST.SetupR;

  // Compare
  seq.push(pickRandom(compare));
  cost += COST.Compare;

  // Optional ControlR (if fits)
  const wantCtrl = Math.random() < branchHasControlP;
  if (wantCtrl && cost + COST.ControlR <= pairsLeft) {
    seq.push(...encodeOpWithReg(pickRandom(control), randomRegister()));
    cost += COST.ControlR;
  }

  // Optional ActionR (if fits)
  const wantAct = Math.random() < branchHasActionP;
  if (wantAct && cost + COST.ActionR <= pairsLeft) {
    seq.push(...encodeOpWithReg(pickRandom(action), randomRegister()));
    cost += COST.ActionR;
  }

  return { seq, cost };
}

function makeLoop(pairsLeft) {
  // <SetupR> <AdjustR> <Compare> <ControlR> <ActionR>?
  // min cost = 3+3+1+3=10; max=13
  if (pairsLeft < 10) return null;
  const { setup, adjust, control, action, compare } = config.vm.opcodes;
  const { loopHasActionP } = config.pcfg;

  let seq = [];
  let cost = 0;

  seq.push(...encodeOpWithReg(pickRandom(setup), randomRegister()));
  cost += COST.SetupR;

  seq.push(...encodeOpWithReg(pickRandom(adjust), randomRegister()));
  cost += COST.AdjustR;

  seq.push(pickRandom(compare));
  cost += COST.Compare;

  seq.push(...encodeOpWithReg(pickRandom(control), randomRegister()));
  cost += COST.ControlR;

  if (Math.random() < loopHasActionP && cost + COST.ActionR <= pairsLeft) {
    seq.push(...encodeOpWithReg(pickRandom(action), randomRegister()));
    cost += COST.ActionR;
  }

  return { seq, cost };
}

function makeEvaluate(pairsLeft) {
  // <AdjustSeqR1to3> <Compare> ; min=3+1=4, max=9+1=10
  if (pairsLeft < 4) return null;
  const { adjust, compare } = config.vm.opcodes;
  const kChoices = config.pcfg.evaluateAdjustCount.slice();
  let seq = [];
  let cost = 0;

  // choose k but clamp by budget
  let k = pickRandom(kChoices);
  while (k > 1 && (cost + k * COST.AdjustR + COST.Compare) > pairsLeft) k--;

  for (let i = 0; i < k; i++) {
    seq.push(...encodeOpWithReg(pickRandom(adjust), randomRegister()));
    cost += COST.AdjustR;
  }
  seq.push(pickRandom(compare));
  cost += COST.Compare;

  return { seq, cost };
}

function makeToggle(pairsLeft) {
  // <AdjustR> <Compare> <ControlR> <Evaluate>? <ActionR>?
  // min cost = 3+1+3=7; max = 7 + 10 + 3 = 20 (if Eval max + Action)
  if (pairsLeft < 7) return null;
  const { adjust, control, action, compare } = config.vm.opcodes;
  const { toggleHasEvaluateP, toggleHasActionP } = config.pcfg;

  let seq = [];
  let cost = 0;

  seq.push(...encodeOpWithReg(pickRandom(adjust), randomRegister()));
  cost += COST.AdjustR;

  seq.push(pickRandom(compare));
  cost += COST.Compare;

  seq.push(...encodeOpWithReg(pickRandom(control), randomRegister()));
  cost += COST.ControlR;

  // Optional Evaluate
  if (Math.random() < toggleHasEvaluateP) {
    const budget = pairsLeft - cost;
    if (budget >= 4) {
      const ev = makeEvaluate(budget);
      if (ev) {
        seq.push(...ev.seq);
        cost += ev.cost;
      }
    }
  }

  // Optional ActionR
  if (Math.random() < toggleHasActionP && cost + COST.ActionR <= pairsLeft) {
    const actSeq = encodeOpWithReg(pickRandom(action), randomRegister());
    seq.push(...actSeq);
    cost += COST.ActionR;
  }

  return { seq, cost };
}

// === Block router =============================================================

const BLOCK_BUILDERS = {
  accumulate: makeAccumulate,
  branch:     makeBranch,
  loop:       makeLoop,
  toggle:     makeToggle,
};

// === Rewritten randomDNASequence =============================================

function randomDNASequence(lengthInBases, base = 2) {
  // Ensure length is a multiple of 'base'
  const totalLength = lengthInBases + (lengthInBases % base);
  const totalPairs  = totalLength / base;

  // We will always end with one final <ActionR> (3 pairs)
  // So the budget for blocks is:
  let pairsLeft = totalPairs - FINAL_ACTION_COST;
  if (pairsLeft < 0) {
    throw new Error("Requested length too short to hold a final action.");
  }

  const seq = [];

  // Generate blocks until we can't fit a minimal block anymore.
  // Minimal feasible block is Branch min (4 pairs) or Toggle min (7), etc.
  // We'll conservatively require at least 4 pairs free to try a block.
  while (pairsLeft >= 4) {
    // choose a block kind by weight
    const kind = pickWeighted(config.pcfg.blockWeights);
    const make = BLOCK_BUILDERS[kind];

    // ensure we do not consume pairs needed for the FINAL ACTION (already reserved)
    const block = make(pairsLeft);
    if (!block || block.cost <= 0) break;

    // Append block
    seq.push(...block.seq);
    pairsLeft -= block.cost;

    // If what's left is too small for any block min (4), break.
    if (pairsLeft < 4) break;

    // Optional: add a small safety to avoid pathological loops
    if (seq.length > 10000) break;
  }

  // Append required final action
  const finalAction = encodeOpWithReg(pickRandom(config.vm.opcodes.action), randomRegister());
  seq.push(...finalAction);

  // Trim to exact totalPairs and stringify
  // (In practice, we already budgeted tightly; this is a final safety.)
  const resultPairs = seq.slice(0, totalPairs);
  return resultPairs.join("");
}

