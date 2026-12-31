// Cloud backup (2.1): merge by record id, chunking, budget guard, signed-out behaviour, rating from the log.
// Firestore is replaced by a small in-memory server with the same transaction rules (the real SDK is
// covered by test/emulator.page.mjs). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(process.env.PROFILE_JS || new URL('../profile.js', import.meta.url), 'utf8');   // PROFILE_JS=<old copy>: see it fail
let clock = new Date(2026, 11, 18, 15, 0);
const pass = min => { clock = new Date(clock.getTime() + min * 60000); };
const LEVELS = [{ id: 'easy', name: 'Easy', rating: 1000 }, { id: 'hard', name: 'Hard', rating: 1400 }];

/** An in-memory Firestore: docs under games/{g}/users/{uid}/log, server time ticks on every commit. */
function server() {
  const docs = new Map(), idx = new Map(), profiles = new Map(), ops = { r: 0, w: 0, txns: 0 };
  let tick = 0;
  const S = { docs, ops, profiles, idx, offline: false };
  const net = () => { if (S.offline) throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
  S.adapter = () => ({
    async changed(g, uid, since) {
      net();
      const pre = `${g}/${uid}/`, out = [];
      for (const [k, v] of docs) if (k.startsWith(pre) && (!since || v.t[0] > since[0] || (v.t[0] === since[0] && v.t[1] > since[1]))) out.push({ id: k.slice(pre.length), ...v });
      ops.r += Math.max(1, out.length);
      return out;
    },
    async txn(g, uid, fn) {
      net(); ops.txns++;
      // like Firestore: if a doc read in the transaction changed before the commit, run it again
      for (let tries = 0; ; tries++) {
        const staged = [], seen = new Map();
        const get = async id => { if (staged.length) throw new Error('Firestore transactions require all reads to be executed before all writes.'); ops.r++; const k = `${g}/${uid}/${id}`, v = docs.get(k); seen.set(k, v); await null; return v ? { id, ...v } : null; };
        const put = (id, o) => { staged.push([id, o]); };
        await fn(get, put);
        if ([...seen].some(([k, v]) => docs.get(k) !== v)) { if (tries > 4) throw new Error('contention'); continue; }
        const t = [++tick, 0];
        staged.forEach(([id, o]) => { ops.w++; docs.set(`${g}/${uid}/${id}`, { data: o.data, n: o.n, more: o.more || 0, by: o.by || '', t }); });
        return;
      }
    },
    async index(uid) { net(); ops.r++; return idx.get(uid) || []; },
    async addIndex(uid, g) { net(); ops.w++; const a = idx.get(uid) || []; if (!a.includes(g)) a.push(g); idx.set(uid, a); },
    async profile(uid, want) { net(); ops.r++; if (!profiles.has(uid)) { ops.w++; profiles.set(uid, { ...want }); return { ...want, created: true }; } return profiles.get(uid); },
    async setProfile(uid, o) { net(); ops.w++; profiles.set(uid, { ...profiles.get(uid), ...o }); },
  });
  return S;
}
/** A browser: its own storage, a fresh page with the kit. */
function device(mem = new Map(), extra = {}) {
  const ls = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k), key: i => [...mem.keys()][i], get length() { return mem.size; } };
  const G = { localStorage: ls };
  new Function('window', SRC)(G);
  const P = G.Profile.init(Object.assign({ game: 'demo', levels: LEVELS, toast: false, now: () => clock }, extra));
  return { P, mem };
}
const USER = { uid: 'u1', displayName: 'Tim Hadfield', email: 't@example.com', isAnonymous: false };
const play = (P, won, level = 'hard') => { P.begin({ level, players: 2, seat: 1, challenge: false }); pass(5); return P.recordResult({ mode: 'computer', level, won, score: won ? 10 : 5 }); };
const ids = P => P.log().map(q => q.i).sort();

test('signed out: no network, no queue, works as before', async () => {
  const srv = server(); const { P, mem } = device();
  P.cloud._use(srv.adapter(), null);
  play(P, true); play(P, false);
  assert.equal(P.log().length, 2); assert.equal(P.stats().games, 2);
  assert.deepEqual(srv.ops, { r: 0, w: 0, txns: 0 });
  assert.deepEqual(JSON.parse(mem.get('pfcloud') || '{}').q || {}, {});
  assert.equal(P.cloud.user, null);
  assert.equal((await P.cloud.sync()).ok, false);
  assert.equal(srv.ops.r + srv.ops.w, 0);
});

test('first sign-in backs up everything; a wiped device gets it all back, same stats and rating', async () => {
  const srv = server(); const A = device();
  for (let i = 0; i < 6; i++) play(A.P, i % 3 !== 0);
  A.P.cloud._use(srv.adapter(), USER);
  await A.P.cloud.sync();
  assert.equal(A.P.cloud.status, 'ok');
  assert.ok(srv.docs.has('demo/u1/2026-12') && srv.docs.has('demo/u1/stats'));
  assert.deepEqual(srv.idx.get('u1'), ['demo']);
  assert.equal(srv.profiles.get('u1').name, 'Tim', 'Google first name by default');
  const before = A.P.stats();
  // Safari wiped everything: a new, empty browser signs in once
  const B = device(); B.P.cloud._use(srv.adapter(), USER);
  await B.P.cloud.sync();
  assert.deepEqual(ids(B.P), ids(A.P));
  const after = B.P.stats();
  for (const k of ['games', 'wins', 'losses', 'bestStreak']) assert.equal(after[k], before[k], k);
  assert.equal(after.elo.rating, before.elo.rating); assert.equal(after.elo.games, before.elo.games);
  assert.equal(B.P.name, 'Tim', 'name comes back from the profile doc');
});

const denied = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
test('the first profile write lands but Safari sends it twice and the second is refused: the backup still finishes', async () => {
  const srv = server(), ad = srv.adapter(), A = device();
  for (let i = 0; i < 3; i++) play(A.P, true);
  const real = ad.profile; let calls = 0;
  ad.profile = async (uid, want) => { const had = srv.profiles.has(uid); const r = await real(uid, want); calls++; if (!had) throw denied(); return r; };
  const seen = []; A.P.cloud.onChange(i => seen.push(i.status));
  A.P.cloud._use(ad, USER);   // signing in starts the first sync by itself; sync() below waits for it, then runs one more
  const r = await A.P.cloud.sync();
  assert.deepEqual(r, { ok: true, status: 'ok' });
  assert.ok(!seen.includes('error'), 'the first sync itself went through: ' + seen.join());
  assert.equal(calls, 2, 'looked again once');
  assert.ok(srv.docs.has('demo/u1/stats') && srv.docs.has('demo/u1/2026-12'), 'the games are backed up on the first visit');
  assert.equal(A.P.name, 'Tim');
});

test('a profile the server keeps refusing never holds up the backup', async () => {
  const srv = server(), ad = srv.adapter(), A = device();
  play(A.P, true);
  ad.profile = async () => { throw denied(); };
  A.P.cloud._use(ad, USER);
  assert.equal((await A.P.cloud.sync()).status, 'ok');
  assert.ok(srv.docs.has('demo/u1/stats'));
  assert.equal(A.P.cloud._.state().pn, '', 'tried again on the next sync');
});

test('two devices offline: every game once, same totals and same rating on both', async () => {
  const srv = server(); const A = device(), B = device();
  A.P.cloud._use(srv.adapter(), USER); B.P.cloud._use(srv.adapter(), USER);
  await A.P.cloud.sync(); await B.P.cloud.sync();
  srv.offline = true;
  for (let i = 0; i < 4; i++) play(A.P, true);
  for (let i = 0; i < 3; i++) play(B.P, false, 'easy');
  assert.equal((await A.P.cloud.sync()).status, 'offline');
  assert.ok(Object.keys(A.P.cloud._.state().q).length, 'kept in the queue');
  srv.offline = false;
  await A.P.cloud.sync(); await B.P.cloud.sync(); await A.P.cloud.sync(); await B.P.cloud.sync();
  for (const D of [A, B]) {
    const s = D.P.stats();
    assert.equal(D.P.log().length, 7); assert.equal(new Set(ids(D.P)).size, 7, 'no duplicate ids');
    assert.equal(s.games, 7); assert.equal(s.wins, 4); assert.equal(s.losses, 3);
    assert.deepEqual(s.byLevel.easy, { g: 3, w: 0, l: 3, d: 0 });
  }
  assert.equal(A.P.stats().elo.rating, B.P.stats().elo.rating, 'same rating on both');
  const sum = A.P.log().reduce((t, q) => t + q.ed, 0);
  assert.equal(A.P.stats().elo.rating, 1200 + sum, 'rating = start + the changes in the merged log');
  assert.deepEqual(A.P.cloud.summary(), B.P.cloud.summary());
  // more syncs change nothing (no double counting)
  await A.P.cloud.sync(); await B.P.cloud.sync();
  assert.equal(A.P.stats().games, 7); assert.equal(B.P.stats().games, 7);
});

test('a device that is behind pulls before it writes (the other device\'s games are counted)', async () => {
  const srv = server(); const A = device(), B = device();
  A.P.cloud._use(srv.adapter(), USER); B.P.cloud._use(srv.adapter(), USER);
  await A.P.cloud.sync(); await B.P.cloud.sync();
  play(A.P, true); await A.P.cloud.sync();      // A writes after B's last pull
  play(B.P, true); await B.P.cloud.sync();      // B must notice, pull, then push
  assert.equal(B.P.stats().games, 2);
  const cloudStats = JSON.parse(srv.docs.get('demo/u1/stats').data);
  assert.equal(cloudStats.games, 2, 'the cloud\'s stats include both');
  const C = device(); C.P.cloud._use(srv.adapter(), USER); await C.P.cloud.sync();
  assert.equal(C.P.stats().games, 2); assert.equal(C.P.log().length, 2);
});

test('same record id on two devices: left on one, finished on the other = one finished game', () => {
  const { P } = device();
  const m = P.cloud._.mergeRecs([{ i: 'g1', e: 100, r: 'a', u: 50 }], [{ i: 'g1', e: 90, r: 'w', ed: 12 }, { i: 'g2', e: 95, r: 'l' }]);
  assert.deepEqual(m.map(q => [q.i, q.r]), [['g1', 'w'], ['g2', 'l']]);
  assert.equal(m[0].ed, 12);
});

test('chunks: a month over ~450 KB splits into parts, and all of it comes back', async () => {
  const { P } = device();
  const recs = Array.from({ length: 3000 }, (_, k) => ({ i: 'r' + k, e: 1765000000 + k, r: 'w', x: { note: 'x'.repeat(30), a: 1, b: 2, c: 3 }, v: 'v'.repeat(50) }));
  const parts = P.cloud._.packMonth('2025-12', recs.map(q => P._.cleanLog({ g: [q] }).g[0]));
  assert.ok(parts.length >= 2, 'split');
  assert.deepEqual(parts.map(p => p.id).slice(0, 2), ['2025-12', '2025-12_2']);
  assert.ok(parts.every(p => p.data.length <= P.cloud._.PART_MAX));
  assert.equal(parts.reduce((t, p) => t + p.n, 0), 3000);
  // end to end: a big log goes up in parts and comes back whole on a new device
  const srv = server(), mem = new Map();
  mem.set('gamelog:demo', JSON.stringify({ v: 1, g: recs.slice(0, 2900), old: { g: 0, w: 0, l: 0, d: 0 } }));
  mem.set('profile:demo', JSON.stringify({ games: 2900, wins: 2900 }));
  const A = device(mem); A.P.cloud._use(srv.adapter(), USER); await A.P.cloud.sync();
  const month = P.cloud._.monthOf(recs[0].e);
  assert.ok(srv.docs.get(`demo/u1/${month}`).more >= 1, 'main doc says how many parts follow');
  const B = device(); B.P.cloud._use(srv.adapter(), USER); await B.P.cloud.sync();
  assert.equal(B.P.log().length, 2900); assert.equal(B.P.stats().games, 2900);
});

test('budget guard: past the daily cap nothing is sent; the queue waits for tomorrow', async () => {
  const srv = server(); const A = device();
  A.P.cloud._use(srv.adapter(), USER); await A.P.cloud.sync();
  const { BUDGET } = A.P.cloud._;
  const s = JSON.parse(A.mem.get('pfcloud')); s.w = BUDGET.w; A.mem.set('pfcloud', JSON.stringify(s));
  const w0 = srv.ops.w;
  play(A.P, true);
  const r = await A.P.cloud.sync();
  assert.equal(r.status, 'paused'); assert.equal(srv.ops.w, w0, 'no writes');
  assert.ok(A.P.cloud._.state().q.demo, 'still queued');
  pass(24 * 60);
  assert.equal((await A.P.cloud.sync()).status, 'ok');
  assert.ok(srv.ops.w > w0); assert.equal(A.P.cloud._.state().q.demo, undefined);
  assert.ok(A.P.cloud.info().today.writes > 0 && A.P.cloud.info().today.writes < 10);
});

test('pre-2.1 rating becomes this device\'s base once; new games add their change on the record', async () => {
  const mem = new Map();
  mem.set('profile:demo', JSON.stringify({ games: 50, wins: 30, losses: 20, elo: { rating: 1300, peak: 1310, games: 50 } }));
  const A = device(mem);
  assert.equal(A.P.stats().elo.rating, 1300);
  const r = play(A.P, true, 'easy');
  const [g] = A.P.log().slice(-1);
  assert.equal(g.ed, r.elo.change); assert.equal(A.P.stats().elo.rating, 1300 + g.ed);
  assert.equal(A.P.stats().elo.games, 51);
  // a reload doesn't add the base again
  const A2 = device(mem); assert.equal(A2.P.stats().elo.rating, 1300 + g.ed);
  // a second device with its own old rating: both offsets count, once each
  const srv = server(), mem2 = new Map();
  mem2.set('profile:demo', JSON.stringify({ games: 10, wins: 8, losses: 2, elo: { rating: 1250, peak: 1260, games: 10 } }));
  const B = device(mem2);
  A2.P.cloud._use(srv.adapter(), USER); B.P.cloud._use(srv.adapter(), USER);
  await A2.P.cloud.sync(); await B.P.cloud.sync(); await A2.P.cloud.sync();
  const want = 1200 + 100 + 50 + g.ed;
  assert.equal(A2.P.stats().elo.rating, want); assert.equal(B.P.stats().elo.rating, want);
  assert.equal(B.P.cloud.summary()[0].rating, want); assert.equal(B.P.cloud.summary()[0].ratingN, 61);
});

test('another account on the same browser starts over (pull all, push all)', async () => {
  const srv = server(); const A = device();
  play(A.P, true);
  A.P.cloud._use(srv.adapter(), USER); await A.P.cloud.sync();
  await A.P.cloud.signOut();
  assert.equal(A.P.cloud.user, null); assert.equal(A.P.log().length, 1, 'games stay on the device');
  A.P.cloud._use(srv.adapter(), { ...USER, uid: 'u2' }); await A.P.cloud.sync();
  assert.ok(srv.docs.has('demo/u2/stats'));
});

test('several months waiting at once all go up, and a new device gets every game (2.5.2)', async () => {
  const srv = server(), A = device();
  for (let m = 0; m < 4; m++) { play(A.P, true); play(A.P, false); pass(31 * 24 * 60); }
  assert.equal(new Set(A.P.log().map(q => A.P.cloud._.monthOf(q.e))).size, 4, 'the games are in four months');
  A.P.cloud._use(srv.adapter(), USER);
  assert.equal((await A.P.cloud.sync()).status, 'ok');
  assert.deepEqual(A.P.cloud._.state().q, {}, 'nothing left waiting');
  const B = device(); B.P.cloud._use(srv.adapter(), USER); await B.P.cloud.sync();
  assert.deepEqual(ids(B.P), ids(A.P)); assert.equal(B.P.stats().games, 8);
  // and again after months without internet
  srv.offline = true; for (let m = 0; m < 3; m++) { play(A.P, true); pass(31 * 24 * 60); }
  srv.offline = false; assert.equal((await A.P.cloud.sync()).status, 'ok');
  await B.P.cloud.sync(); assert.equal(B.P.stats().games, 11); assert.equal(B.P.log().length, 11);
});
