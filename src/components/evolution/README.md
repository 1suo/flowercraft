# Evolution Component

## Scope
This directory contains the live background-evolution monitor. It is separate from the lab lineage controls: selecting a candidate here only changes the read-only preview in this tab.

## Core Files
- `EvolutionTab.vue`: Polls `/evolution/status.json` and `/evolution/best.json`, shows evaluated-genotype count, archive/run progress, provides stateful Run/Running/Resume/Stopping controls plus maturity and convergence/symmetry/repetition settings, lists archive elites by niche, and renders the selected genotype with `FlowerRenderer`. Its Chemistry/Parts segmented control can display the evaluator's topology-separated regions and select one region for emphasis.

## Data Flow
1. `scripts/evaluate-topology.mjs` writes compact live status and heavier fully verified archive elites into `public/evolution/`. Candidate `morphology` payloads contain maturity, integrity, aggregate scores, niche, symmetry, repetition, and fitted parts. Public best records additionally contain canonical-face-ordered part ids and a topology signature; bundled examples omit that overlay.
2. `vite.config.js` exposes a dev-only `/evolution/control` middleware. Run validates and forwards target vertices, maximum age, and convergence/symmetry/repetition weights as CLI options; pause/stop remain cooperative. The middleware and evaluator share `.tmp/evolution.pid`, so Run does not spawn a second writer.
3. `EvolutionTab.vue` polls status, best, and control state with `cache: no-store` and a timestamp query so updates appear during local development or static hosting that serves changed public files. The Run control itself displays active, paused, and stopping state because the larger process-detail panel is hidden on compact viewports.
4. The selected candidate's `genotypeHex` is decoded with `Genotype.fromHexString()`.
5. A local `Flower` object is created for rendering only. If the candidate includes `contextSource`, it is copied to `flower.creationContextSource`.
6. `FlowerRenderer` initializes its worker from that creation context and does not publish physics status, so the preview does not overwrite the lab status line.
7. The preview follows rank 1 by default. Before the first archive admission, it follows the live champion/current/evaluating status candidate so provisional part overlays remain inspectable; a stale `best.json` is not presented as part of the current run. Selecting another elite turns off follow mode. The Archive Elites list and its count contain only verified archive entries, while the summary `Eval` metric reports all evaluated genotypes.
8. Polling keeps the preview stable across unrelated status churn. Candidate identity is genotype plus evolved context, so the flower rebuilds only when that identity changes and grows once to the recorded evaluation age.
9. Parts mode is fail-closed. `FlowerRenderer` recomputes the canonical topology signature before applying face-part votes; if replayed growth does not exactly match the evaluated face set, it keeps chemistry coloring instead of mislabeling geometry. Selecting a region brightens its dominant vertices and dims other regions.
10. The region list is flat because body/branch/terminal entries are a disjoint face partition; attachment ancestry does not mean overlapping or nested primitives. `unclassified` means no family passed fit and margin gates. The displayed nearest family is diagnostic only. A separated nonbody region shows its root-side neck expansion and loop edge count. Tip diagnostics distinguish persistence-simplified structural branches from raw contour maxima and mark unresolved multi-tip regions as `branchy`. For a nearest Platonic family, facet coherence and convexity show why a coarse region did or did not pass. The archive indicator distinguishes topology rejection from the canonical-fit gate.

## Conventions
- This tab previews candidates without directly mutating the active Lab lineage. The Lab default genome can still come from the current evaluator champion on fresh Lab initialization through `flowerStore.loadCurrentChampionDefault()`.
- The live files can be absent before the first evaluator run. The tab treats that as an offline/waiting state instead of failing.
- Run/Pause/Stop controls are local-development controls. On static hosting without the Vite middleware, the tab keeps monitoring files and reports control unavailability through the status-line toast.
