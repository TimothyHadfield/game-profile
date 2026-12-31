# Plan: automatic cloud backup of game data (all board/card games) — 2026-12-15

## Tim's words
- 2026-12-15: "yeah I really don't want any data being deleted even if I don't use the cite for 7 days. Also I don't want to manually export/backup data from the board and card games cite at all."
- Context: he asked whether storage is enough for full replays of games vs the new Expert computers (Catan plan, "Tracking" section).

**Status:** BUILT 2026-12-18 as kit 2.1.0 (Tim said yes to a and b on 12-18). Differences from this plan: one stats doc per game (`log/stats`) next to the month chunks, a private `backup/{uid}` game list (so a wiped device finds every game), chunk data stored as JSON text (keeps Firestore's per-field indexing out). `tools/export.mjs` not built yet.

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

## Built to scale and to analyze (Tim 12-15: "good for quickly analyzing many games and also having many other people start using the cite?")
- **Packed, not one doc per game.** Games are stored in chunk docs (`.../log/{year-month}` and `.../replays/{chunk}`, each ≤ ~500 KB, well under Firestore's 1 MiB doc limit). A visit reads only chunks changed since the last sync (`updatedAt` > last sync), usually 0–1 reads. One doc per game would cost ~1,000 reads per new device for a 1,000-game log; packed it is ~10.
- **Writes:** one chunk write per finished game (batched if several finish offline).
- **Analysis is not done in Firestore** (it has no real querying for stats). `tools/export.mjs` pulls the data into one local JSON/CSV file (Node + a Firebase admin key kept out of the repo: laptop file or a GitHub Actions secret), then analysis runs on that file in seconds: Tim's own log, all players' games vs each Expert build, replays for the exploit search. Expert *training* never needs this: it uses arena games.
- **Many users:** each person's data is private to their own Google account (rules: owner only). People who don't sign in keep today's device-only log. Using other people's games for analysis or training is Tim's call (would need a line telling players); default: only Tim's own games are analyzed.
- **Budget guard:** the kit counts its own reads/writes and stops syncing for the day before free limits (it catches up later), so it can never cost money; billing stays off.

## Cost ($0, reasoned)
Firestore free tier: 1 GiB stored, 20k writes and 50k reads a day. Per player: ~1 write per finished game, 0–2 reads per visit; 1,000 replays ≈ 3 MB. Backup alone fits roughly **hundreds of daily players** (e.g. 300 players × 20 games/day = 6k writes; storage 1 GiB ≈ 300k replays). **The real limit is online rooms on the same project:** ~500 writes per online Catan game → ~40 online games a day uses the whole 20k. If many people start playing online, that (not backup) is what needs a second free project or a lighter online design; flagged, not planned here.

## How this could be wrong
- Google sign-in popup on iPhone Safari from GitHub Pages: worked for Mystery Face; check on Tim's phone once.
- If Safari wipes the sign-in too, one tap is needed to get data back (not zero actions, but no export).
- Two devices finishing games offline at the same time: merge by id handles it (test it).
- **2.5.0 (2026-12-31), after the code review:** the merge could shrink totals on a second sign-in; fixed (README section 4,
  "Merging"). Checked in Node on a stand-in for the cloud, old and new kits side by side, 1,500 random mixes. **NOT verified:**
  the live Google account, two real devices, a browser. Known: a phone still on 2.4.3 keeps its own old faults until its
  games are updated; what it sends up small is put right by the first 2.5.0 device that syncs.
- **2.5.1 (2026-12-31), after an outside critic:** 2.5.0 (never in a game) added a game again at every sync when it was in the
  totals but not in the cloud's records. Now months the cloud may lack are always sent along (README section 4). Checked in
  Node: the critic's three cases, a month too big for one document, 1,000 random runs of 2-3 devices (every total exact).
  **Known:** games that two open tabs of 2.4.3 had already lost from the totals before the update stay lost there (their
  records are in the log). **NOT verified:** as above.

## Questions for Tim (recommended answers)
a. Back up to the cloud under your Google account? · recommended: yes.
b. Go on building it before the Catan Expert, so nothing is lost from now on? · recommended: yes.
