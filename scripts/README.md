# Diagnostic & Verification Scripts (`scripts/`)

Open [`idle-gpu.html`](idle-gpu.html) in a secure browser context to compare WebGPU compute steps against CPU `PhysicsXPBD` relaxation. Open [`/beauty-evolution.html`](../beauty-evolution.html) ([`src/dev/`](../src/dev/README.md)) on the Vite dev server to inspect the 64-niche MAP-Elites emergent archive in Three.js and step live workers.

## Scripts
- `core-invariants.mjs` (`npm run test:core`): Verifies Weisfeiler-Lehman molecular graph canonicalization invariance, strict atom & charge conservation across universal pseudo-atom (`256..511`) reaction pathways, `hg-chem-1` canonical serialization idempotence (including legacy `< 256` deserialization), unbiased `hg01` genotype round-trips (`allowStructuralDrift`) and homologous crossover, closed orientable 2-manifold Euler preservation ($\chi = V - E + F = 2$) with basal-only substrate uptake and continuous idle motion across foraged founders, `7×7` Noise + WFC modular world hydrology & per-bed seasonal harvesting, 3-layer `projectCjmState` & `projectRoyalCommissions` scoring, 4-offspring `age = 34` diversity screening, `extractEmergentObservables` (`src/flower/observables.js`), and the Vercel Hobby 12-function ceiling.
- `evolve-beauty.mjs` (`npm run evolve:beauty -- [--workers N] [--context-preset 0..3] [--mutate-chemistry 0|1] [--checkpoint-every N] [--resume archive.json] [--generations N] [--batch N] [--init N] [--age N] [--max-vertices N] [--seed S] [--out path.json]`): Runs multi-worker (`node:worker_threads`) MAP-Elites exploration over pure biophysical observables (`src/flower/observables.js`) and world-seeded geological springs, saving incremental JSON checkpoints to `public/evolution/beauty-archive.json`.
- `run-remote-gcp.sh` (`bash scripts/run-remote-gcp.sh [preset] [generations] [machine_type] [zone]`): Provisions an ephemeral Google Cloud Spot VM to run multi-worker `evolve-beauty.mjs` and download `public/evolution/beauty-archive.json`.
- `profile-chemistry.mjs` (`npm run profile:chemistry`): Benchmarks 30-step single-flower ontogenesis, 4-offspring diversity screening, `7×7` modular world seasonal stepping, and 60 FPS multi-plant render buffer extraction.
- `profile-relaxation.mjs` (`npm run profile:relaxation`): Emulates the 60 Hz garden frame loop and reports mean/median/p95/max frame milliseconds.
- `staging-readiness.mjs` (`npm run test:staging-readiness -- <https-origin>`): Probes `/api/readiness`, `/api/tonconnect-manifest`, the HTML shell, and static assets on a deployed environment.

## Related Components
- [`../src/world/README.md`](../src/world/README.md)
- [`../src/flower/README.md`](../src/flower/README.md)
- [`../api/README.md`](../api/README.md)
