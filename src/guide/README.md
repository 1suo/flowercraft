# Field Guide Component

## Scope
This directory owns the Edenica Field Guide content and standalone guide entry. The guide is a mobile-first, user-facing reference for geek users who want to understand chemistry, ontogenesis, evolution, and application decisions in depth.

## Core Files
- `content.js`: Structured V2 guide content shared by all render surfaces (`SocialHub.vue` `GUIDE` tab in production, dev `guide` tab, and standalone `guide.html`). Covers 64-atom conserved `fc-context-3` chemistry, cis-regulatory promoters, inherited epigenetic cell memory, anisotropic/curvature XPBD morphogenesis, Beer-Lambert chromophore optics, 2-parent cross-pollination, stride/trait-locked diversity screening, Garden pause & banked pre-mint pollen, and daily quests.
- `GuideView.vue`: Stateless mobile-first reader UI with search, horizontal section chips, highlights, and stacked article sections.
- `GuideTab.vue`: In-app tab wrapper using the normal Edenica app chrome.
- `GuideApp.vue`: Standalone guide shell for separate static hosting; its header and document favicon use the canonical Edenica mark.
- `guide-main.js`: Standalone Vue entry that mounts `GuideApp`.

## Data Flow
1. `content.js` exports `guideTitle`, `guideSections`, and `guideHighlights`.
2. `GuideTab.vue` and `GuideApp.vue` pass the same content into `GuideView.vue`.
3. `GuideView.vue` keeps only local UI state for search query and active chip id. It does not read or mutate Pinia stores.
4. The main app loads `GuideTab.vue` from `App.vue` as the `guide` tab. The standalone page loads `guide-main.js` from `guide.html`.

## Conventions
- Keep the guide static and dependency-free so `dist-guide` can be hosted without backend APIs, Telegram initialization, TonConnect, simulation workers, or app store synchronization.
- Write guide content for users, not maintainers: explain chemical model, ontogenesis, evolution, controls, and interpretation before naming internal technologies.
- Keep the layout phone-first for Telegram Mini App use. Desktop should be an expanded version of the mobile reading flow, not a separate desktop-first index.
- In-app rendering uses the shared solid page, toolbar, field, chip, and empty-state language. The standalone shell owns its top safe area; the in-app guide relies on the main application shell and does not duplicate vertical safe-area padding.
