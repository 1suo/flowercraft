# UI Primitives Component

## Scope
This directory contains reusable Vue UI primitives plus the shared Edenica overlay styling contract used by feature components.

## Design System Contract
- `src/designTokens.js` is the canonical palette source. `tailwind.config.js` imports its scales, and shared app primitives live in `src/assets/base.css` under the `fc-*` prefix. `public/logo.svg` supplies the visible `#02fe7f` green, `#ff00fe` magenta, and `#1a1a1a` charcoal brand anchors; TON violet, commerce amber, and destructive red remain separate semantic colors.
- Surfaces and universal borders are neutral charcoal/white, never green-tinted. Neon colors are flat, sparse semantic signals; shared UI does not use decorative gradients or colored glow shadows. Selected/current cards keep a neutral fill and use a vivid border or text signal.
- JetBrains Mono remains the application typeface. Controls inherit it; feature components must not introduce a competing display or body font.
- Use `fc-surface` and `fc-surface-strong` for solid floating panels and sheets. Use `fc-page`, `fc-toolbar`, `fc-input`, `fc-segmented`, and `fc-empty` for scroll regions, filters, fields, tab groups, and loading/empty states.
- Use `fc-dialog-backdrop`, `fc-dialog`, and `fc-icon-button` for modal surfaces. A visible cross with an accessible close label is the sole close control; do not add a second text Close action.
- Use `fc-control` for neutral secondary actions such as Cancel, Regrow, Retry, paging, and settings. Full fills are reserved for the primary action on the current surface.
- Use `fc-control-primary` for the single positive commit action on a surface, such as Keep, Add, Claim, or Share.
- Use `fc-control-growth` for repeatable Grow actions. It uses a neutral fill with a vivid biological border/text rather than a dark-green fill; `--fc-growth-ring` and `--fc-growth-track` provide a flat green-on-neutral capacity outline.
- Use `fc-control-accent` for mutation, randomization, and other variation-generating actions.
- Use `fc-control-chain` for secondary TON actions and `fc-control-chain-primary` for the primary wallet transaction such as Mint or Buy DNA.
- Use `fc-control-commerce` (or the compatibility alias `fc-control-warning`) for secondary Stars/coin actions and `fc-control-commerce-primary` when the action spends, refills, purchases, bids, or settles commerce.
- Use `fc-control-danger` for a destructive option before confirmation and `fc-control-danger-primary` only for the explicit final destructive/reset confirmation.
- Repeated spatial prompts such as Garden Place remain neutral `fc-control`; their position and label already provide context, while purchase prompts retain commerce color.
- Use `fc-menu`, `fc-menu-row`, `fc-menu-row-title`, `fc-menu-row-meta`, and `fc-chip` for solid dark dropdowns, rows, row labels, metadata, and compact action/status tags.
- Use `fc-stat` for compact instrument readouts such as Lab stats.
- Interactive controls target at least 40 px on general mobile surfaces; dense renderer overlays may use smaller labeled badges only when the whole badge remains directly tappable.
- Feature component scoped CSS should own placement, dimensions, and responsive layout. It should not invent new glass surfaces, hardcoded opacity colors, glow palettes, or button color families.

## Components
- `Button.vue`, `Card.vue`, `Badge.vue`, `ProgressBar.vue`, and `IconContainer.vue` are small reusable primitives.
- `FlowerThumbnail.vue` renders retained lineage, Garden, market, and graph previews with a deterministic fallback.
- `ChemistryContextCard.vue` is the shared Lab/Garden context row. It shows a 64-cell exact-source preview from atom-inventory bins plus the source-analysis vector, then the source status. Measurement runs during browser idle time and is cached by exact source, so opening a context list does not block layout. The card exposes no invented chemistry class, is not a validated causal response fingerprint, and never treats the projection as context identity.
- `ToastHost.vue` is the development diagnostics/status host; user action feedback belongs in the app header ticker or `uiStore.addToast()` consumers.

## Related
- `../README.md` documents feature modules that consume these primitives.
- `../lab/README.md` documents the Lab overlay layout and context dropdown ownership.
