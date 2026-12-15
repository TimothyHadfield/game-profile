# Plan: automatic cloud backup of game data (all board/card games) — 2026-12-15

## Tim's words
- 2026-12-15: "yeah I really don't want any data being deleted even if I don't use the cite for 7 days. Also I don't want to manually export/backup data from the board and card games cite at all."
- Context: he asked whether storage is enough for full replays of games vs the new Expert computers (Catan plan, "Tracking" section).

**Status:** NOTHING IS BUILT. Waiting for Tim's go.

## Answer
Every game's log (and, later, Expert replays) copies itself automatically to the existing free Firebase project **th-board-games**, under Tim's Google account. He signs in once with Google; after that every finished game is saved to the cloud by itself. If Safari ever wipes the phone's copy, the next visit (one Google tap if the sign-in was wiped too) brings everything back. Bonus: phone and laptop share one log.

## Why this, not the alternatives
| Option | Survives Safari's 7-day wipe? | Tim does anything? | Notes |
|---|---|---|---|
| **Cloud copy under Google sign-in (recommended)** | yes, data lives in Firestore | one sign-in per device | Pattern already used on th-board-games (Mystery Face saved sets, 2026-11-06); $0 |
| Home Screen icon only | mostly (exempt from the 7-day rule) | must always open from the icon | Still lost if the phone is reset or Safari data is cleared |
| Anonymous cloud login | no: the anonymous ID itself is wiped with the data | nothing | Data becomes unreachable |
| Manual export | yes | yes | Tim refused |

## How
- `_profile` kit 2.1: after each `recordResult` (and each replay save), write that game's record to `games/{game}/users/{uid}/log/{gameId}` (one small doc per game; replays as their own doc, ≤ ~3 KB). On load, read anything missing locally and merge by game id (records already have unique ids `i`, so merging is exact and never double-counts).
- Offline or not signed in: works exactly as today; unsent games are sent later.
- Sign-in: one "Back up my games" Google button (popup opened directly in the tap; PATTERNS.md: redirect never completes on GitHub Pages). Placement and wording are Tim's call; plainest default: a line in "My stats" on each game and on the Hub.
- Security rules: read/write only by that uid, never anonymous; size and field limits; emulator tests must fail on the old rules first, then pass; deploy only after tests pass.
- Rolled out to all 30 games by re-copying the kit (README steps), with the kit's checks.

## Cost ($0, reasoned)
Firestore free tier: 1 GiB stored, 20k writes and 50k reads a day. Tim: ~1 write per finished game, a few reads per visit; 1,000 replays ≈ 3 MB. Online rooms already use the same project (~500 writes a Catan online game), still far below limits.

## How this could be wrong
- Google sign-in popup on iPhone Safari from GitHub Pages: worked for Mystery Face; check on Tim's phone once.
- If Safari wipes the sign-in too, one tap is needed to get data back (not zero actions, but no export).
- Two devices finishing games offline at the same time: merge by id handles it (test it).

## Questions for Tim (recommended answers)
a. Back up to the cloud under your Google account? · recommended: yes.
b. Go on building it before the Catan Expert, so nothing is lost from now on? · recommended: yes.
