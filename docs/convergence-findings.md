# Convergence test findings (task 4.8)

Found by `pnpm test:convergence` (LLD 12). Not fixed in 4.8: listed for tasks 4.6 (conflict polish) and 4.7 (reconnect hardening). Both are the same missing feature: CLAUDE.md rule 18 describes it, but `applyRemoteElements` in `apps/web/lib/store/editor-store.ts` only skips elements in `activeIds`; it neither remembers what it skipped nor lets a deletion through.

Run: 200 seeds, 4 clients, 1.5 s of edits per seed, full chaos. Result: **20/200 seeds pass**; all 180 failures carry only the two labels below (no divergence, persisted mismatch, lost write other than F1, early saved, viewer edit or unexpected error). Chaos covered: 146 pauses, 210 drops, 139 role changes (49 with the notification lost), 43 save outages, 44 server restarts (24 abrupt), 9 deleted canvases, 12 removals.

## F1. A gesture's release does not bump above the remote versions it held back

- **Label:** `KNOWN-RULE18: RELEASE_NOT_ABOVE_HELD_REMOTE` (invariant a, no lost writes).
- **Rule broken:** CLAUDE.md rule 18: "While an element is in `activeIds`, remote changes to it are held back but the highest remote version is remembered, so the local release bumps above it."
- **What happens:** during a move, resize or text edit, a remote update with a higher version is skipped. The gesture's commits bump from the **stored** (older) version, so the release can be at or below the version it skipped. At equal versions the nonce tie-break (LLD 3.2) decides, so either the gesture's result is silently lost everywhere, or it wins over a newer edit it never saw. The scenes still converge; the user's drag simply does not stick.
- **Seeds:** 180 of 200 (e.g. `--seed 1`, reproduces 5/5). It fires whenever a gesture holds back a newer remote edit of the same element.
- **Smallest reproduction (store only, deterministic):** two stores A and B on the same scene with rectangle X at v1. A: `beginMove(["X"])`. B: `commit([{ ...X, x: 50 }])` (X v2). A: `applyRemoteElements([X v2])` is held back (X is in A's activeIds). A: `updateMove({ dx: 10, dy: 0 })`, `endMove()`: A commits X **v2** (verified; bumped from its stored v1), equal to the held-back v2, so the nonce tie-break picks the winner. Expected by rule 18: v3.
- **Over the network:** `pnpm test:convergence --seed 1 --clients 2 --no-chaos` usually shows it (timing-dependent).
- **For:** 4.6.

## F2. A remote deletion is lost to a local gesture (deleted element comes back)

- **Label:** `KNOWN-RULE18: REMOTE_DELETE_LOST_TO_GESTURE` (invariant 3, no deleted element came back).
- **Rule broken:** CLAUDE.md rule 18: "A remote deletion wins over a local gesture."
- **What happens:** user A drags (or resizes, or types into) element X while user B deletes it. The tombstone reaches A while X is in `activeIds`, so it is held back like any other update. A's next gesture commit (a higher version, alive) beats the tombstone on the server and everywhere else: X comes back for everyone.
- **Seeds:** 14 of 200: 22 26 40 62 69 76 95 113 128 130 131 151 153 193 (`--seed 22` reproduces 3/5).
- **Smallest reproduction (store only, deterministic):** store A with rectangle X at v1. A: `beginMove(["X"])`. A: `applyRemoteElements([{ ...X, version: 2, isDeleted: true }])` is held back. A: `updateMove({ dx: 10, dy: 0 })`, `endMove()`: A commits X **v2, alive** (verified), tied with the tombstone, so the nonce decides; every further throttled commit of a longer drag bumps again (v3, v4 ...) and then always beats the tombstone. Expected by rule 18: the deletion wins and the gesture is cancelled.
- **Over the network:** 2 clients, no chaos: `pnpm test:convergence --seed 19 --clients 2 --no-chaos` (one client moves X, the other deletes it; trace shows `heldBack ... isDeleted: true`, then `move` commits v3 to v6).
- **For:** 4.6 (with the conflict notice) and 4.7 (also on reconnect: the merge in `onRoomState` goes through `applyRemoteElements` too).

## Not bugs (reported as metrics)

- **Concurrent edits that beat a delete** (`concurrentEditRevivals`): an edit made without ever seeing the tombstone, at a higher version or winning the equal-version tie-break. Allowed by LLD 3.2; worth a product decision in 4.6 if "delete always wins" is wanted.
- **Detached arrows** (`detachedArrows`, up to 5 per seed): live arrows whose bound shape was deleted, or whose endpoint is off the anchor after concurrent moves. Not checked by the merge rule.
- **Role window** (`roleWindowMs`): from the database change to the client seeing `role_changed`. The server applies it within about 300 ms (the re-check interval in the harness), but a paused client sees it only when it resumes, so the maximum is around the pause length.

## Harness checked against broken code

| Mutation                                                               | Caught by                                                                                                                                                |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flip the nonce comparison in `common/merge.ts` (both sides)            | Nothing, correctly: client and server still share one deterministic tie-break, so everything converges                                                   |
| Flip it on the server only (`rooms/scene.ts`)                          | b saved-is-true (28 of 30 seeds), 1 identical scenes (20), 2 persisted scene (15)                                                                        |
| WsAdapter ignores the ack (`lastAck` not compared)                     | b saved-is-true (21 of 30 seeds)                                                                                                                         |
| The server lets a viewer's `elements_update` through (`connection.ts`) | c roles enforced (3 of 40 seeds: only messages in flight at a notified downgrade reach the server, because the client store refuses viewer edits itself) |

All mutations were reverted after the runs.
