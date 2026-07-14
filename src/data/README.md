# Data Component

## Scope
This directory contains generated application data that is imported by the Vue app.

## Files
- `exampleGenotypes.json`: Evaluator output used by `flowerStore` to seed the default champion genotype. It stores run metadata, current genotype defaults, compact winner summaries, self-describing `fc01` genotype hex payloads, evolved `contextSource` payloads, staged fitness details, regularity metrics, and surface/body/chemistry diagnostics.

## Workflow
- Regenerate examples with `npm run evaluate:topology`. The default evaluator run is infinite: it checks an initial population, then repeatedly evaluates champion-mutated, archive-mutated, and fresh children, samples per-child gene/opcode mutation rates, genome spans, and chemical-context mutations, scores staged viability/regularity/body/pattern/chemistry goals, and checkpoints this JSON with selected unique winners after every round.
- The file is runtime data, not a diagnostic report; keep it compact enough to import on the main screen.
