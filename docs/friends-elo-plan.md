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
