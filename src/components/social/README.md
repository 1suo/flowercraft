# Social Component

## Scope
The Social hub renders server-owned pollen-league rankings, sequential tasks, notifications, referrals, and license qualification without sample data.

## Progression
- Pollen leagues: Sprout `0..499`, Bud `500..1999`, Bloom `2000..9999`, Eden `10000+`.
- Leaderboard ranks users by authoritative pollen descending. The top five are returned once as the highlighted block; 20-user pages begin at rank 6 so the first page never duplicates that block.
- Launch v2 tasks unlock sequentially: reach age 10, accept generations 1 and 3, place a flower in Garden, reach 100 cells, then mint a lineage. Definitions, stable claimed ids, legacy index migration, and projection live in the shared progression contract used by backend and development state. The client submits the displayed task id; claims are idempotent by that stable id, so retrying a lost response cannot claim the next task.
- `DailyTasks.vue` renders both recurring UTC-day `DAILY_QUESTS` (with progress bars and `claimDailyQuest` actions) and the 6 sequential onboarding milestones, refreshing the authoritative session when mounted and exposing Replay guidance as a quiet account action.
- `SocialHub.vue` provides sticky `TASKS`, `RANKS`, and `GUIDE` sub-tabs (`GuideView.vue`) so the V2 Field Guide is accessible to every production user.

## Referrals and Notifications
- Telegram bot `?start=<code>` links start the recipient's bot chat before its Play button opens the Mini App with the same referral code. Sync binds a direct inviter once; self-referral and rebinding are rejected.
- Both sides receive the shared economy contract's referral reward when the invitee reaches the configured accepted-generation threshold. Referral-purchase rewards are coins, never pollen. Qualification generations and the lifetime-license referral target come from that same contract; visible copy and server notifications do not restate those values independently. Each qualified invitee has one stable notification marker, so late referral binding and sync-time counter repair cannot increment qualification again.
- `ReferralProgram.vue` refreshes on mount, exposes a manual state-projected refresh action, and renders the bounded sanitized direct-invite roster with accepted-generation/qualification progress. The aggregate snapshot count remains authoritative when more rows exist than the returned roster limit.
- Verified special inviters `@i1991` and `@uvidimsyavseti` receive a bound VIP link; creator and valid invitee receive a lifetime license once.
- Notifications cover joins, rewards, milestones, licenses, payments, tasks, auctions, and acquisitions.

## Conventions
- All values come from the authenticated snapshot/API or shared executable economy/progression contracts. Task step totals derive from the task catalog, and leaderboard ranges derive from the active pollen league; outside Telegram, show authentication required rather than fabricated users or balances.
- Session refresh, daily/task claims, leaderboard paging/retry, notification loading/reads, and referral sharing consume the shared account action projection in both button state and handlers. Busy, authentication, page bounds, claimability, unread-count, referral-link, and Telegram sharing availability therefore resolve through one finite contract. Leaderboard and inbox loading/failure state belongs to the account store; empty copy appears only after a successful empty read, startup failure remains retryable inside the Social hub, and marking rows read settles any invalidated collection-loading state.
- Claims and sharing are green primary progress actions. Paging, marking read, and retries are neutral controls; an error container can carry red state without incorrectly presenting Retry as destructive. Stars/license qualification uses amber only where commerce is involved.
- The hub owns one sticky segmented navigation row and one scrolling content column inside the app shell. Child views must not add competing page headers or device safe-area padding.

## Related Components
- `../../../api/README.md`
- `../../store/README.md`
- `../market/README.md`
