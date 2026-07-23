# Evolution Component

## Scope
This directory contains the live background-evolution monitor. It is separate from the lab lineage controls: selecting a candidate here only changes the read-only preview in this tab.

## Core Files
- `EvolutionTab.vue`: Polls `/evolution/status.json` and `/evolution/best.json`, shows evaluated-genotype and archive progress, provides Run/Pause/Stop plus maturity controls, lists topology niches, renders the selected genotype, and inspects its region tree.
- `TopologyPrimitivePreview.vue`: Renders the selected region's triangle-first, density-aware fitted parametric primitive with orbit controls. It reports shape confidence and reference/detected triangle counts; amber loops are inlets and cyan loops are outlets.

## Data Flow
1. `scripts/evaluate-topology.mjs` writes live status and fully verified archive elites into `public/evolution/`. Every final candidate part contains its tree ancestry, attachment loops, topology fit, unscored geometric diagnostic, role-constrained reference fit, and generated topology reference. The overlay uses canonical-face-ordered part ids plus a topology signature.
2. `vite.config.js` exposes a dev-only `/evolution/control` middleware. Run validates and forwards only target vertices and maximum age; pause/stop remain cooperative. The middleware and evaluator share `.tmp/evolution.pid`, so Run does not spawn a second writer.
3. `EvolutionTab.vue` polls status, best, and control state with `cache: no-store` and a timestamp query so updates appear during local development or static hosting that serves changed public files. The Run control itself displays active, paused, and stopping state because the larger process-detail panel is hidden on compact viewports.
4. The selected candidate's `genotypeHex` is decoded with `Genotype.fromHexString()`.
5. A local `Flower` object is created for rendering only. If the candidate includes `contextSource`, it is copied to `flower.creationContextSource`.
6. `FlowerRenderer` initializes its worker from that creation context and does not publish physics status, so the preview does not overwrite the lab status line.
7. The preview follows rank 1 by default. Before the first archive admission, it follows the live champion/current/evaluating status candidate so provisional part overlays remain inspectable; a stale `best.json` is not presented as part of the current run. Selecting another elite turns off follow mode. The Archive Elites list and its count contain only verified archive entries, while the summary `Eval` metric reports all evaluated genotypes.
8. Polling keeps the preview stable across unrelated status churn. Candidate identity is genotype plus evolved context, so the flower rebuilds only when that identity changes and grows once to the recorded evaluation age.
9. Parts mode is fail-closed. `FlowerRenderer` recomputes the canonical topology signature before applying face-part votes or tree geometry; if replayed growth does not exactly match the evaluated face set, it keeps chemistry coloring instead of mislabeling geometry. The valid overlay draws each edge from the parent region center through the shared attachment-loop center to the child center. Selecting a region emphasizes its surface, tree node, and incident edges.
10. Region rows are a disjoint face partition but are indented by `parentId` to expose the Reeb/merge-tree hierarchy. `unclassified` means the nearest topology contract failed cleanliness or structural checks; its reference remains inspectable. A row reports inlet/output count, genus, mapped-loop evidence, persistent/raw tips, and the selected reference family/confidence/evidence. Selecting it displays an independently connected fitted primitive. Tree role restricts eligible shapes before robust profile fitting; Platonic choices require accepted facet and convexity evidence. Mapped cut loops define opening roles/directions and orient the fitted frame. References use physical longest-edge refinement and disjoint vertex-star holes, never collars, attached tubes, logical quads, dirty loop radii, or candidate connectivity. Sampling tracks detected triangle density unless a tiny many-opening region needs a larger minimum valid topology.

## Conventions
- This tab previews candidates without directly mutating the active Lab lineage. The Lab default genome can still come from the current evaluator champion on fresh Lab initialization through `flowerStore.loadCurrentChampionDefault()`.
- The live files can be absent before the first evaluator run. The tab treats that as an offline/waiting state instead of failing.
- Run/Pause/Stop controls are local-development controls. On static hosting without the Vite middleware, the tab keeps monitoring files and reports control unavailability through the status-line toast.
