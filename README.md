# game-profile: a local player profile for the board game sites

Two small files, `profile.js` (~28 KB) and `profile.css`, give a game a **player profile**:
name + picture (16 original icons, shared by every game on the site), stats per game (games,
wins, losses, draws, per mode and per computer level, win streaks), a **local Elo** against the
computer levels, **achievements** (each game supplies its own list), a **Daily game** helper
(date-seeded random numbers, played today, daily streak) and a compact **"My stats" panel**.
Export / import as a JSON file.

Everything stays in `localStorage` on the player's device, $0. Since 2.1 a player who signs in with
Google also gets an automatic cloud backup (section 4); without sign-in there is no network at all.
Every storage access is wrapped in try/catch: with storage blocked (private mode, full, iframe)
the profile keeps working in memory until the page closes. Nothing ever throws into the game.

Demo: <https://timothyhadfield.github.io/game-profile/demo.html> · Tests: `npm test`

## 1. Copy it in

1. Copy `profile.js` to `js/profile.js` and `profile.css` to `css/profile.css`, **unchanged**
   (mark both `-text` in `.gitattributes`, like the other shared kits).
2. `<link rel="stylesheet" href="css/profile.css">`, then load the script either way (it sets `window.Profile`):
   - classic: `<script src="js/profile.js"></script>` before your app script
   - module: `import "./profile.js";` at the top of your module, then use `Profile`
3. Call `Profile.init({...})` once at start-up (below).
4. Put a button somewhere visible that calls `Profile.openPanel()`. Class `pf-open` gives it an
   avatar slot: `btn.innerHTML = Profile.avatarSVG(Profile.avatar, 28) + "My stats"`.
5. Call `Profile.recordResult({...})` **once** when a game ends (guard against Undo / re-render
   counting it twice, e.g. with a game id).
6. Optional: a Daily game. Build today's deal with `Profile.daily.rng()` and pass `daily: true`
   to `recordResult` for that game.

## 2. API

```js
Profile.init({
  game: "connect-four",               // a-z 0-9 - _ ; stats are stored under "profile:<game>"
  levels: [{ id: "easy", name: "Easy", rating: 1200 }, ...],   // the computer levels and their Elo
  achievements: [{ id, title, desc, test: ctx => bool }, ...], // test may throw: treated as false
  modes: { friends: { name: "2 players" }, online: { name: "Online" } },  // names in the panel; { hide: true } hides one
  daily: { title: "Daily game", onPlay: () => startDaily() },  // omit for no Daily tab
  elo: false,                         // no rating line in the panel (games without rated levels)
  draws: true | false,                // "Drawn" columns; omit = shown only once a draw is recorded
  name: "Tim",                        // used only if the profile has no name yet
  toast: true,                        // show the achievement banner (plays FX "ding" if game-fx is loaded)
  onUnlock: a => {}, onChange: what => {},   // what: result | me | import | reset | open | close
  now: () => new Date(),              // for tests
});

Profile.recordResult({ mode: "computer", level: "easy", won: true | false | null, draw, score, daily, extra, date, quiet })
// -> { unlocked: [{ id, title, desc }], elo: { before, after, change } | null, streak, daily: info | null }
//   won: null = a game with no winner of mine (pass-and-play), counted as played only.
//   level must be one of init's levels for the game to be rated. extra = anything your tests need.
//   date ("YYYY-MM-DD") + quiet: bring in older games without banners.
//   daily without a date: counts for the day its begin({ daily: true }) was first called, so past midnight is fine.

Profile.openPanel({ tab: "levels" | "awards" | "daily", edit }) / Profile.closePanel() / Profile.isOpen()
Profile.stats()        // a copy: games, wins, losses, draws, streak, bestStreak, byMode, byLevel, elo, ach, daily, recent, name, avatar
Profile.name, Profile.avatar, Profile.elo, Profile.storageBlocked, Profile.avatars, Profile.version
Profile.setName(s), Profile.setAvatar(id), Profile.avatarSVG(id, size)
Profile.levelRating(id)
Profile.export() -> JSON string; Profile.import(text) -> { ok, games, error }   // the panel has buttons for both
Profile.reset()        // this game's stats only
Profile.onChange(fn)   // returns an unsubscribe function

Profile.daily.date()            // "YYYY-MM-DD", the player's local day
Profile.daily.seed(day, salt)   // 32-bit seed: same for every player on that day of that game
Profile.daily.rng(day, salt)    // seeded Math.random replacement for building today's deal
Profile.daily.played(day), Profile.daily.result(day), Profile.daily.streak() -> { cur, best }, Profile.daily.info()
```

**Achievement test context** `ctx`: `{ stats, last, levels, daily }`. `last` is the game just
recorded: `{ mode, level, won, draw, result, score, daily, dailyNew, elo, extra }` (null when
`init` re-checks the list, so a newly added achievement that is already true unlocks quietly).

**Elo**: you start at 1200. K = 40 for your first 10 rated games, then 24; floor 100. Only games
against a listed computer level are rated. Give each level a rating from measured games between
the levels (score p between two levels → difference = 400·log10(p / (1 − p))).

**Panel**: phone = bottom sheet with tabs (Levels / Awards / Daily) and a fixed height, so nothing
jumps when you switch tabs; laptop (≥ 900 px wide) = a centred card with the sections side by
side; phone on its side = full-height card. Only the list inside scrolls, never the page. Tap your
name to change name and picture, export or import. Esc, ✕ or a tap outside closes it. Colours
come from the game's `--card --line --text --muted --accent --good --bad` variables.

**Storage**: `profile:me` (name + picture, shared by every game on the site) and
`profile:<game>` (that game's stats). Everything read back is cleaned (bad numbers → 0, unknown
fields dropped, at most 30 recent games and 120 daily days), so a hand-edited or old file can't
break the page.

### The phone's Back (2.3)
Back closes My stats and stays in the game; closing it any other way leaves no extra step behind. Games only swap the
file. A game that already adds its own history entry for the panel (Dominion, Hearts & Spades) is noticed and left alone.
Opened by the Hub's `?stats` link: Back returns straight to the Hub.

A game whose own sheets (Rules, a result) have no Back handling adds two lines:

```js
function openSheet(html) { …; done = Profile.backStep(closeSheet); }          // Back calls closeSheet
function closeSheet() { …; if (done) { const d = done; done = null; d(); } }  // closed another way: steps back
```
Check a game: copy `tools/back-check.mjs` to its `tools/` and call it from `tests/back-ui.mjs` (example at the top of the
file; Reversi, Backgammon and Monopoly have one). The kit's own check: `node test/back.page.mjs` (WebKit + Chrome).

## 3. Game log and challenge games (2.0)

One record per game, so the Stats tab can show win rate, range, trend over time, splits (players,
turn order, level, mode, rules, your own words) and averages. **Every game calls these:**

```js
Profile.init({ ...,
  log: {                                  // names for the Stats tab; all optional
    scoreName: "Points", othersName: "Best opponent", low: true /* low score wins */, roundsName: "Hands",
    seatTitle: "First deal", seats: { 1: "You dealt", 2: "They dealt" },   // default "Went first / 2nd / …"
    par: false | q => 0.5,                // an average player's win rate; default 1 / players. false = co-op
    note: "Counted apart. Quitting is a loss.",                            // under the switch
    x: { hand: { name: "Average hand", dp: 1, pct: false }, role: { name: "Role", words: { l: "Liberal" } } },
    // x = this game's own numbers (averaged) and words (words: {} or true -> you can filter by it)
  } });

Profile.begin({ key, slot, mode, level, players, seat, opp: [levels], variant, seed, daily, challenge })
//   when a game starts AND when it is picked up again. Same key as the open record = picked up; any other
//   key = the open game was abandoned (challenge: abort + loss). slot (default "g"): use "online" for rooms.
//   seat = place in the turn order, 1 = you started. challenge: leave out to follow the switch.
Profile.recordResult({ ..., log: { slot, score, others: [..], rounds, seat, players, opp, variant, help, x: {..}, abort } })
//   closes the open record. log: false = keep it out of the log. abort: true = given up (e.g. a Daily quit).
Profile.settle(resumable, slot)   // on load: false = nothing to pick up, so an open game was abandoned
Profile.abandon(slot)             // the player quit / threw the save away
Profile.cancel(slot)              // ended through no fault of the player (host closed the room): never a loss
//   begin() may be called on every redraw: same key = no-op that fills in what was missing; a finished key never reopens.
Profile.confirmQuit(slot, { title, ok, always })  // -> Promise<bool>; asks only if a challenge game is open;
                                  //   always: true asks for a normal game too ("Quit this game?", no line about a loss)
Profile.isChallenge(slot)         // turn undo / hints off; stays true on the end screen
Profile.used("undo")              // remembered on the open record
```

- Switch: `<div data-pf-challenge></div>` on the new-game screen (or `Profile.challengeHTML()` in a template;
  call `Profile.refreshChallenge()` after adding the empty div late). Off by default, remembered per game.
- Mark: `<span data-pf-mark></span>` in the game's header (or `Profile.markHTML()`).
- `?stats` in the page's address opens the Stats tab (the Hub links that way).
- A regular game left early is noted after 30 s of play and never counts as a loss.

**Storage**: `gamelog:<game>` (records), `gamelog:<game>:open` (games going on), `gamelog:<game>:challenge`
(the switch). About 170 characters per game. Safari and Chrome both give the whole site 5.2 million
characters (measured 2026-12-14), so ~30,000 games in all; one game keeps 3,000 in detail, then its oldest
regular games become totals. If storage is ever full, old details are dropped, never the newest game.
The old list of recent games (30 at most) comes in once, as regular games with only what was known.

## 4. Cloud backup and rating from the log (2.1)

Signed in with Google (once per browser; the whole site shares it), every game's log and stats copy
themselves to the free Firebase project **th-board-games** and come back after Safari wipes the device.
Not signed in = no network at all, exactly as before. The game itself needs **no code change**.

- Sign in: the account view (tap your name in My stats) has a "Back up my games" line. The popup opens
  inside the tap (PATTERNS.md: redirect never completes on GitHub Pages); the SDK loads when that view opens.
- Firestore: `games/{game}/users/{uid}/log/{YYYY-MM}` (that month's records as JSON text, UTC; months over
  ~450 KB spill into `{YYYY-MM}_2`…), `…/log/stats` (the stats record), `backup/{uid}` (private list of games
  with a backup), `profiles/{uid}` = `{ name, avatar, createdAt, updatedAt }` (name: the one set here, else the
  Google first name; any signed-in account can read it, for Friends later). Rules: `_online/firestore.rules` block 10.
- Sync: on load and ~1.5 s after each result: pull docs changed since the last visit (`updatedAt >`), merge by
  record id, then push the queued months + stats in one transaction. A device behind another pulls first.
  Offline: the queue stays in storage and goes later. Nothing is ever deleted in the cloud.
- **Merging (2.5)**: every game counts once (records have unique ids), and nothing ever goes down: totals, bests, days,
  awards and the rating's starting offset are the larger of what this browser and the cloud can show for. A blank browser
  ends with the cloud's numbers, a browser with its own games with both. If the merge made the totals larger than the
  cloud's (an older kit had sent smaller ones), they are sent back without waiting for a new game. Two devices that each
  played *before* the log existed (2.0) are the exception: those old games have no ids, so the larger side counts, never
  the sum. **A total never goes up without its records (2.5.1):** the browser keeps a mark per month whose records are all in
  the cloud (`pfcloud`, `sent`), and every other month goes along with the totals. The stats doc then carries `exact: 1`;
  `owe: { device: [how many, ended by] }` in it counts games an older kit put in its totals without sending the record, so
  that record isn't counted twice when it comes. `reset()` empties this browser only: with a backup, the next sync brings the games back.
- Budget guard: each browser stops at 1,500 reads / 300 writes a day (free tier: 50k / 20k) and resumes tomorrow.
- **Rating**: each rated game's record carries its rating change `ed` (its level is `l`). Rating shown =
  1200 + each device's pre-2.1 offset (once, `stats.elo.base`) + the sum of `ed` over the merged log, so every
  device shows the same number. Start, K and which games are rated are unchanged.
- Tests: `npm test` (merge, two devices offline, chunks, budget, signed out, rating; `test/mix.test.mjs`: this kit and
  2.4.3 side by side on two devices, plus random mixes, `ROUNDS=1500 SEED=7` for more; `PROFILE_JS=test/old/profile-2.4.3.js`
  runs them on the old kit); emulator page test:
  from `_online`, `firebase emulators:exec --only firestore,auth --project th-board-games "node <kit>/test/emulator.page.mjs"`
  (`?emu=host:authPort:firestorePort` in a page's address points it at the emulators).

```js
Profile.cloud.load()        // start loading the SDK (call when the account screen opens)
Profile.cloud.signIn()      // -> Promise<{ ok, message }>; call DIRECTLY in the tap handler, no await before it
Profile.cloud.signOut()     // games stay on the device
Profile.cloud.user          // { uid, name, email } | null
Profile.cloud.status        // off | loading | signed-out | syncing | ok | offline | paused | error
Profile.cloud.info()        // { user, status, error, ready, queued, last, today: { reads, writes } }
Profile.cloud.onChange(fn)  // fn(info) on sign-in/out and status changes; returns unsubscribe
Profile.cloud.sync()        // this page's game + anything queued
Profile.cloud.syncAll()     // every game in this browser + every game backed up before (the Hub)
Profile.cloud.summary()     // [{ game, played, wins, rating, ratingN, last }] from this browser's (synced) data
```

**The Hub's "Me" tab** (same origin, no game loaded, no `init` needed):

```js
<script src="profile.js?v=2.3.0"></script>
const C = Profile.cloud, box = document.querySelector('#me-backup');
function paint(i = C.info()) {
  box.innerHTML = i.user ? `Backed up · ${i.user.email} <button id="out">Sign out</button>`
                         : `<button id="in" ${i.ready ? '' : 'disabled'}>Back up my games</button>`;
  renderGames(C.summary());                       // played / wins / rating per game
}
C.onChange(i => { paint(i); if (i.status === 'ok') renderGames(C.summary()); });
C.load().then(() => { paint(); if (C.user) C.syncAll(); });
box.addEventListener('click', e => {               // signIn() runs inside the tap: the popup is allowed
  if (e.target.id === 'in') C.signIn().then(r => r.ok ? C.syncAll() : alert(r.message));
  if (e.target.id === 'out') C.signOut();
});
```

### Games between friends (2.2): `Profile.match`
An online game between two signed-in, accepted friends is also written to `matches/{matchId}` (rules: `_online`
block 12), each player with their own Google login. Both claim it as the game starts; at the end each adds their own
result, once. It counts only when both say the same. A guest, a stranger or an old build never claims: not counted.
Records and the friend rating are worked out from those docs (cache `pfmatches`), never from the game log.

```js
// on every online change, while both seats are people (only the first call per room does anything):
Profile.match.open({ id: snap.matchId, seat: snap.mySeat, v: 'rule set', std: true, early: moves < 5 })
Profile.match.finish(snap.matchId, 'w' | 'l' | 'd')   // on every finished snapshot; also after a reload
Profile.match.line(name)     // end screen: "You 2–1 Sam" / "Waiting for Sam" / '' (plain text)
Profile.match.state()        // null | { id, st: wait | on | off, std, opp, said, theirs, res, change, rating, n, rec }
Profile.match.vs(uid, game)  // { w, l, d, games }          Profile.match.rating(game) // { rating | null, n, w, l, d }
Profile.onChange(what => { if (what === 'match') repaint(); })
```
**Friend rating (2.4)**, apart from the rating against the computer: start 1200, K 40 for the first 10 games then 24,
from the two ratings written down when the game began. What a page must also do:
```js
Profile.match.open({ …, away })        // away: the other seat is offline now (then leaving costs nothing)
Profile.match.locked()                  // true = hide hints, solver, coach (also while it's still being found out)
online.noTakeover(Profile.match.live()) // no computer may take over a seat in a game that counts
Profile.confirmQuit('online')           // before every online.leave(): asks "Leave this game?", sends the loss first
Profile.markHTML('online')              // the "Rated" mark        Profile.match.ratings() // every game, for the Hub
```
Only offer `std: true` when all of that is wired. A closed page says nothing, so that game counts for nobody.
`std: false` = head-to-head only. `early: false` = may join a match, never start one. A result that can't be sent
waits in the browser (`pfmatches.q`). Cost per player: ~2 writes, ~6 reads. The Hub's `syncAll()` reads what changed.
Results are sent as transactions (plain requests), and while the page waits for something it also asks for the match
itself after 4, 12, 28 and 58 s: the listen stream was seen stalling in WebKit. After `close()` the kit listens 30 s more
for the other one's answer. The Rated mark goes once the match is decided.

## 5. Changelog
- **2.5.2** (2026-12-31): the backup failed on every try when games from two or more months were waiting (since 2.1: months were
  read and written in turn, and Firestore refuses a read after a write). The games stayed on the device; now they go up. The
  test servers enforce that rule now. 2.5.1 was never in a game. Games only swap the file.
- **2.5.1** (2026-12-31): a game that was in the totals but not among the cloud's records (it ended during a sync on 2.4.3,
  or was played after the login had dropped, or around a month change) was added again at every later sync. Now it is sent
  and counted once. The first visit after the update reads each game's backup once in full (reads only). 2.5.0 was never in
  a game. Games only swap the file.
- **2.5.0** (2026-12-31): totals can no longer shrink or double. Signing in on a second device keeps the first one's games
  from before the log; games not opened since an old kit are brought up to date before `syncAll()` sends them; two tabs of
  one game both count; the Daily streak is right when days were played on two devices; an abandoned challenge Daily is a
  loss on its own day; a Daily finished after midnight counts for the day it began; a game that ends during a sync is
  sent with the next one. Works next to 2.4.3 on another device. Games only swap the file.
- **2.4.3** (2026-12-30): a game's own menu that closes with `history.back()` just as a kit box opens (Checkers: Game >
  New game) no longer closes that box. The kit watches the game's `history.back()` / `go()` calls and waits for them
  (0.5 s at most), so only the phone's Back closes a box. Same for My stats opened from such a menu.
- **2.4.2** (2026-12-30): the phone's Back on the `confirmQuit` box closes it (= Keep playing) instead of leaving the site.
  Its answer comes once the box's own history entry is gone (0.5 s at most), so a game may change its history right after.
- **2.4.1** (2026-12-30): the kit listens for Back as soon as the file loads, not at `Profile.init`. In laptop Chrome a game
  whose own Back handler also closes My stats left one dead Back press. Load `profile.js` before the game's script.
- **2.4.0** (2026-12-30): friend rating: `match.locked / live / leave / ratings`, the rating on `match.line`, a "Rated" mark,
  `confirmQuit('online')` also guards a game against a friend. Games that only swap the file behave as before.
- **2.3.0** (2026-12-30): the phone's Back closes My stats instead of leaving the site; `Profile.backStep` for a game's
  own sheets; `confirmQuit(slot, { always: true })`; `tools/back-check.mjs`. Games that only swap the file get the first.
- **2.2.0** (2026-12-30): `Profile.match`, head-to-head records between friends (above). Games that only swap the file
  behave as before.
- My stats: one average row, not two equal ones, when a game's score is its number of rounds.
- **2.1.1** (2026-12-30): a refused first profile write no longer stops the backup (Safari can send a write twice;
  the second is refused because `createdAt` can't change): read it again once, then back up the games either way.

- **2.1.0** (2026-12-18): cloud backup under Google sign-in (above), `Profile.cloud`; rating = start + changes
  stored on each rated record (`ed`), the same on every device. Games only swap the files.

- **2.0.0** (2026-12-14): game log, challenge games, Stats tab (chart, filters, splits, averages, game list),
  Export / Import adds games together instead of replacing, `allGames()` + `exportAll()` for the Hub.
  Old stats untouched; a game that only swaps the files keeps working and still gets a basic log.
  Includes the tab-bar fix some games had as 1.1.1.

- **1.1.1** (2026-12-01): a tap on a panel tab no longer reaches the page's own `[data-tab]` handler (it blanked
  the page in Carcassonne, Coup, Exploding Kittens, Monopoly, Mystery Face, Risk and Texas Hold'em).
- **1.1.0** (2026-10-27): no empty "Vs the computer" heading for games without computer levels
  (Wavelength); "Drawn" columns hidden in games that can't draw (Clue): `init({ draws })`, by default
  shown only once a draw is recorded. Games already using 1.0.x need no code change.

- **1.0.1** (2026-10-27): one banner per game however many achievements unlock ("First win +3 more").
  Pilot game Connect Four uses it (button in the table's top-left corner, Daily game in New game).

- **1.0.0** (2026-10-27): first version. Name + 16 original avatars, per-game stats per mode and
  level, streaks, local Elo vs computer levels, achievements with banner, Daily helper
  (date-seeded RNG, played today, daily streak, 14-day strip), My stats panel (phone / laptop /
  landscape), export / import JSON, in-memory fallback when storage is blocked. Pilot: Connect Four.
