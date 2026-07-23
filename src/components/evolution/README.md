# Evolution Component

## Scope
This directory contains the live background-evolution monitor. It is separate from the lab lineage controls: selecting a candidate here only changes the read-only preview in this tab.

## Core Files
- `EvolutionTab.vue`: Polls `/evolution/status.json` and `/evolution/best.json`, shows evaluated-genotype and verified-archive progress, constructs fresh runs from maturity/part/objective controls, renders the selected genotype, and inspects its mapped region tree.
- `TopologyPrimitivePreview.vue`: Renders the selected region's independent triangle-first fitted primitive with orbit controls. It reports source/reference triangles, exact opening-ring counts, minimum triangle quality, excess combinatorial charge, and unscored shape confidence; amber loops are inlets and cyan loops are outlets.

## Data Flow
1. `scripts/evaluate-topology.mjs` writes live status and fully verified archive elites into `public/evolution/`. Every final candidate part contains its tree ancestry, attachment loops, topology fit, unscored geometric diagnostic, role-constrained reference fit, and generated topology reference. The overlay uses canonical-face-ordered part ids plus a topology signature.
2. `vite.config.js` exposes a dev-only `/evolution/control` middleware. Run clamps maturity, minimum/maximum region share, opening support, part budget/persistence, topology fit, and promotion/archive coverage. Fresh start is the UI default and prevents checkpoint or current-winner seeding; pause/stop remain cooperative. The middleware and evaluator share `.tmp/evolution.pid`, so Run does not spawn a second writer.
3. `EvolutionTab.vue` polls status, best, and control state with `cache: no-store` and a timestamp query so updates appear during local development or static hosting that serves changed public files. The Run control itself displays active, paused, and stopping state because the larger process-detail panel is hidden on compact viewports.
4. The selected candidate's `genotypeHex` is decoded with `Genotype.fromHexString()`.
5. A local `Flower` object is created for rendering only. If the candidate includes `contextSource`, it is copied to `flower.creationContextSource`.
6. `FlowerRenderer` initializes its worker from that creation context and does not publish physics status, so the preview does not overwrite the lab status line.
7. The preview follows rank 1 by default. Before the first archive admission, it follows the live champion/current/evaluating status candidate so provisional part overlays remain inspectable; a stale `best.json` is not presented as part of the current run. Selecting another elite turns off follow mode. The Archive Elites list and its count contain only verified archive entries, while the summary `Eval` metric reports all evaluated genotypes.
8. Polling keeps the preview stable across unrelated status churn. Candidate identity is genotype plus evolved context, so the flower rebuilds only when that identity changes and grows once to the recorded evaluation age.
9. Parts mode is fail-closed. `FlowerRenderer` recomputes the canonical topology signature before applying face-part votes or tree geometry; if replayed growth does not exactly match the evaluated face set, it keeps chemistry coloring instead of mislabeling geometry. The valid overlay draws each edge from the parent region center through the shared attachment-loop center to the child center. Selecting a region emphasizes its surface, tree node, and incident edges.
10. Region rows are a disjoint face partition but are indented by `parentId` to expose the Reeb/merge-tree hierarchy. `unclassified` means the nearest topology contract failed cleanliness or structural checks; its reference remains inspectable. Rows report face share, mapped openings, genus, persistent/raw tips, ring/key/path similarity, and shape-fit evidence. Every open reference uses exact compact face-disk holes on a geodesic triangle shell. Tubes retain two holes in one isotropic shell and use boundary-fixed cylindrical smoothing, so the inspector does not show a generated ring strip or split-quad annulus. Crowded junctions record any direction relaxation toward their canonical separated layout. The displayed fit cannot change the canonical evaluation graph.
11. On compact viewports, the opaque scrollable part drawer occupies the space between the top view switch and bottom inspector metrics. The selected primitive and source canvas remain separate and all controls stay reachable through their respective scroll regions.

## Conventions
- This tab previews candidates without directly mutating the active Lab lineage. The Lab default genome can still come from the current evaluator champion on fresh Lab initialization through `flowerStore.loadCurrentChampionDefault()`.
- The live files can be absent before the first evaluator run. The tab treats that as an offline/waiting state instead of failing.
- Run/Pause/Stop controls are local-development controls. On static hosting without the Vite middleware, the tab keeps monitoring files and reports control unavailability through the status-line toast.
