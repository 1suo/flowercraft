# Evolution Component

## Scope
This directory contains the live background-evolution monitor. It is separate from the lab lineage controls: selecting a candidate here only changes the read-only preview in this tab.

## Core Files
- `EvolutionTab.vue`: Polls `/evolution/status.json` and `/evolution/best.json`, shows run progress, provides compact Run/Pause/Stop controls, groups morphology controls into Bands, Structure, Development, and Color, displays champion/evaluating status and group scores, and renders the selected genotype with `FlowerRenderer`.

## Data Flow
1. `scripts/evaluate-topology.mjs` writes checkpoint JSON into `public/evolution/`. Candidate payloads expose integrity eligibility plus band, lobe, tissue-order, sparse-development, and band-color metrics. Final biological graph scoring is separate from the `FlowerRenderer` preview; renderer relaxation never feeds evaluator fitness.
2. `vite.config.js` exposes a dev-only `/evolution/control` middleware. Run validates and forwards group influence plus band count/direction/change, lobe-count, and color-gradient targets as CLI options; pause/stop remain cooperative. The middleware and evaluator share `.tmp/evolution.pid`, so Run does not spawn a second writer.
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
