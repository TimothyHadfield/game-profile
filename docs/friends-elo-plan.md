# Plan: Friends + Elo for the board/card games (steps 3 and 4) — 2026-12-18

## Tim's words
- 2026-12-18: "I want it to be more account-based so have like game data and whatnot in the menu, also something with making friends and whatnot would also be nice. I think maybe also making elos to certain games could be cool but we're just brainstorming."
- To the manager's ideas 8–10 (add friends by code, see their results + head-to-head, invite into a room; friends-only leaderboard per game; a rating per game, online vs people and challenge games vs rated computer levels) and the order (picture cards → sign-in/backup/Me → Friends → Elo): "alright do you recommended order".

**Status:** NOTHING IS BUILT. Steps 1 (Hub layout) and 2 (Google sign-in + cloud backup, `cloud-backup-plan.md`) are being built first; this plan needs step 2's sign-in and `profiles/{uid}`.

## REVISED after plan review (2026-12-18) — this section overrules the text below where they differ
1. **Phase 3a (build first): Friends without invites/head-to-head.** Codes, friendships, summaries (with name + photo), Friends tab showing each friend's played/wins/rating vs computers, and a friends leaderboard per game. Friends share a room's 2-digit code by text, as today.
2. **Rules spelled out:** friendship doc id = sorted uids joined by `_`; create only by a member as `by`, two different members, `status=='pending'`; update only by the non-`by` member, only `status`, only pending→accepted; delete by either member; list only with `array-contains` own uid. Decline keeps a `declined` doc the sender can't rewrite (no spam re-requests). `codes/{code}`: get only, never list; create only `uid==auth.uid` and code must equal `profiles/{uid}.code` (one per user). `summaries/{uid}`: owner write with a size cap; read by owner or accepted friend (`get()` on the pair doc). Build on the merged cloud-backup rules; rerun all existing emulator checks.
3. **Elo is stored as per-game deltas in each log record** (kit 2.1 does this now): rating = start + sum of deltas over the merged log, identical on every device. Kit's existing numbers stay (no silent change of a live feature).
4. **For now a rating counts only games vs the computer levels** (default; Tim's call to change). Games vs people are unrated until phase 4.
5. **Phase 4 (later, own plan step): Elo vs people + head-to-head + invites.** Needs `online.js` to reuse the Google sign-in instead of its own anonymous app per game (today a seat's uid differs per game and device: `online.js:246-262`), each player writing their own start rating into their own `joins` doc (host can't forge), team games excluded, leaving a rated room = loss, 1/(n−1) weight for the winner too, invites checked against the room's `hostUid`. Strangers from Find players: unrated by default (Tim's call).

## PHASE 4 REVISED (plan review 2026-12-30) — overrules point 5 above and the Elo/Invite text below. see "BUILT so far" below
Reviewer read the code and the Firebase SDK source; ran nothing. Line numbers are from that day.

**Design**
1. **Do NOT move online.js onto the Google sign-in.** It would replace the Google login (`online.js:258` signs in anonymously before auth restores), break rejoining (`:552`), put two devices of one account on one seat (`:487`, `:579`), and kill rooms on sign-out (`profile.js:983`). Seats stay anonymous. Signed-in players also write to a shared `matches/{matchId}` from the kit's existing Google app. `matchId` = game + code + the room's `createdAt` (online.js only exposes it). Each player claims with their own Google uid; the second claim requires an accepted friendship. Guest or old build = never claims = unrated.
2. **Each player writes only their own `say` (w/l/d) and starting rating;** it counts only when both agree, else "waiting for <name>". Must also be sent on resume (Checkers skips a game first seen finished after a reload, `app.js:668`).
3. **Log key = `matchId`, not the room code.** Codes repeat: `begin()` refuses a key equal to the last finished one (`profile.js:361`), so Splendor records nothing (`app.js:527`): a live bug, about 1 in 90 back-to-back online games. Also `Connect_Four/js/app.js:341`, `Checkers/js/app.js:1032`, `Splendor/js/app.js:526`.
4. **No help in rated games:** Connect Four `strict()` excludes online (`app.js:150`; hint `:453`, solver chips `:556`); Checkers coach (`:1677`).
5. **No computer may finish a rated game:** away seats go to a computer after 60 s (`online.js:1165-1182`); set `turnTimeoutSec: 0` once both claimed. Leaving writes your own loss first (a host leaving deletes the room, `:1318`; Connect Four then cancels, `:760`).
6. **No opponent uids in the log** (`cleanGame` drops them, `profile.js:255-277`, `:873`) and no friend results as `ed` (`eloOf` adds every `ed` to the computer rating, `:150`). Read both from `matches`.

**Double profile write** (cause reasoned, not measured): WebKit drops the write stream, Firestore resends, the resend is an update with a new `createdAt`, refused by `firestore.rules:260`; `ensureProfile` runs first (`profile.js:914`), so that whole first backup fails until the next sync. Fix: on refusal re-read and accept the doc if it exists; a profile error must not block the backup. Same flaw in `makeCode` (`Hub/index.html:1544`); match writes need the same handling.

**Cost:** rating + head-to-head = +4 writes, ~+10 reads per game, beside ~86 writes for the room itself; ~210 games a day before the 20,000-write cap. `matches` query (`array-contains` + `updatedAt`) needs a composite index.

**Cut:** multiplayer Elo (Splendor waits), the invite inbox (a shared link instead), the `hostUid` invite check.

**Build order** (each ships live; every test seen failing on old code first; rules + index deployed before code that uses them)
| Slice | Where | Proof |
|---|---|---|
| 1. Profile-write fix | kit, Hub, Connect Four, Checkers | stub commits, then refuses the resend: backup still finishes; same for `makeCode` |
| 2. `matchId`, log key fix, "Invite" share link (`?join=42&t=…`) | Connect Four, Checkers; key fix in Splendor | two games in a row on code 42 give two records; stale link to a reused code refused; 393 px lobby |
| 3. `matches` rules + index, head-to-head | Connect Four + Hub | emulator refuses non-friend, anonymous, writing the other's `say`, changing your own; two browsers: 1–0 / 0–1, same after reload and on a second device |
| 4. Friend rating | Connect Four + Hub | both devices agree; one-sided or conflicting results change nothing; leave = loss; hint hidden; old build or guest unrated |
| 5. Same wiring | Checkers, then Stratego, Battleship | repeat 3–4; `cost.mjs` before and after |

**BUILT so far**
- **Slice 1, live 2026-12-30** (kit 2.1.1): `_profile` 8a221a5, Hub 0816c25, Connect Four 9767a8b, Checkers e287bae. The Safari double send itself is still only reasoned; the fix is tested with a stub that commits and then refuses the resend.
- **Slice 2, live 2026-12-30** (online.js stamp c3c49b24): `_online` 310a1d7, Connect Four 666e9a8, Checkers 7adaad3, Splendor 3545aff. `test/invite.browsers.mjs` plays two games on code 42 (old Connect Four and Checkers fail it).
- **Slice 3, live 2026-12-30** (kit 2.2.0 `Profile.match`): rules block 12 + the `matches` index deployed (44 checks, 8 fail on the old rules): `_profile` 5d2e3e2, `_online` 938e479, Connect Four 7dfe166 (build 24), Hub 4f30bc0. `test/match.browsers.mjs`: two real browsers 1–0 / 0–1, same after reload and on a second device. The kit's own share of one game: Ann 2–3 reads, 1 write; Ben 4–5 reads, 3 writes, after the claim.
- **Slice 4, live 2026-12-30** (kit 2.4.0): `_profile` 9cd5381, Connect Four 28d99b1 (build 25), Hub 03e80f9. Start 1200, K 40 for 10 games, then 24. Whole share of the kit in one game: Ann 6 reads, 3 writes; Ben 4–5 reads, 3 writes. Then kit 2.4.1 (db3cd25, Back in laptop Chrome) and 2.4.2 (44cb696, Back on the leave box = Keep playing): Connect Four 997e297, Hub cbfec1d.
- **Slice 5, live 2026-12-30:** Checkers 380c16a then 590a66e (kit 2.4.2), Stratego 230e26e then 36ca34c, Battleship d811565 (v28), then b5a911f (v29, online.js a77165e1). Connect Four 706cde4 (build 29): a long friend name no longer cuts off the end line on the phone. Rated: American checkers, plain Classic Stratego, Classic Battleship without house rules. Invites only in Connect Four and Checkers. Also fixed in Battleship: a reload counted a finished online game twice. Tests and browser runs: `_online/progress.md`. **Phase 4 is done;** not checked: the live Google sign-in, two real phones.

**Tim's calls (defaults built, flag in report):** friend rating separate from the computer rating (yes); leaving a rated game = loss, silence counts for nobody (yes); only standard rules rated: 7×6 Connect Four, American checkers (yes; head-to-head counts every variant).

## What already exists (measured from the code, 2026-12-18)
- `_profile` 2.0 keeps a **local Elo against the computer levels** (`init({levels:[{id,name,rating}]})`, `Profile.levelRating`, only challenge-switch-independent rated games vs listed levels). Level ratings come from measured games between levels (README §1). Games without rated levels pass `elo:false`.
- Every game logs results locally (`gamelog:<game>`), with mode, level, players, opponents, challenge flag.
- `_online` rooms on th-board-games (Find players, 2-digit codes); players are Firebase Auth users.

## Answer
### Friends (step 3)
- **Friend code**: every signed-in player gets a short code (6 letters, no look-alikes) in `profiles/{uid}.code`, with a lookup doc `codes/{code} = {uid}` (create-once, owner only).
- **Add a friend**: type their code → `friendships/{a_b}` (ids sorted, so one doc per pair) `{members:[a,b], by:a, status:'pending', at}`. The other side sees it in Friends and taps Accept (`status:'accepted'`) or Remove (delete). Either can remove later.
- **What a friend sees**: `summaries/{uid}` written by the owner's kit on every sync: per game `{played, wins, rating, ratingN, last}` plus the last ~10 results (game, result, date). Readable only by accepted friends (rule: `get(/friendships/<sorted pair>).data.status == 'accepted'`). No full logs are ever shared.
- **Head-to-head**: online room results record each seat's uid (kit `_online` already knows them); the result line `opp: [uid…]` goes in the log, and the Hub counts wins/losses against each friend from the player's own log. Games before this change have no uids: head-to-head starts counting from the rollout.
- **Invite**: from a friend's row → pick a game → `invites/{friendUid}/items/{id} = {from, game, room, at}` (room made by that game's own online kit as today, via a link `…/<game>/?join=<code>`). The friend's Hub shows "Tim invited you: Catan · Join" for 30 minutes; old ones are deleted by the reader.
- **Hub Friends tab**: your code (copy button), add box, pending requests, friend list with each friend's top games + rating, head-to-head, invite button; and a **friends leaderboard** per game (you + friends, by rating, then wins).

### Elo (step 4)
- **One rating per game per player**, start 1000, shown as provisional ("1040?") until 10 rated games.
- **Vs computers**: the existing kit Elo (fixed level ratings, measured between levels). Only **challenge games** count for the shared rating (casual games stay casual, as Tim set up 12-14).
- **Vs people (online rooms)**: standard Elo, K = 40 for a player's first 20 rated games, then 24. Multiplayer: the winner is scored as beating each other seat; the others score a loss against the winner only (no comparisons between losers when the game only names a winner; games with a full finishing order use every pair, each pair weighted 1/(n−1)). Each client updates only its own rating, from the ratings all seats had at the start (stored in the room at start), so both sides compute the same numbers.
- **Where**: `ratings` live in the player's cloud log summary (`summaries/{uid}.games[g].rating`) and the local kit; the Hub Me tab shows them per game, the Friends leaderboard sorts by them.
- **Which games**: games with rated computer levels and/or online 1v1/multiplayer results with a winner (Catan, Backgammon, Reversi, Mancala, Checkers, Connect Four, Hearts & Spades, Cribbage, Dominion, Splendor, Yacht, Hold'em, …). Party/mini games and score sheets: no rating.

## Why this, not the alternatives
| Option | Why not |
|---|---|
| Friends by searching names | strangers can find you; Tim's rule: playing with strangers needs him. Codes keep it to people you tell. |
| Server-computed Elo (Cloud Functions) | needs the paid Blaze plan → costs money. Client Elo can be faked by a determined cheater; acceptable for friends; flagged. |
| One global rating across games | games differ too much; Tim said "elos to certain games". |

## How (build order, each shipped live on its own)
1. Rules + emulator tests for `codes`, `friendships`, `summaries`, `invites` (fail on old rules first; owner/friend-only; size limits).
2. Kit 2.2: friend code on first sign-in, summary write on sync, ratings in summary, `opp` uids for online results, `invite` API. Roll out like 2.1.
3. Hub Friends tab (design-taste; Tim owns wording/looks: plainest version, choices listed).
4. Elo for online human games (room stores start ratings; kit computes; shown in Me + Friends).

## Cost ($0, reasoned)
Per player per visit: 1 read of friendships list (query), ~1 read per friend summary (cached by `updatedAt`), 1 write per sync. 50 players × 20 friends × 2 visits ≈ 2k reads/day of 50k free. Invites: a few writes. The online rooms remain the real limit (cloud-backup plan).

## How this could be wrong
- Online kit may not keep a stable uid per player across devices unless they're Google-signed-in (anonymous auth gives a new uid per device): head-to-head and human Elo only work for signed-in players; signed-out seats play unrated.
- Firestore rule `get()` on the friendship doc costs a read per check (counted above).
- Multiplayer Elo with winner-only results is a simplification; it under-rewards strong second places.

## Tim's calls (defaults built, flag in report)
Friend code length/format; whether friends see your last 10 results; Elo start 1000 and K; provisional "?" marker; tab name "Friends".
