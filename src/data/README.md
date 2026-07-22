# Data Component

## Scope
This directory contains generated application data that is imported by the Vue app.

## Files
- `exampleGenotypes.json`: Evaluator output used by `flowerStore` to seed the default champion genotype. It stores run metadata, current genotype defaults, self-describing `fc01` genotype hex payloads, evolved `contextSource` payloads, and compact fully verified morphology records. Each record includes maturity, hard integrity results, primitive-part fits/parameters, aggregate quality scores, symmetry, and its MAP-Elites niche; renderer-only face overlays remain in `public/evolution/best.json`.

## Workflow
- Regenerate examples with `npm run evaluate:topology`. The default evaluator run is infinite: it checks an initial population, promotes at most 12 provisional candidates per round through full geometric verification, and stores one best candidate per primitive/symmetry/aspect niche. Child lanes are 45% local archive mutation, 25% medium archive mutation, 15% broad mutation from the archive's top quartile, and 15% fresh genotype/context generation. The exported list starts with the global champion and then samples distinct occupied niches.
- Existing evaluator v9 files remain valid genotype/context seeds. A v10 run does not overwrite this bundled file until at least one candidate passes full verification, so an empty or initially invalid archive cannot erase the app's startup genotype.
- The file is runtime data, not a diagnostic report; keep it compact enough to import on the main screen.
