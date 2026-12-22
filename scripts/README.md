# Diagnostic & Verification Scripts (`scripts/`)

Open [idle-gpu.html](idle-gpu.html) in a secure context with module worker access. It compares 11 idle steps on triangulated tubes against CPU positions, checks coincident vertex separation, and reports elapsed milliseconds per step including GPU readback. The diagnostic permits software adapters. Open [`/beauty-evolution.html`](../beauty-evolution.html) ([`src/dev/`](../src/dev/README.md)) on the Vite dev server to inspect the 64-niche MAP-Elites aesthetic archive in Three.js and step live generations.

## Overview
Node-side deterministic invariant, performance benchmark, and deployment readiness scripts for **Edenica**.

## Scripts
- `core-invariants.mjs` (`npm run test:core`): Verifies Weisfeiler-Lehman molecular graph canonicalization invariance, strict elemental atom & formal-charge conservation across all 4 reaction pathways, `hg-chem-1` canonical serialization idempotence, `hg01` genotype round-trips and homologous crossover, closed orientable 2-manifold Euler preservation ($\chi = V - E + F = 2$) and continuous idle motion with stable saved coordinates across all founder archetypes, `7×7` Noise + WFC modular world hydrology & seasonal harvesting, `projectCjmState` chapter scoring beginning with accepted feeding, 4-offspring k-medoids screening, coordinate-free mesh-graph aesthetic evaluation invariance, and the Vercel Hobby 12-function ceiling.
- `evolve-beauty.mjs` (`npm run evolve:beauty -- [--workers N] [--resume archive.json] [--generations N] [--batch N] [--init N] [--juvenile-age N] [--age N] [--max-vertices N] [--seed S] [--out path.json]`): Runs multi-worker (`node:worker_threads`) two-stage mature (`age = 185`, `~540` vertices) super-level contour-tree MAP-Elites evolution across 64 niches (with optional `--resume` warm-start re-scoring and targeted `refine`/`color-polish`/`morph-polish` neighborhood radiation around high-regularity elites) and benchmarks evolved champions against the `babylonSeeds.js` random `ATCG` founder baseline.
- `profile-chemistry.mjs` (`npm run profile:chemistry`): Measures wall-clock timings for 30-step single-flower ontogenesis, 4-offspring artificial selection screening, `7×7` modular world seasonal stepping, and 60 FPS multi-plant render buffer extraction.
- `profile-relaxation.mjs` (`npm run profile:relaxation -- [root] [seconds] [fps] [old|new] [focus 0|1]`): Emulates the garden frame loop (idle relaxation, streaming into Three.js buffers, one bed growing per frame every 2.4 s season) and reports average, median, p95 and max frame milliseconds. Pass another checkout as `root` with mode `old` to compare against the previous per-frame policy.
- `staging-readiness.mjs` (`npm run test:staging-readiness -- <https-origin>`): Probes `/api/readiness`, `/api/tonconnect-manifest`, the HTML mount shell, and static assets on a deployed environment.

## Related Components
- [`../src/world/README.md`](../src/world/README.md)
- [`../src/flower/README.md`](../src/flower/README.md)
- [`../api/README.md`](../api/README.md)
