# Data Component

## Scope
This directory contains generated application data that is imported by the Vue app.

## Files
- `exampleGenotypes.json`: Topology evaluator output used by `flowerStore.exampleGenotypes` and the lab example picker. It stores run metadata, current genotype defaults, compact winner summaries, and self-describing `fc01` genotype hex payloads.

## Workflow
- Regenerate examples with `npm run evaluate:topology`. The default evaluator run checks `32` random initial genotypes plus `64` rounds of `32` champion-mutated children (`2080` evaluations), samples per-child gene/opcode mutation rates and genome spans, scores resulting dual-surface topology first, adds descriptor/topology attachment metrics, and overwrites this JSON with selected unique winners.
- The file is runtime data, not a diagnostic report; keep it compact enough to import on the main screen.
