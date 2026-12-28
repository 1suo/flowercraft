# Lab & Codex Screens (`src/components/screens/`)

[`App.vue`](../../App.vue) mounts the active screen over the persistent 3D garden viewport via [`uiStore.js`](../../store/README.md).

- [`PhytoLabScreen.vue`](PhytoLabScreen.vue) (**3D Plant Stage & 4-Seedling Breeder**):
  - **Left — 3D Living Stage:** Perspective Three.js pedestal with plant `<select>` switcher, `+ Wild` (`20✿` / `Free`), `Age / cells` counter, interactive `🔍 Cell` vertex picker (showing floating root/canopy pressure, energy, and compound color dots), `▶ Grow / ❚❚ Pause`, `1× / 4× / 24×`, `↻` regrow, and **`Plant in Garden`**.
  - **Right — Breed Seedlings:** Single `Cross with` dropdown (`Self` 1-parent mutation or `× Saved Plant` 2-parent crossover), 3-level variation bar (`Gentle 28✿`, `Balanced 40✿`, `Wild 55✿`) + `💧 Vary Water (+12✿)`, **`Breed 4 Seedlings`** CTA, and a `2×2` tray of 4 mature (`age = 34`) diversity-screened seedlings with rotatable 3D [`SpecimenMiniPreview.vue`](../hud/SpecimenMiniPreview.vue), height/cell summary, `✦ +N` new-compound badge, **`Select`**, and **`Plant`**.
- [`LineageScreen.vue`](LineageScreen.vue) (**3-Tab Codex**):
  - **`Goals`:** Sanctuary Level & next unlock header, 5 Starter Steps (auto-hiding once completed), 3 rotating **Royal Goals** (`Claim` rewards + `1/season` free `↻ Reroll`), and a compact **Discoveries** card (`+12◆` per newly synthesized compound + 4 best records).
  - **`Plants`:** `Grid | Family Tree` toggle, 2-column 3D plant cards with **`Plant`** & **`Breed`** primary buttons plus `Copy Seed` / `Mint TON` / `Delete` actions, and an interactive SVG ancestry graph.
  - **`Share & TON`:** 1-row `EDENICA1:` seed import/export and TON On-Chain Gallery (`GET /api/market`) with `Load in Lab`.
