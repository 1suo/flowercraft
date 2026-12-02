# Application Shell Component

## Scope
This directory owns the authenticated mobile shell around every routed application surface. `App.vue` keeps the shell and Lab mounted while switching feature pages, so feature components must size themselves inside the shell content region rather than against the browser viewport.

## Components
- **`AppHeader.vue`** renders the singleton account header, resource summary, TonConnect root, and rotating action/status ticker. It is account-wide; feature-specific actions and budgets belong on their feature surface.
- **`BottomNavigation.vue`** renders the primary Chain, Garden, Lab, Market, and Hive destinations. The central Lab destination uses the canonical Edenica mark; other destinations retain literal Lucide icons. Dev mode adds Chemistry (`locked: Boolean(props.chemistryLocked)`), Evolution, and Guide. Navigation is fixed to the shell flow and must remain reachable above the device bottom safe area.
- **`AuthenticationGate.vue`** replaces the authenticated shell while Telegram session bootstrap is loading, required, or retryable. It uses the canonical mark with a thin loading ring instead of a generic leaf.
- **`LicenseGate.vue`** is the Chemistry access surface. Purchase availability is derived from `projectAccountActions`; the handler rechecks that projection before opening a Telegram invoice.
- **`OnboardingCoachMark.vue`** is the singleton anchored guidance layer. It resolves visible `data-onboarding-target` controls, positions a non-blocking spotlight/card inside the visual viewport, persists dismiss/skip through the user snapshot, and supports a local three-step replay initiated from launch tasks without changing completed progress.

## Layout Contract
- `App.vue` is the only `100dvh` owner. It stacks header, a `min-height: 0` content region, and bottom navigation; routed pages fill and scroll inside that content region.
- `PhytoLab` stays mounted under `v-show`, but receives an explicit active-page prop. Leaving Lab closes its transient menus, teleported sheets, dialogs, and draft comparison without resetting the renderer or committed flower.
- Header and navigation own device top/bottom safe-area padding. Feature pages and their overlays must not add duplicate vertical shell insets; horizontal full-bleed overlays may still respect left/right device insets.
- Mobile keeps the avatar, coins, pollen, and wallet action visible. Page identity may collapse before account actions are squeezed or pushed off-screen.
- The bottom navigation uses equal-width destinations with icon and short visible labels. Active state must remain distinguishable without relying only on color.
- Primary navigation is never locked by onboarding. The Garden destination is an anchor for the completion prompt; advanced Lab controls may remain hidden only while the server onboarding state is active.

## Related
- `../README.md` describes the routed feature components hosted by the shell.
- `../ui/README.md` defines shared surfaces, controls, typography, and interaction states.
- `../../App.vue` owns routing and the persistent Lab lifecycle.
