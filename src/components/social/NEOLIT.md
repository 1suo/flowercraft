# Social Component

## Scope
The Social hub renders server-owned league rankings, sequential tasks, notifications, referrals, and premium qualification without sample data.

## Progression
- Point leagues: Sprout `0..499`, Bud `500..1999`, Bloom `2000..9999`, Eden `10000+`.
- Leaderboard pages contain 20 users from the current user's league; the top five are returned separately and highlighted.
- Tasks unlock sequentially: reach age 10, reach 100 cells, mint a lineage, then accept three generations. Claims are idempotent transactions.

## Referrals and Notifications
- Telegram `startapp` links bind a direct inviter once; self-referral and rebinding are rejected.
- Both sides receive 100 coins on first qualified activity. Five referrals reaching ten accepted generations grant lifetime premium.
- Verified special inviters `@i1991` and `@uvidimsyavseti` receive a bound VIP link; creator and valid invitee receive lifetime premium once.
- Notifications cover joins, rewards, milestones, premium, payments, tasks, auctions, and acquisitions.

## Conventions
- All values come from the authenticated snapshot/API. Outside Telegram, show authentication required rather than fabricated users or balances.

## Related Components
- `../../../api/NEOLIT.md`
- `../../store/NEOLIT.md`
- `../market/NEOLIT.md`
