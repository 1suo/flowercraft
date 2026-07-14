# UI Primitives Component

## Scope
This directory contains reusable Vue UI primitives plus the shared Flowercraft overlay styling contract used by feature components.

## Design System Contract
- Global tokens live in `tailwind.config.js`; shared app primitives live in `src/assets/base.css` under the `fc-*` prefix.
- Use `fc-surface` and `fc-surface-strong` for solid dark Lab/Garden floating panels and bottom sheets.
- Use `fc-control` for solid rounded-rectangle controls. Do not add translucent outline/button palettes in feature scoped CSS.
  - Full-color fills belong only to main actions on the active control surface, such as Mutate, Keep, Grow/Refill, and destructive confirmation.
  - `fc-control-primary` is the only filled positive/apply/place action.
  - `fc-control-accent`, `fc-control-chain`, and `fc-control-warning` stay dark and differ by meaning, not by a new palette.
  - `fc-control-danger` is the only filled destructive action.
- Use `fc-menu`, `fc-menu-row`, `fc-menu-row-title`, `fc-menu-row-meta`, and `fc-chip` for solid dark dropdowns, rows, row labels, metadata, and compact action/status tags.
- Use `fc-stat` for compact instrument readouts such as Lab stats.
- Feature component scoped CSS should own placement, dimensions, and responsive layout. It should not invent new glass surfaces, hardcoded opacity colors, glow palettes, or button color families for Lab/Garden overlays.

## Components
- `Button.vue`, `Card.vue`, `Badge.vue`, `ProgressBar.vue`, and `IconContainer.vue` are small reusable primitives.
- `FlowerThumbnail.vue` renders retained lineage, Garden, market, and graph previews with a deterministic fallback.
- `ToastHost.vue` is the development diagnostics/status host; user action feedback belongs in the app header ticker or `uiStore.addToast()` consumers.

## Related
- `../README.md` documents feature modules that consume these primitives.
- `../lab/README.md` documents the Lab overlay layout and context dropdown ownership.
