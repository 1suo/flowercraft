# Scripts Component (COMPONENT Level)

## Overview
This directory contains Node-side diagnostics for the simulation engine. Scripts import the same `src/flower/` classes used by the app and should not mutate runtime behavior outside their own process.

## Core Files
- `core-invariants.mjs`: Assertion suite for graph link safety, exact linked-edge constraints including locked handoff endpoints, local vertex separation, combined local geometry projection, GPU upward-force target semantics, chemical serialization/registry behavior, deterministic chemical counter reset, descriptor bytes, cell color/growth gates, reproductive phase/pollen/seed flux, topology-situated `GG` matches, division sharing, context modes, mutation ranges, expression telemetry, deterministic genotype+context replay, runtime-randomness guards, and the 30K hypergraph ceiling.
- `evaluate-topology.mjs`: Bounded champion hill-climber. It evaluates an initial random population, keeps the best champion, mutates that champion into a fixed child batch each round, selects from champion + children so the champion cannot regress, scores dual-surface topology first, attaches descriptor/topology coherence metrics second, and writes unique winner examples to `src/data/exampleGenotypes.json`. Each child samples its own genome span, gene mutation rate, and opcode mutation rate.
- `profile-chemistry.mjs`: Timing profiler for `Flower.grow()` chemistry and graph hot paths. It wraps existing methods during the run and reports organic plus synthetic population timing.
- `audit-projections.mjs`: Projection audit harness for core mechanic interfaces: chemistry property distributions, cell descriptor/color ranges and dominance, default semi-transparency/opacity spread, VM opcode execution, genotype expression dynamics, VM-to-hypergraph rewrite outcomes, cell growth-gate acceptance, tissue topology signatures, growth-envelope caps, and synthetic renderer/relaxation edge-band expectations.

## Workflows
- `npm run test:core` runs the invariant suite and should stay cheap enough for routine validation.
- `npm run evaluate:topology -- --steps=45 --max-cells=700` regenerates the lab example genotype library with the default `32` initial genotypes, `32` champion-mutated children per round, and `64` rounds (`2080` evaluations total). CLI aliases include `--generations` for `--rounds`, `--max-cells` for the evaluator cell cap, `--snapshot-every` for trajectory sampling cadence, `--gene-rate-min/max`, `--opcode-rate-min/max`, and `--span-min/max` for per-child mutation sampling ranges.
- `npm run profile:chemistry` measures performance. Treat output as local profiler data, not as deterministic test criteria.
- `npm run audit:projections` emits a seeded JSON report. The `findings` array flags projection collapse or skew without failing the process; organic scenarios stop early when they exceed the audit cell cap so diagnostics stay bounded. Growth-control output separates `GG` requests, cell-gated rewrites, accepted hypergraph deltas, and current growth-potential distribution.

## Conventions
- Scripts use deterministic `Math.random` replacement where reproducible sampling matters and restore it afterward.
- Seeded scripts call `ChemicalRegistry.clear()` to reset both registry state and molecule-generation counters between scenarios.
- Instrumentation must restore patched prototypes before returning.
- Audit/profiler scripts are observation tools; mechanics changes belong in `src/flower/` and require corresponding component documentation updates.
