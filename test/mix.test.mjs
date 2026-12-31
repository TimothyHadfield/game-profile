// Totals, ratings and bests over several devices, tabs and kit versions (review of 2026-12-31). Run: npm test
// OLD is the kit all games had before 2.5.0. PROFILE_JS=test/old/profile-2.4.3.js runs the old kit as "new": see them fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const NEW = fs.readFileSync(process.env.PROFILE_JS || new URL('../profile.js', import.meta.url), 'utf8');
const OLD = fs.readFileSync(new URL('./old/profile-2.4.3.js', import.meta.url), 'utf8');
let clock = new Date(2026, 11, 18, 15, 0);
const at = (d, h = 12, m = 0) => { clock = new Date(2026, 11, d, h, m); };
const pass = min => { clock = new Date(clock.getTime() + min * 60000); };
const LEVELS = [{ id: 'easy', name: 'Easy', rating: 1000 }, { id: 'hard', name: 'Hard', rating: 1400 }];
const USER = { uid: 'u1', displayName: 'Tim', email: 't@example.com', isAnonymous: false };

/** Firestore stand-in, as in cloud.test.mjs; S.during runs once inside the next commit. */
function server() {
  const docs = new Map(), idx = new Map(), prof = new Map(); let tick = 0;
  const S = { docs, offline: false, during: null, writes: 0 };
  const net = () => { if (S.offline) throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
  S.adapter = () => ({
    async changed(g, uid, since) { net(); const pre = `${g}/${uid}/`; return [...docs].filter(([k, v]) => k.startsWith(pre) && (!since || v.t[0] > since[0])).map(([k, v]) => ({ id: k.slice(pre.length), ...v })); },
    async txn(g, uid, fn) {
      net(); const staged = [];
      await fn(async id => { const v = docs.get(`${g}/${uid}/${id}`); return v ? { id, ...v } : null; }, (id, o) => staged.push([id, o]));
      if (S.during) { const f = S.during; S.during = null; f(); }
      const t = [++tick, 0]; staged.forEach(([id, o]) => { S.writes++; docs.set(`${g}/${uid}/${id}`, { data: o.data, n: o.n, more: o.more || 0, by: o.by || '', t }); });
    },
    async index(uid) { net(); return idx.get(uid) || []; },
    async addIndex(uid, g) { net(); idx.set(uid, [...new Set([...(idx.get(uid) || []), g])]); },
    async profile(uid, want) { net(); if (!prof.has(uid)) { prof.set(uid, { ...want }); return { ...want, created: true }; } return prof.get(uid); },
    async setProfile(uid, o) { net(); prof.set(uid, { ...prof.get(uid), ...o }); },
  });
  S.stats = (g = 'demo') => JSON.parse(docs.get(`${g}/u1/stats`).data);
  S.recs = (g = 'demo') => [...docs].filter(([k]) => k.startsWith(g + '/') && !k.endsWith('stats')).flatMap(([, v]) => JSON.parse(v.data));
  return S;
}
/** A page of the game in a browser (mem = its storage). init: false = the Hub. */
function page(mem, src = NEW, extra = {}) {
  const ls = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i], get length() { return mem.size; } };
  const G = { localStorage: ls }; new Function('window', src)(G);
  if (extra.init !== false) G.Profile.init(Object.assign({ game: 'demo', levels: LEVELS, toast: false, daily: true, now: () => clock }, extra));
  return G.Profile;
}
const signIn = async (P, srv) => { P.cloud._use(srv.adapter(), USER); await P.cloud.sync(); return P; };
const sync = async (...ps) => { for (const p of ps) { const r = await p.cloud.sync(); assert.equal(r.ok, true, p.cloud.info().error); } };
const play = (P, won = true, o = {}) => { P.begin({ level: 'hard', players: 2, challenge: false }); pass(5); return P.recordResult({ mode: 'computer', level: 'hard', won, ...o }); };
const tot = P => { const s = P.stats(); return [s.games, s.wins, s.losses]; };
/** 200 games from before the log (kit 1.x): totals, a rating, the recent 30. */
const past = (n = 200, w = 120, rating = 1400, recent = 30) => JSON.stringify({ v: 1, games: n, wins: w, losses: n - w, draws: 0, streak: 0, bestStreak: 9, byMode: { computer: { g: n, w, l: n - w, d: 0 } },
  byLevel: { hard: { g: n, w, l: n - w, d: 0 } }, elo: { rating, peak: rating + 50, games: n }, ach: {}, daily: { days: {} }, first: '2026-10-01',
  recent: Array.from({ length: Math.min(recent, n) }, (_, k) => ({ t: '2026-10-' + String(28 - Math.floor(k / 2)).padStart(2, '0'), mode: 'computer', level: 'hard', r: k % 2 ? 'w' : 'l', score: k, elo: rating })) });
const withPast = (...a) => new Map([['profile:demo', past(...a)]]);

test('1: one game played before signing in on a wiped device: the old totals stay, on the device and in the cloud', async () => {
  at(18); const srv = server();
  const A = page(withPast()); play(A); await signIn(A, srv);
  assert.deepEqual(tot(A), [201, 121, 80]);
  const B = page(new Map()); play(B); await signIn(B, srv);
  assert.deepEqual(tot(B), [202, 122, 80]); assert.equal(srv.stats().games, 202);
  assert.equal(B.stats().byLevel.hard.g, 202); assert.equal(B.stats().byMode.computer.g, 202);
  assert.equal(B.stats().elo.games, 202); assert.equal(B.stats().bestStreak, 9);
  await sync(B, A, B, A);
  assert.deepEqual(tot(A), [202, 122, 80]); assert.deepEqual(tot(B), [202, 122, 80]);
  assert.equal(A.stats().elo.rating, B.stats().elo.rating);
});

test('2: a rating from before 2.1 survives a first sync run by the Hub, and comes back on a new device', async () => {
  at(18); const srv = server();
  const lap = page(new Map()); play(lap); await signIn(lap, srv); const ed = lap.log()[0].ed;
  const mem = withPast(50, 40, 1500), hub = page(mem, NEW, { init: false });
  hub.cloud._use(srv.adapter(), USER); await hub.cloud.syncAll();
  const row = hub.cloud.summary()[0]; assert.equal(row.rating, 1500 + ed); assert.equal(row.played, 51);
  const N = page(new Map()); await signIn(N, srv);
  assert.equal(N.stats().elo.rating, 1500 + ed); assert.deepEqual(tot(N), [51, 41, 10]);
  assert.equal(page(mem).log().length, 31, 'the old list of recent games came in too, once');
});

test('2b: the cloud still has the raw stats an old Hub sent: the rating is restored from them, once', async () => {
  at(18); const srv = server(), mem = withPast(50, 40, 1500), hub = page(mem, OLD, { init: false });
  hub.cloud._use(srv.adapter(), USER); await hub.cloud.syncAll();
  const N = page(new Map()); await signIn(N, srv); assert.equal(N.stats().elo.rating, 1500); assert.deepEqual(tot(N), [50, 40, 10]);
  const X = page(mem); await signIn(X, srv); play(X); await sync(X, N, X, N);   // the phone itself, updated: same offset, not a second one
  assert.equal(X.stats().elo.rating, 1500 + X.log().at(-1).ed); assert.equal(N.stats().elo.rating, X.stats().elo.rating);
  assert.deepEqual(tot(N), [51, 41, 10], 'its old recent games were in the totals already'); assert.deepEqual(tot(X), [51, 41, 10]);
});

test('7: the same game in two tabs: every game counts; name and picture too', () => {
  at(18); const mem = new Map(), a = page(mem), b = page(mem);
  play(a); play(b); play(b, false); play(a);
  const s = page(mem).stats(); assert.deepEqual([s.games, s.wins, s.losses, s.byLevel.hard.g], [4, 3, 1, 4]); assert.equal(s.elo.games, 4);
  a.setName('Ann'); b.setAvatar('owl'); assert.deepEqual([page(mem).name, page(mem).avatar], ['Ann', 'owl']);
  // a reset in one tab is not undone by the other
  b.reset(); play(a); assert.equal(page(mem).stats().games, 1);
});

test('7b: a tab still open with the old kit saves over the new one: the new one puts the games back', () => {
  at(18); const mem = new Map(), o = page(mem, OLD), n = page(mem);
  play(n); play(n); play(o, false);          // the old tab saves its own copy: 1 game
  play(n); assert.deepEqual(tot(page(mem)), [3, 3, 0].map((v, k) => (k === 0 ? 4 : k === 2 ? 1 : v)));
});

test('8: Dailies and wins on laptop and phone in turn: both show the whole streak', async () => {
  at(10); const srv = server(), L = page(new Map()), F = page(new Map());
  play(L); play(F); await signIn(L, srv); await signIn(F, srv); await sync(L);
  for (let d = 11; d <= 16; d++) { at(d); const p = d % 2 ? L : F; await sync(p); play(p, true, { daily: true }); await sync(p); }
  await sync(L, F);
  for (const p of [L, F]) { assert.deepEqual(p.daily.streak(), { cur: 6, best: 6 }); assert.equal(p.stats().streak, 8); assert.equal(p.stats().bestStreak, 8); }
  at(17); play(F, false); await sync(F, L); assert.equal(L.stats().streak, 0, 'a loss on the phone ends it on the laptop'); assert.equal(L.stats().bestStreak, 8);
});

test('8b: a Daily streak longer than the days kept (120) goes on, and a best is never lowered', async () => {
  const days = {}; let t = new Date(2026, 11, 17); for (let k = 0; k < 120; k++) { days[`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`] = { r: 'w', score: null }; t.setDate(t.getDate() - 1); }
  at(18); const srv = server(), A = page(new Map([['profile:demo', JSON.stringify({ games: 300, wins: 300, daily: { days, streak: 300, best: 310, last: '2026-12-17' } })]]));
  play(A, true, { daily: true }); assert.deepEqual(A.daily.streak(), { cur: 301, best: 310 });
  await signIn(A, srv); const B = page(new Map()); play(B); await signIn(B, srv);
  at(19); play(B, true, { daily: true }); await sync(B, A); assert.deepEqual(B.daily.streak(), { cur: 302, best: 310 }); assert.deepEqual(A.daily.streak(), { cur: 302, best: 310 });
  at(21); play(A, true, { daily: true }); assert.deepEqual(A.daily.streak(), { cur: 1, best: 310 });
});

test('9: a challenge Daily left overnight is a loss on its own day; today stays open', () => {
  at(22, 21); const mem = new Map(); page(mem).begin({ key: 'd22', level: 'easy', daily: true, challenge: true });
  at(23, 9); const P = page(mem); P.settle(false);
  assert.equal(P.daily.played(), false); assert.equal(P.daily.result('2026-12-22').r, 'l'); assert.equal(P.stats().losses, 1);
  play(P, true, { daily: true }); assert.deepEqual(P.daily.streak(), { cur: 2, best: 2 });
});

test('9b: yesterday\'s Daily closed after today\'s was played keeps today\'s streak', () => {
  at(22, 21); const P = page(new Map()); P.begin({ key: 'd22', slot: 'old', daily: true, challenge: true });
  at(23, 9); play(P, true, { daily: true }); P.abandon('old');
  assert.deepEqual(P.daily.streak(), { cur: 2, best: 2 }); assert.equal(P.daily.result('2026-12-23').r, 'w');
});

test('10: a Daily finished after midnight counts for the day it started, unless the game sends a date', () => {
  at(22, 23, 55); let P = page(new Map()); P.begin({ key: 'd', daily: true }); at(23, 0, 5); P.recordResult({ won: true, daily: true });
  assert.deepEqual([P.daily.played('2026-12-22'), P.daily.played('2026-12-23')], [true, false]);
  at(22, 23, 55); P = page(new Map()); P.begin({ key: 'd', daily: true }); at(23, 0, 5); P.recordResult({ won: true, daily: true, date: '2026-12-23' });
  assert.deepEqual([P.daily.played('2026-12-22'), P.daily.played('2026-12-23')], [false, true]);
  // a normal game left open since yesterday says nothing about today's Daily
  at(22, 20); P = page(new Map()); P.begin({ key: 'n' }); at(23, 9); P.recordResult({ won: true, daily: true });
  assert.equal(P.daily.played('2026-12-23'), true);
});

test('11: a game that ends while the last one is being sent stays queued, and goes with the next sync', async () => {
  at(24); const srv = server(), P = page(new Map()); await signIn(P, srv);
  play(P); srv.during = () => play(P); await sync(P);
  assert.equal(srv.recs().length, 1); assert.deepEqual(P.cloud._.state().q.demo && P.cloud._.state().q.demo.includes('2026-12'), true);
  await sync(P); assert.equal(srv.recs().length, 2); assert.equal(srv.stats().games, 2); assert.deepEqual(P.cloud._.state().q, {});
});

// ---- old and new kit side by side; blank, partly filled and full device; syncing twice ----
for (const [name, ka, kb] of [['old phone, new laptop', OLD, NEW], ['new phone, old laptop', NEW, OLD], ['both new', NEW, NEW]]) {
  for (const [fill, games] of [['blank', 0], ['partly filled', 3]]) {
    for (const first of ['full first', 'other first']) {
      test(`mix: ${name}; the full device's 200 old games, the other one ${fill}, ${first}`, async () => {
        at(18); const srv = server(), ma = withPast(), mb = new Map();
        let A = page(ma, ka), B = page(mb, kb);
        play(A); for (let k = 0; k < games; k++) play(B, k > 0);
        const w = games ? games - 1 : 0, want = [201 + games, 121 + w, 80 + games - w];
        if (first === 'full first') { await signIn(A, srv); await signIn(B, srv); } else { await signIn(B, srv); await signIn(A, srv); }
        await sync(A, B); await sync(A, B); await sync(B, A);
        for (const [P, k] of [[A, ka], [B, kb]]) if (k === NEW || P === A) assert.deepEqual(tot(P), want, P === A ? 'full device' : 'other device');
        const rating = A.stats().elo.rating; assert.equal(B.stats().elo.rating, rating);
        // everybody updated, one more game each, synced twice: right everywhere, also on a brand-new device
        A = await signIn(page(ma), srv); B = await signIn(page(mb), srv); play(A); play(B); await sync(A, B, A, B); await sync(A, B, A, B);
        const N = await signIn(page(new Map()), srv);
        for (const P of [A, B, N]) { assert.deepEqual(tot(P), [want[0] + 2, want[1] + 2, want[2]]); assert.equal(P.stats().elo.rating, A.stats().elo.rating); assert.equal(P.stats().elo.games, want[0] + 2); }
        const writes = srv.writes; await sync(A, B, N, A, B, N); assert.equal(srv.writes, writes, 'nothing left to send: no writing back and forth');
      });
    }
  }
}

test('mix: an old kit puts small totals in the cloud; the new one sends the full ones back without a new game', async () => {
  at(18); const srv = server(), A = page(withPast()); play(A); await signIn(A, srv);
  const o = page(new Map(), OLD); play(o); await signIn(o, srv);
  assert.ok(srv.stats().games < 202, 'the old fault');   // 32: its one game, and those in the full device's log
  await sync(A); assert.equal(srv.stats().games, 202);
});

test('mix: 3,000+ games: rolled-up games count once on a device that played before signing in', async () => {
  at(18); const g = Array.from({ length: 3400 }, (_, k) => ({ i: 'r' + k, e: 1786000000 + k * 600, r: k % 4 ? 'w' : 'l', m: 'computer', l: 'hard', ed: 0 }));
  const srv = server(), A = page(new Map([['gamelog:demo', JSON.stringify({ v: 1, g })], ['profile:demo', JSON.stringify({ games: 3400, wins: 2550, losses: 850, elo: { rating: 1200, mig: 1 } })]]));
  await signIn(A, srv); play(A); await sync(A);   // rolls the oldest here
  const B = page(new Map()); play(B); await signIn(B, srv); await sync(A, B, A, B);
  for (const P of [A, B]) { assert.deepEqual(tot(P), [3402, 2552, 850]); assert.ok(P.log().length <= 3000); }
});

test('random mixes: totals never go down, never pass the games really played, and end the same everywhere', async () => {
  const seedAll = Number(process.env.SEED || 1), rounds = Number(process.env.ROUNDS || 60);
  for (let seed = seedAll; seed < seedAll + rounds; seed++) {
    let x = seed * 7919; const rnd = n => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return (x >> 8) % n; };
    clock = new Date(2026, 10, 25, 12); const srv = server(), old0 = 40 + rnd(100), log = [];
    let played = old0, won = 25;
    // device 0 holds the old history; the others start empty; each starts on either kit
    const D = [0, 1, 2].map(k => { const mem = k ? new Map() : new Map([['profile:demo', past(old0, 25, 1350, 30)]]), kit = rnd(2) ? NEW : OLD; return { k, mem, kit, P: page(mem, kit), on: false, low: k ? 0 : old0 }; });
    const check = d => { const s = d.P.stats(), msg = `seed ${seed}: ${log.join(' ')}`; if (d.kit !== NEW) return;
      assert.ok(s.games >= d.low, 'went down, ' + msg); assert.ok(s.games <= played && s.wins <= won, `more than was played (${s.games}/${played}), ` + msg); d.low = s.games; };
    for (let n = 0; n < 40; n++) {
      const d = D[rnd(3)], what = rnd(10); pass(60 + rnd(900));
      if (what < 5) { const w = rnd(3) > 0; played++; if (w) won++; play(d.P, w); log.push(d.k + (w ? 'W' : 'L')); }
      else if (what < 9) { if (!d.on) { d.on = true; await signIn(d.P, srv); } else await d.P.cloud.sync(); log.push(d.k + 's'); }
      else { d.kit = NEW; d.P = page(d.mem); if (d.on) await signIn(d.P, srv); log.push(d.k + 'up'); }
      check(d);
    }
    for (const d of D) { d.kit = NEW; d.P = page(d.mem); await signIn(d.P, srv); check(d); }
    for (const d of D) { pass(60); played++; won++; play(d.P); }   // (a streak an old kit left wrong is put right with the next game)
    for (let k = 0; k < 2; k++) for (const d of D) { await d.P.cloud.sync(); check(d); }
    const msg = `seed ${seed}: ${log.join(' ')}`, R = D.map(d => d.P.stats());
    for (const s of R) { assert.deepEqual([s.games, s.wins], [played, won], msg); assert.equal(s.elo.rating, R[0].elo.rating, msg); assert.equal(s.streak, R[0].streak, msg); assert.equal(s.elo.games, played, msg); assert.equal(s.byLevel.hard.g, played, msg); }
  }
});
