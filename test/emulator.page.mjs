// Headless page test of the cloud backup against the Firebase emulators (Auth + Firestore with the real
// th-board-games rules from ../_online). A made-up Google user (never a real account) signs in, finishes a
// game, and the game comes back (1) after localStorage is wiped and (2) on a brand-new browser.
//   firebase emulators:exec --only firestore,auth --project th-board-games "node <kit>/test/emulator.page.mjs"
//   (run from the _online folder, so its firebase.json and firestore.rules are used; ports 8090 / 9190)
// ENGINE=chromium|webkit (default webkit, Safari's engine).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const pw = require(path.join(os.homedir(), '.claude/tools/node_modules/playwright'));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8933, EMU = '127.0.0.1:9190:8090';

let bad = 0;
const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
const server = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(fs.readFileSync(f));
}).listen(PORT);
const URL0 = `http://127.0.0.1:${PORT}/demo.html?emu=${EMU}`;
const engine = process.env.ENGINE || 'webkit';
const browser = await pw[engine].launch();
const errs = [];
async function open(ctx) {
  const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  // WebKit logs Firestore channels aborted by a reload as "access control checks" (known noise, see _online progress.md)
  page.on('pageerror', e => { if (!/Firestore\/(Write|Listen)\/channel.*access control checks/.test(e.message)) errs.push(e.message); });
  await page.goto(URL0); await page.waitForFunction(() => window.Profile && Profile.cloud);
  return page;
}
const state = page => page.evaluate(() => ({ ids: Profile.log().map(q => q.i).sort(), stats: Profile.stats(), user: Profile.cloud.user, status: Profile.cloud.status, sum: Profile.cloud.summary() }));
const SUB = 'emu-tester-' + Date.now();
try {
  // 1. sign in, finish two games, wait for the backup
  const ctxA = await browser.newContext();
  const A = await open(ctxA);
  await A.evaluate(sub => Profile.cloud._emuSignIn(sub, 'Emu Tester'), SUB);
  await A.evaluate(async () => {
    for (const won of [true, false]) { Profile.begin({ key: 'k' + won, level: 'medium', players: 2, seat: 1, challenge: false }); Profile.recordResult({ mode: 'computer', level: 'medium', won, score: won ? 121 : 90 }); }
    await Profile.cloud.sync();
  });
  await A.waitForFunction(() => Profile.cloud.status !== 'syncing').catch(() => {}); // the timer after a result may have started one more sync
  const a = await state(A);
  ok(a.user && a.status === 'ok', `signed in and synced (status ${a.status})`);
  ok(a.ids.length === 2 && a.stats.games === 2, 'two games on device A');
  ok(a.stats.name === 'Emu', 'name = Google first name');

  // 2. Safari-style wipe of localStorage only (login still in IndexedDB): reload restores by itself
  await A.evaluate(() => localStorage.clear());
  await A.reload(); await A.waitForFunction(() => window.Profile && Profile.cloud);
  await A.waitForFunction(() => Profile.log().length === 2, null, { timeout: 30000 }).catch(() => {});
  const a2 = await state(A);
  ok(JSON.stringify(a2.ids) === JSON.stringify(a.ids), `localStorage wiped: both games back without a tap (${a2.ids.length})`);
  ok(a2.stats.games === 2 && a2.stats.wins === 1 && a2.stats.elo.rating === a.stats.elo.rating, `stats and rating back (${a2.stats.elo.rating} = ${a.stats.elo.rating})`);

  // 3. a brand-new browser (everything wiped): one sign-in brings it all back
  const ctxB = await browser.newContext();
  const B = await open(ctxB);
  const b0 = await state(B);
  ok(b0.ids.length === 0 && !b0.user, 'new browser starts empty and signed out');
  await B.evaluate(sub => Profile.cloud._emuSignIn(sub, 'Emu Tester'), SUB);
  await B.evaluate(() => Profile.cloud.sync());
  const b = await state(B);
  ok(JSON.stringify(b.ids) === JSON.stringify(a.ids), 'new browser: same games after sign-in');
  ok(b.stats.games === 2 && b.stats.elo.rating === a.stats.elo.rating, 'new browser: same totals and rating');
  ok(JSON.stringify(b.sum) === JSON.stringify(a.sum), 'summary() the same on both');

  // 4. a game on B shows up on A (round trip both ways), counted once
  await B.evaluate(async () => { Profile.begin({ key: 'b1', level: 'easy', players: 2, seat: 2, challenge: false }); Profile.recordResult({ mode: 'computer', level: 'easy', won: true, score: 121 }); await Profile.cloud.sync(); });
  await A.evaluate(() => Profile.cloud.sync());
  const a3 = await state(A), b3 = await state(B);
  ok(a3.ids.length === 3 && a3.stats.games === 3 && b3.stats.games === 3, 'game from B reaches A, counted once');
  ok(a3.stats.elo.rating === b3.stats.elo.rating, `same rating on both (${a3.stats.elo.rating})`);

  // 4b. three months of games waiting at once (2.5.2): all go up in one transaction, a new browser gets them all
  const SUB2 = SUB + '-m', ctxM = await browser.newContext(), M = await open(ctxM);
  await M.evaluate(() => {
    const now = Math.floor(Date.now() / 1000), g = [0, 1, 2].map(k => ({ i: 'm' + k, e: now - k * 31 * 86400, r: 'w', l: 'easy', m: 'computer' }));
    const key = 'gamelog:demo';
    localStorage.setItem(key, JSON.stringify({ v: 1, g, old: { g: 0, w: 0, l: 0, d: 0 } }));
    localStorage.setItem(key.replace('gamelog:', 'profile:'), JSON.stringify({ games: 3, wins: 3 }));
  });
  await M.reload(); await M.waitForFunction(() => window.Profile && Profile.cloud);
  await M.evaluate(sub => Profile.cloud._emuSignIn(sub, 'Emu Months'), SUB2);
  await M.evaluate(() => Profile.cloud.sync());
  const m1 = await state(M);
  ok(m1.ids.length === 3 && m1.status === 'ok', `three months sent at once (games ${m1.ids.length}, status ${m1.status})`);
  const ctxN = await browser.newContext(), N = await open(ctxN);
  await N.evaluate(sub => Profile.cloud._emuSignIn(sub, 'Emu Months'), SUB2);
  await N.evaluate(() => Profile.cloud.sync());
  const m2 = await state(N);
  ok(m2.ids.length === 3 && m2.stats.games === 3, `a new browser gets all three months (${m2.ids.length})`);

  // 5. the account panel shows the backup line
  await A.evaluate(() => Profile.openPanel({ edit: true }));
  await A.waitForSelector('.pf-cloud');
  ok(/Backed up/.test(await A.textContent('.pf-cloud')), 'panel says Backed up');
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
} catch (e) { ok(false, 'crashed: ' + (e.stack || e)); }
await browser.close(); server.close();
console.log(`\nemulator page test (${engine}): ${bad ? bad + ' failed' : 'all passed'}`);
process.exit(bad ? 1 : 0);
