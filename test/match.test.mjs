// Games between two friends (2.2): claim, both results agree or don't, resend, reload, second device, rating.
// Firestore is a small in-memory stand-in that refuses what the real rules refuse (those are tested in
// _online/test/matches.rules.test.js; the real SDK + rules together in _online/test/match.browsers.mjs). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const SRC = fs.readFileSync(process.env.PROFILE_JS || new URL('../profile.js', import.meta.url), 'utf8');
const denied = () => Object.assign(new Error('no'), { code: 'permission-denied' });
const tick = async (n = 6) => { while (n--) await new Promise(r => setTimeout(r, 1)); }; // rounds, not milliseconds: a busy laptop can't outrun it
const clone = o => JSON.parse(JSON.stringify(o));

function server(pairs = [['ann', 'ben']]) {
  const docs = new Map(), subs = [], S = { docs, w: 0, r: 0, down: false, mute: false, dropAnswer: false };
  let t = 100;
  const friends = (a, b) => pairs.some(p => p.includes(a) && p.includes(b));
  const net = () => { if (S.down) throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
  const put = d => { d.t = [++t, 0]; docs.set(d.id, d); S.w++; if (!S.mute) subs.filter(x => x.id === d.id).forEach(x => setTimeout(() => { S.r++; x.fn(clone(d)); }, 0)); };
  S.store = () => ({
    async friends(uid) { net(); const n = pairs.filter(p => p.includes(uid)).length; S.r += Math.max(1, n); return [n, n]; },
    async list(uid, since) { net(); const out = [...docs.values()].filter(d => d.members.includes(uid) && (!since || d.t[0] > since[0])).sort((a, b) => a.t[0] - b.t[0]); S.r += Math.max(1, out.length); return clone(out); },
    async claim(id, uid, m) {
      net(); S.r++; const d = docs.get(id);
      if (!d) { if (!m.early) return false; await null; if (docs.has(id)) throw denied(); /* both at the same moment */ put({ id, game: m.game, v: m.v, std: m.std, members: [uid], p: { [uid]: clone(m.me) }, made: ++t }); return true; }
      if (d.members.includes(uid)) return true;
      if (d.members.length !== 1) return false;
      if (!friends(uid, d.members[0]) || d.p[d.members[0]].seat === m.me.seat) throw denied();
      d.members.push(uid); d.p[uid] = clone(m.me); put(d); return true;
    },
    async look(id) { net(); S.r++; return docs.has(id) ? clone(docs.get(id)) : null; },
    async say(id, uid, r) { net(); S.r++; const d = docs.get(id); if (!d || !d.p[uid] || d.members.length < 2) throw denied(); if (!d.p[uid].say) { d.p[uid].say = r; put(d); if (S.dropAnswer) throw denied(); /* landed, then sent again and refused */ } return clone(d); },
    watch(id, fn) { const x = { id, fn }; subs.push(x); if (docs.has(id) && !S.mute && !S.down) setTimeout(() => { S.r++; fn(clone(docs.get(id))); }, 0); return () => subs.splice(subs.indexOf(x), 1); },
  });
  return S;
}
function device(srv, uid, mem = new Map()) {
  const ls = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  const G = { localStorage: ls }; new Function('window', SRC)(G);
  const P = G.Profile.init({ game: 'connect-four', toast: false, levels: [{ id: 'easy', name: 'Easy', rating: 1000 }] });
  const none = { changed: async () => [], txn: async () => {}, index: async () => [], addIndex: async () => {}, profile: async () => ({ name: uid, avatar: 'fox' }), setProfile: async () => {} };
  if (uid) { P.match._use(srv.store()); P.cloud._use(none, { uid, displayName: uid, isAnonymous: false }); }
  if (P.match._.NUDGE) P.match._.NUDGE.fill(15);
  return { P, M: P.match, mem, srv, uid };
}
let made = 1700000000000;
const newId = () => 'connect-four_42_' + ++made;
const open = (d, id, seat, more) => d.M.open(Object.assign({ id, seat, v: '7x6', std: true, early: true }, more));
async function play(a, b, id, ra, rb, more) {
  open(a, id, 0, more); open(b, id, 1, more); await tick(20);
  if (ra) a.M.finish(id, ra); if (rb) b.M.finish(id, rb); await tick(20);
}

test('two friends: 1-0 and 0-1, the same rating change on both devices, and after a reload', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  open(a, id, 0); assert.equal(a.M.state().st, 'wait');
  open(b, id, 1); await tick(20);
  assert.equal(a.M.state().st, 'on'); assert.equal(b.M.state().st, 'on');
  assert.equal(a.M.line('Ben'), '');
  a.M.finish(id, 'w'); await tick(20);
  assert.equal(a.M.line('Ben'), 'Waiting for Ben');
  assert.equal(a.M.state().res, '', 'waits for the other one'); assert.equal(a.M.state().said, 'w');
  assert.equal(a.M.vs('ben').w, 0, 'one-sided: counts for nobody yet');
  b.M.finish(id, 'l'); await tick(20);
  assert.equal(a.M.line('Ben'), 'You 1–0 Ben · Rating 1220 (+20)'); assert.equal(b.M.line('Ann'), 'You 0–1 Ann · Rating 1180 (−20)');
  assert.deepEqual(a.M.ratings(), { 'connect-four': { rating: 1220, n: 1, w: 1, l: 0, d: 0 } });
  const sa = a.M.state(), sb = b.M.state();
  assert.deepEqual([sa.res, sb.res], ['w', 'l']);
  assert.deepEqual([sa.change, sb.change], [20, -20]); // K 40, even ratings
  assert.deepEqual([sa.rating, sb.rating], [1220, 1180]);
  assert.deepEqual([a.M.vs('ben').w, a.M.vs('ben').l, b.M.vs('ann').w, b.M.vs('ann').l], [1, 0, 0, 1]);
  const a2 = device(S, 'ann', a.mem); // reload
  assert.equal(a2.M.rating('connect-four').rating, 1220); assert.equal(a2.M.vs('ben').w, 1);
  const a3 = device(S, 'ann'); await a3.M.sync(); // a second device
  assert.equal(a3.M.rating('connect-four').rating, 1220); assert.equal(a3.M.vs('ben').w, 1);
  assert.equal(a.P.elo, 1200, 'the rating against the computers does not move');
  assert.ok(S.w <= 4, 'writes for one game: ' + S.w); assert.ok(S.r <= 24, 'reads for two players: ' + S.r);
});

test('a reload on the finished game says nothing twice', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  await play(a, b, id, 'w', 'l'); const w = S.w;
  const a2 = device(S, 'ann', a.mem); open(a2, id, 0, { early: false }); a2.M.finish(id, 'w'); await tick(20);
  assert.equal(S.w, w); assert.equal(a2.M.state().res, 'w'); assert.equal(a2.M.rating('connect-four').n, 1);
});

test('a reload on the finished game while offline still shows the result', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  await play(a, b, id, 'w', 'l'); S.down = true;
  const a2 = device(S, 'ann', a.mem); open(a2, id, 0, { early: false }); a2.M.finish(id, 'w'); await tick(20);
  assert.equal(a2.M.line('Ben'), 'You 1–0 Ben · Rating 1220 (+20)'); assert.equal(a2.M.locked(), false);
});

test('results that disagree, or only one of them, never count', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben');
  await play(a, b, newId(), 'w', 'w');
  assert.equal(a.M.state().res, 'x'); assert.equal(a.M.rating('connect-four').rating, null); assert.equal(a.M.vs('ben').w, 0);
  await play(a, b, newId(), 'w', null);
  assert.equal(a.M.state().res, ''); assert.equal(a.M.rating('connect-four').n, 0);
  await play(a, b, newId(), 'd', 'd');
  assert.equal(b.M.vs('ann').d, 1); assert.equal(b.M.rating('connect-four').n, 1);
});

test('the one who loses or leaves says so: the winner agrees by itself', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  await play(a, b, id, null, 'l');
  assert.equal(a.M.state().res, 'w'); assert.equal(b.M.state().res, 'l');
});

test('leaving is a loss, sent first; not when the other one is away, and not once the game is over', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'); let id = newId();
  await play(a, b, id, null, null); await b.M.leave(); await tick(20);
  assert.deepEqual([a.M.state().res, b.M.state().res], ['w', 'l']); assert.equal(a.M.rating('connect-four').rating, 1220);
  const w = S.w; await b.M.leave(); await a.M.leave(); assert.equal(S.w, w, 'nothing more to say');
  id = newId(); await play(a, b, id, null, null); open(b, id, 1, { away: true }); await b.M.leave(); await tick(20);
  assert.equal(b.M.state().said, ''); assert.equal(a.M.state().res, '', 'the other one was gone: nobody loses');
  open(b, id, 1); assert.equal(b.M.live(), true, 'back again');
});

test('the one who leaves (the page closes the match at once) still gets the result; then Rated is gone on the other page', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  await play(a, b, id, null, null); assert.match(a.P.markHTML('online'), /Rated/);
  await b.M.leave(); b.M.close(); await tick(20);
  assert.equal(b.M.state(), null); assert.deepEqual([b.M.rating('connect-four').rating, b.M.rating('connect-four').n], [1180, 1]);
  assert.equal(a.M.state().res, 'w'); assert.equal(a.P.markHTML('online'), '', 'decided: the rest is against the computer');
});

test('a stalled news stream: joining, the result and a friend who left still get through', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'); let id = newId(); S.mute = true;
  await play(a, b, id, null, null); await tick(60); assert.deepEqual([a.M.state().st, b.M.state().st], ['on', 'on']);
  a.M.finish(id, 'w'); b.M.finish(id, 'l'); await tick(60);
  assert.deepEqual([a.M.state().res, b.M.state().res], ['w', 'l']);
  id = newId(); await play(a, b, id, null, null); await tick(60); await b.M.leave(); b.M.close(); open(a, id, 0, { away: true }); await tick(60);
  assert.equal(a.M.state().res, 'w'); assert.equal(b.M.rating('connect-four').n, 2);
});

test('back online on the same page: the result is sent without a reload', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  await play(a, b, id, null, null); S.down = true; b.M.finish(id, 'l'); await tick(4); S.down = false; await tick(80);
  assert.equal(b.M.state().res, 'l'); assert.equal(a.M.state().res, 'w');
});

test('leaving while offline: the page goes on, the loss is sent on the next visit', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  await play(a, b, id, null, null); S.down = true; await b.M.leave(); S.down = false;
  const b2 = device(S, 'ben', b.mem); await b2.M.sync(); await tick(20);
  assert.equal(b2.M.vs('ann').l, 1); assert.equal(a.M.state().res, 'w');
});

test('no help from the first moment until the result; never for a guest', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  assert.equal(a.M.locked(), false); open(a, id, 0); assert.equal(a.M.locked(), true, 'still finding out');
  open(b, id, 1); await tick(20); assert.equal(a.M.locked(), true); assert.equal(a.P.markHTML('online'), '<span class="pf-mark">Rated</span>'); assert.equal(a.P.markHTML(), '');
  a.M.finish(id, 'w'); b.M.finish(id, 'l'); await tick(20); assert.equal(a.M.locked(), false);
  const g = device(S, null); g.M.open({ id: newId(), seat: 0, v: '', std: true }); assert.equal(g.M.locked(), false);
  const L = server([]), c = device(L, 'cyd'); open(c, newId(), 0); await tick(10); assert.equal(c.M.locked(), false, 'nobody to play');
});

test('unrated rules count head-to-head, not for the rating', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben');
  await play(a, b, newId(), 'w', 'l', { std: false, v: '7x6 popout' });
  assert.equal(a.M.vs('ben').w, 1); assert.equal(a.M.rating('connect-four').rating, null); assert.equal(a.M.state().change, 0);
});

test('not friends, or no friends at all, or signed out: nothing is written for the pair', async () => {
  const S = server([['ann', 'cat'], ['ben', 'dan']]), a = device(S, 'ann'), b = device(S, 'ben');
  await play(a, b, newId(), 'w', 'l');
  assert.equal(b.M.state().st, 'off'); assert.notEqual(a.M.state().st, 'on'); assert.equal(a.M.vs('ben').w, 0);
  const L = server([]), c = device(L, 'cyd'), id = newId(); open(c, id, 0); await tick(10);
  assert.equal(c.M.state().st, 'off'); assert.equal(L.w, 0);
  const g = device(S, null), w = S.w; g.M.open({ id: newId(), seat: 0, v: '', std: true }); g.M.finish(g.M.state().id, 'w');
  assert.equal(g.M.state().st, 'off'); assert.equal(S.w, w);
});

test('a page that opens late (many moves in) never starts a match', async () => {
  const S = server(), a = device(S, 'ann'); open(a, newId(), 0, { early: false }); await tick(10);
  assert.equal(a.M.state().st, 'off'); assert.equal(S.w, 0);
});

test('Safari sends a write twice: the refused second one is not an error', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  S.dropAnswer = true; await play(a, b, id, 'w', 'l'); S.dropAnswer = false;
  assert.equal(a.M.state().res, 'w'); assert.deepEqual(a.M._.matchBook().q, {}); assert.deepEqual(b.M._.matchBook().q, {});
});

test('offline at the end: the result waits in the browser and is sent on the next visit', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'), id = newId();
  await play(a, b, id, null, null);
  S.down = true; a.M.finish(id, 'w'); await tick(10); S.down = false;
  assert.deepEqual(a.M._.matchBook().q, { [id]: 'w' });
  b.M.finish(id, 'l'); await tick(10);
  const a2 = device(S, 'ann', a.mem); await a2.P.cloud.sync(); await a2.M.sync();
  assert.equal(a2.M.vs('ben').w, 1); assert.deepEqual(a2.M._.matchBook().q, {});
});

test('ratings add up over several games, whatever order a device gets them in; K drops to 24 after 10', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben');
  let r = 1200, o = 1200, n = 0;
  for (let k = 0; k < 12; k++) {
    const won = k % 3 !== 1; await play(a, b, newId(), won ? 'w' : 'l', won ? 'l' : 'w');
    const K = n < 10 ? 40 : 24, x = 1 / (1 + 10 ** ((o - r) / 400)), d = Math.round(K * ((won ? 1 : 0) - x)), e = Math.round(K * ((won ? 0 : 1) - (1 - x)));
    r += d; o += e; n++;
  }
  assert.deepEqual([a.M.rating('connect-four').rating, b.M.rating('connect-four').rating], [r, o]);
  const c = device(S, 'ben'); await c.M.sync(); assert.equal(c.M.rating('connect-four').rating, o);
});

test('signing out leaves nothing of the matches behind for the next account', async () => {
  const S = server(), a = device(S, 'ann'), b = device(S, 'ben'); await play(a, b, newId(), 'w', 'l');
  await a.P.cloud.signOut(); assert.equal(a.M.vs('ben').w, 0); assert.equal(a.M.rating('connect-four').rating, null);
});
