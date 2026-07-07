# Wiki Component

## Scope
This directory owns the project wiki content and standalone wiki entry. The wiki is user-facing documentation for geek users: it explains concepts, mechanics, workflows, and terms available in the application without duplicating source-maintenance architecture.

## Core Files
- `content.js`: Structured wiki content shared by both render surfaces. Sections have stable ids, titles, summaries, tags, and body blocks.
- `WikiView.vue`: Stateless wiki reader UI with search, section navigation, and article rendering.
- `WikiTab.vue`: In-app tab wrapper using the normal Flowercraft app chrome.
- `WikiApp.vue`: Standalone wiki shell for separate static hosting.
- `wiki-main.js`: Standalone Vue entry that mounts `WikiApp`.

## Data Flow
1. `content.js` exports `wikiSections` and `wikiHighlights`.
2. `WikiTab.vue` and `WikiApp.vue` pass the same content into `WikiView.vue`.
3. `WikiView.vue` keeps only local UI state for selected section and search query. It does not read or mutate Pinia stores.
4. The main app loads `WikiTab.vue` from `App.vue` as the `wiki` tab. The standalone page loads `wiki-main.js` from `wiki.html`.

## Conventions
- Keep the wiki static and dependency-free so `dist-wiki` can be hosted without backend APIs, Telegram initialization, TonConnect, simulation workers, or app store synchronization.
- Add new concepts in `content.js` first; avoid scattering wiki prose inside Vue templates.
- Use existing Tailwind design tokens and lucide icons. The wiki is scrollable inside its own view while preserving the fixed-height app shell.
