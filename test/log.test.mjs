// The game log and challenge games (2.0). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const mem = new Map();
let blocked = false, limit = Infinity;
const size = () => [...mem].reduce((s, [k, v]) => s + k.length + v.length, 0);
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get() {
    if (blocked) throw new Error('SecurityError: storage blocked');
    return {
      getItem: k => (mem.has(k) ? mem.get(k) : null), removeItem: k => mem.delete(k),
      setItem: (k, v) => { const was = mem.get(k) || ''; if (size() - was.length + String(v).length > limit) throw new Error('QuotaExceededError'); mem.set(k, String(v)); },
      key: i => [...mem.keys()][i], get length() { return mem.size; },
    };
  },
});
const SRC = fs.readFileSync(process.env.PROFILE_JS || new URL('../profile.js', import.meta.url), 'utf8');
let clock = new Date(2026, 11, 14, 15, 0);
const CFG = () => ({ game: 'demo', levels: [{ id: 'easy', name: 'Easy', rating: 1000 }, { id: 'hard', name: 'Hard', rating: 1400 }], toast: false, now: () => clock,
  log: { x: { hand: { name: 'Average hand' }, role: { name: 'Role', words: { l: 'Liberal', f: 'Fascist' } } } } });
/** A fresh page: the same storage, nothing in memory (what a reload or a second tab is). */
const page = (extra) => { const G = { get localStorage() { return globalThis.localStorage; } }; new Function('window', SRC)(G); return G.Profile.init(Object.assign(CFG(), extra)); };
const fresh = extra => { mem.clear(); blocked = false; limit = Infinity; clock = new Date(2026, 11, 14, 15, 0); return page(extra); };
const pass = min => { clock = new Date(clock.getTime() + min * 60000); };
const play = (P, won, o = {}) => { P.begin({ level: 'hard', players: 2, seat: 1, challenge: false, ...o.begin }); pass(5); return P.recordResult({ mode: 'computer', level: 'hard', won, score: won ? 121 : 90, log: { others: [won ? 90 : 121], rounds: 9, x: { hand: 8 }, ...o.log } }); };

test('a finished game leaves one full record', () => {
  const P = fresh();
  P.begin({ key: 1, level: 'hard', players: 4, seat: 2, variant: 'to 61', seed: 77, challenge: false }); pass(12);
  P.used('undo');
  P.recordResult({ mode: 'help', level: null, won: true, score: 121, log: { others: [98], rounds: 9, x: { hand: 8.333, role: 'l' } } });
  const [g] = P.log();
  assert.equal(P.log().length, 1);
  assert.deepEqual({ ...g, i: 0, s: 0, e: 0 }, { i: 0, s: 0, e: 0, r: 'w', u: 720, m: 'computer', l: 'hard', n: 4, f: 2, v: 'to 61', k: 9, sc: 121, os: [98], sd: '77', h: 'undo', x: { hand: 8.33, role: 'l' } });
  assert.equal(g.e - g.s, 720);
  assert.equal(P.openGame(), null);
});

test('a game whose score is its rounds gets one average row, not two (Word Ladder, Same Word, Don\'t Say It)', () => {
  const rows = (P, name) => P._.statsHTML().split(`<tr><td>${name}</td>`).length - 1;
  let P = fresh({ log: { scoreName: 'Moves', low: true, par: false, roundsName: 'Moves', note: '' } });
  P.begin({ challenge: false }); pass(5); P.recordResult({ mode: 'friends', won: true, score: 7, log: { players: 2, rounds: 7, score: 7 } });
  assert.equal(rows(P, 'Moves'), 1); assert.equal(rows(P, 'Time played'), 1);
  P = fresh(); play(P, true);
  assert.deepEqual([rows(P, 'Score'), rows(P, 'Rounds')], [1, 1], 'other games keep both');
});

test('challenge game left for a new game: abort and a loss', () => {
  const P = fresh();
  P.begin({ key: 'a', level: 'hard', players: 2, challenge: true });
  assert.equal(P.isChallenge(), true);
  P.begin({ key: 'b', level: 'hard', players: 2, challenge: false });
  const [g] = P.log();
  assert.equal(g.r, 'a'); assert.equal(g.c, 1);
  assert.equal(P.stats().losses, 1, 'counts in the totals too');
  assert.deepEqual([P._.summarize(P.log()).l, P._.summarize(P.log()).aborts, P._.summarize(P.log()).rate], [1, 1, 0]);
  assert.equal(P.isChallenge(), false); assert.equal(P.openGame().key, 'b');
});

test('page closed and resumed: stays open, no abort, still a challenge game', () => {
  let P = fresh();
  P.begin({ key: 'a', level: 'hard', challenge: true }); pass(1);
  P = page(); P.settle(true);
  assert.equal(P.log().length, 0); assert.equal(P.openGame().c, 1);
  P.begin({ key: 'a', level: 'hard' });                    // the game picks its save up again
  assert.equal(P.isChallenge(), true); assert.equal(P.log().length, 0);
  P.recordResult({ level: 'hard', won: true, log: {} });
  assert.deepEqual(P.log().map(g => [g.r, g.c]), [['w', 1]]); assert.equal(P.stats().losses, 0);
});

test('page closed and discarded (the save is gone, or the player throws it away): abort and a loss', () => {
  let P = fresh();
  P.begin({ key: 'a', level: 'hard', challenge: true });
  P = page(); P.settle(false);
  assert.deepEqual(P.log().map(g => g.r), ['a']); assert.equal(P.stats().losses, 1);
  P.begin({ key: 'b', challenge: true }); P.abandon();
  assert.equal(P.log().length, 2); assert.equal(P.openGame(), null);
  P.settle(false); P.abandon();
  assert.equal(P.log().length, 2, 'nothing open: nothing recorded twice');
});

test('a regular game left early is noted, never a loss; under 30 s it is not noted', () => {
  const P = fresh();
  P.begin({ level: 'hard', challenge: false }); pass(0.2); P.abandon();
  assert.equal(P.log().length, 0);
  P.begin({ level: 'hard', challenge: false }); pass(3); P.abandon();
  assert.equal(P.log()[0].r, 'a'); assert.equal(P.stats().games, 0);
  const s = P._.summarize(P.log()); assert.equal(s.g, 0); assert.equal(s.quits, 1);
});

test('challenge and regular games are kept apart', () => {
  const P = fresh();
  play(P, true, { begin: { challenge: true } }); play(P, false); play(P, false);
  const f = kind => P._.summarize(P._.filterLog(P.log(), { kind }));
  assert.deepEqual([f('all').g, f('challenge').g, f('challenge').w, f('regular').g, f('regular').w], [3, 1, 1, 2, 0]);
});

test('the switch is off by default, remembered, and decides when begin() is not told', () => {
  let P = fresh();
  assert.equal(P.challengeOn(), false); P.begin({ key: 1 }); assert.equal(P.isChallenge(), false);
  P.setChallenge(true); P = page();
  assert.equal(P.challengeOn(), true); P.begin({ key: 2 }); assert.equal(P.isChallenge(), true);
  P.begin({ key: 3, mode: 'friends' }); assert.equal(P.isChallenge(), false, 'same-screen games have no "me" to challenge');
  assert.match(P.challengeHTML(), /checked/);
});

test('filters: players, seat, level and a word the game records; shown only when there is a choice', () => {
  const P = fresh();
  play(P, true, { log: { x: { role: 'l' } } });
  assert.doesNotMatch(P._.statsHTML(), /<select/);
  play(P, false, { begin: { players: 4, seat: 3 }, log: { x: { role: 'f' } } });
  const html = P._.statsHTML();
  assert.match(html, /data-pf-filter="players"/); assert.match(html, /data-pf-filter="seat"/); assert.match(html, /data-pf-filter="role"/);
  assert.doesNotMatch(html, /data-pf-filter="level"/);
  assert.equal(P._.filterLog(P.log(), { players: '4' }).length, 1);
  assert.equal(P._.filterLog(P.log(), { players: '4', seat: '1' }).length, 0);
  assert.equal(P._.filterLog(P.log(), { role: 'l' })[0].r, 'w');
  assert.match(html, /Liberal/);
});

test('30 games: rate, range, streaks, trend and the chart lines', () => {
  const P = fresh();
  for (let i = 0; i < 30; i++) play(P, i < 15 ? i % 5 === 0 : i % 5 !== 0);   // 3 of 15, then 12 of 15
  const s = P._.summarize(P.log());
  assert.equal(s.g, 30); assert.equal(s.w, 15); assert.equal(s.rate, 0.5); assert.equal(s.par, 0.5);
  assert.ok(Math.abs(s.range[0] - 0.332) < 0.005 && Math.abs(s.range[1] - 0.668) < 0.005, 'Wilson 95%: ' + s.range);
  assert.deepEqual([s.trend.n, s.trend.first, s.trend.last], [15, 0.2, 0.8]); assert.ok(s.trend.sure > 0.99);
  assert.equal(s.cur, 4); assert.equal(s.best, 4); assert.equal(s.worst, -5);
  const p = P._.series(P.log(), 'win');
  assert.equal(p.length, 30); assert.equal(p[8].a, null); assert.equal(p[9].a, 20); assert.equal(p[29].a, 80); assert.equal(p[29].b, 50);
  assert.match(P._.statsHTML(), /Improving/);
  assert.ok(Math.abs(P._.better(5, 10, 5, 10) - 0.5) < 0.001);
});

test('500 games: all kept, all counted, small and quick', () => {
  const P = fresh();
  for (let i = 0; i < 500; i++) play(P, i % 3 === 0, { begin: { challenge: i % 10 === 0 } });
  assert.equal(P.log().length, 500); assert.equal(P._.summarize(P.log()).g, 500);
  const per = mem.get('gamelog:demo').length / 500;
  assert.ok(per < 190, 'characters per game: ' + per);
  const t = Date.now(); P._.statsHTML(); assert.ok(Date.now() - t < 500);
  assert.equal((P._.statsHTML().match(/class="pf-g"/g) || []).length, 20, 'the list starts short');
});

test('past the cap the oldest regular games become totals; challenge games keep their details', () => {
  const P = fresh(), n = P._.MAX_LOG;
  const g = []; for (let i = 0; i < n; i++) g.push({ i: 'g' + i, e: 1e9 + i, r: 'w', c: i === 0 ? 1 : 0 });
  mem.set('gamelog:demo', JSON.stringify({ v: 1, g, old: { g: 0, w: 0, l: 0, d: 0 } }));
  play(P, false);
  assert.equal(P.log().length, n); assert.equal(P.log()[0].i, 'g0');
  assert.deepEqual(JSON.parse(mem.get('gamelog:demo')).old, { g: 1, w: 1, l: 0, d: 0 });
});

test('storage full: the newest game is still saved', () => {
  let P = fresh();
  for (let i = 0; i < 200; i++) play(P, true);
  limit = size() + 60;
  play(P, false, { log: { x: { hand: 12 } } });
  limit = Infinity; P = page();
  assert.equal(P.log().at(-1).r, 'l'); assert.ok(P.log().length < 200 && P.log().length > 100);
});

test('storage blocked: log and challenge game work until the page closes', () => {
  fresh(); blocked = true;
  const P = page();
  P.begin({ key: 1, challenge: true }); P.begin({ key: 2, challenge: false });
  play(P, true);
  assert.equal(P.log().length, 2 ); assert.equal(P._.summarize(P.log()).aborts, 1);
  blocked = false;
});

test('a save from 1.1 loses nothing: totals stay, the recent list comes in as regular games, once', () => {
  mem.clear(); blocked = false;
  const old = { v: 1, games: 50, wins: 30, losses: 20, draws: 0, streak: 1, bestStreak: 6, byMode: {}, byLevel: {}, elo: { rating: 1300, peak: 1310, games: 50 }, ach: {}, daily: { days: {} }, first: '2026-10-01',
    recent: [{ t: '2026-12-10', mode: 'computer', level: 'hard', r: 'w', score: 121, elo: 1300 }, { t: '2026-12-09', mode: 'help', level: null, r: 'l', score: null, elo: null }] };
  mem.set('profile:demo', JSON.stringify(old));
  let P = page();
  assert.equal(P.stats().games, 50); assert.equal(P.stats().elo.rating, 1300);
  assert.deepEqual(P.log().map(g => [g.r, g.z, g.m, g.c, g.u, g.n]), [['l', 1, 'computer', undefined, undefined, undefined], ['w', 1, 'computer', undefined, undefined, undefined]]);
  assert.match(P._.statsHTML(), /Plus 48 older games/);
  P = page(); assert.equal(P.log().length, 2, 'only once');
});

test('begin() can be called on every redraw: details are filled in later, a finished game never reopens', () => {
  let P = fresh();
  P.begin({ key: 'room1', challenge: true, slot: 'online' }); P.begin({ key: 'room1', slot: 'online', seat: 2, players: 4 });
  assert.equal(P.openGame('online').f, 2); assert.equal(P.openGame('online').c, 1);
  P.recordResult({ mode: 'online', won: true, log: { slot: 'online' } });
  assert.equal(P.begin({ key: 'room1', slot: 'online' }), null); P = page(); assert.equal(P.begin({ key: 'room1', slot: 'online' }), null);
  assert.equal(P.log().length, 1); assert.equal(P.log()[0].n, 4);
  assert.ok(P.begin({ key: 'room2', slot: 'online' }));
});

test('the host closes the room: not your loss, even in a challenge game', () => {
  const P = fresh(); P.begin({ key: 'r', slot: 'online', challenge: true }); pass(5); P.cancel('online');
  assert.equal(P.stats().losses, 0); assert.equal(P._.summarize(P.log()).g, 0); assert.equal(P.openGame('online'), null);
});

test('elo: false keeps the level table but no rating, and no awards tab without awards', () => {
  const P = fresh({ elo: false }); play(P, true);
  assert.deepEqual(P.stats().byLevel.hard, { g: 1, w: 1, l: 0, d: 0 }); assert.equal(P.stats().elo.games, 0);
  assert.doesNotMatch(P._.panelHTML(), /Elo|data-tab="awards"/);
});

test("a game whose own rule makes leaving a loss (Daily, rated games): the log and the totals agree", () => {
  const P = fresh(); P.begin({ key: 1, challenge: false }); P.recordResult({ level: 'hard', won: false, daily: true, log: { abort: true } });
  assert.equal(P.stats().losses, 1); assert.deepEqual([P.log()[0].r, P._.summarize(P.log()).l, P._.summarize(P.log()).quits], ['a', 1, 0]);
});

test('two tabs with the same game: one record; a new game in one tab does not end the other one twice', () => {
  const A = fresh(); A.begin({ key: 'a', challenge: true });
  const B = page(); B.begin({ key: 'a' });
  A.recordResult({ won: true, log: {} }); const r = B.recordResult({ won: true, log: {} });
  assert.equal(r.dup, true); assert.equal(A.log().length, 1); assert.equal(page().stats().games, 1);
  A.begin({ key: 'c', challenge: true }); const C = page(); C.begin({ key: 'd', challenge: true });
  A.abandon();
  assert.equal(C.openGame().key, 'd', "leaving the old tab leaves the new tab's game alone"); assert.equal(C.log().length, 2);
});

test('export and import: two devices put together, a game in both counts once', () => {
  const P = fresh(); play(P, true); play(P, false); const phone = P.export();
  const L = fresh(); play(L, true, { begin: { challenge: true } });
  const r = L.import(phone);
  assert.deepEqual([r.ok, r.added], [true, 2]); assert.equal(L.log().length, 3);
  assert.deepEqual([L.stats().games, L.stats().wins, L.stats().losses], [3, 2, 1]);
  L.import(phone); assert.equal(L.log().length, 3); assert.equal(L.stats().games, 3);
  assert.equal(L.import('{"kit":"x"}').ok, false);
});

test('the Hub sees every game: totals and challenge games', () => {
  let P = fresh(); play(P, true); play(P, false, { begin: { challenge: true } });
  P = page({ game: 'other' }); play(P, true);
  const all = P.allGames();
  assert.deepEqual(all.map(g => [g.game, g.games, g.wins, g.challenge.g, g.challenge.w]).sort(), [['demo', 2, 1, 1, 0], ['other', 1, 1, 0, 0]]);
  assert.ok(JSON.parse(P.exportAll()).logs.demo.g.length === 2);
});

test('names and words from a file are escaped in the panel', () => {
  const P = fresh(); play(P, true, { begin: { variant: '<img src=x>' } }); play(P, true, { begin: { variant: 'b' } });
  assert.doesNotMatch(P._.statsHTML(), /<img/);
});
