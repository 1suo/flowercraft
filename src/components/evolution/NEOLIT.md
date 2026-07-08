# Evolution Component

## Scope
This directory contains the live background-evolution monitor. It is separate from the lab lineage controls: selecting a candidate here only changes the read-only preview in this tab.

## Core Files
- `EvolutionTab.vue`: Polls `/evolution/status.json` and `/evolution/best.json`, shows run progress, provides compact mobile Run/Pause/Stop controls plus icon-labeled fitness sliders with short tooltips through `/evolution/control`, displays champion/evaluating status, ranked candidates with staged lobed-body fitness plus flat-2D/regularity surface diagnostics, and renders the selected genotype with `FlowerRenderer`.

## Data Flow
1. `scripts/evaluate-topology.mjs` writes static JSON into `public/evolution/` while a run is active. Runs are infinite by default, so rank/best files are checkpoints rather than final output. Candidate payloads include staged viability/surface/regularity/body/thin-branch/pattern/chemistry fitness, broad-lobe and anti-branch body-plan metrics, root-shell regularity metrics, growth-front chemistry metrics, and legacy flat-surface diagnostics for interpretation.
2. `vite.config.js` exposes a dev-only `/evolution/control` middleware. `run` starts or resumes `scripts/evaluate-topology.mjs`; `pause` and `stop` write `public/evolution/control.json` for the evaluator to obey cooperatively. Run accepts compact fitness slider weights and passes them to the evaluator as CLI flags. The middleware and evaluator share `.tmp/evolution.pid`, so Run does not spawn a second local evaluator when another writer is alive.
3. `EvolutionTab.vue` polls status, best, and control state with `cache: no-store` and a timestamp query so updates appear during local development or static hosting that serves changed public files.
4. The selected candidate's `genotypeHex` is decoded with `Genotype.fromHexString()`.
5. A local `Flower` object is created for rendering only. If the candidate includes `contextSource`, it is copied to `flower.creationContextSource`.
6. `FlowerRenderer` initializes its worker from that creation context and does not publish physics status, so the preview does not overwrite the lab status line.
7. The preview follows the current rank-1 candidate by default. Selecting another row turns off follow mode until rank 1 is selected again. The progress strip treats `status.current` as the selected champion and `status.evaluating` as the transient child being tested, so weaker sampled children do not appear as the current generation.
8. Polling status updates keep the preview stable across unrelated status churn. Candidate identity is based on genotype plus evolved chemical context, not the evaluator row id or status timestamp, so the flower is rebuilt only when the selected candidate changes. The selected preview freezes the candidate's recorded evaluation age into the render snapshot and grows once to that age; later polls do not remount the same candidate just because newer status payloads exist.

## Conventions
- This tab previews candidates without directly mutating the active Lab lineage. The Lab default genome can still come from the current evaluator champion on fresh Lab initialization through `flowerStore.loadCurrentChampionDefault()`.
- The live files can be absent before the first evaluator run. The tab treats that as an offline/waiting state instead of failing.
- Run/Pause/Stop controls are local-development controls. On static hosting without the Vite middleware, the tab keeps monitoring files and reports control unavailability through the status-line toast.
