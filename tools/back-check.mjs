// back-check (profile kit 2.3): the phone's Back closes My stats / Rules instead of leaving a game's site. Copy
// UNCHANGED to the game's tools/ and call it from tests/back-ui.mjs:
//
//   import { check } from '../tools/back-check.mjs';
//   await check({ dir: '<game folder>', shots: process.argv[2], ready: async p => {...}, layers: {
//     'My stats': { open: async p => {...}, shown: '.pf-panel', close: '.pf-x' },
//     Rules: { open: async p => {...}, shown: '.sheet', close: '[data-act="close"]' } }, more: async (p, ok, name) => {...} });
//
// Per layer, on a freshly opened first page (that is where it failed), iPhone WebKit and laptop Chrome: Back closes it
// and stays; the next Back leaves; closed by its button, one Back leaves (no dead tap); closed by Escape too.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { homedir } from 'node:os';
const pw = createRequire(join(homedir(), '.claude/tools/package.json'))('playwright');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

export async function check(o) {
  const server = createServer(async (q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]);
    if (p === '/hub') { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<a id="go" href="/game/">game</a>'); return; }
    p = p.replace(/^\/game/, ''); if (p.endsWith('/')) p += 'index.html';
    try { const d = await readFile(join(o.dir, p)); r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(d); } catch (e) { r.writeHead(404); r.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}`;
  let bad = 0;
  const ok = (name, good, info) => { if (!good) bad++; console.log((good ? 'ok   ' : 'FAIL ') + name + (good || info === undefined ? '' : '  ' + JSON.stringify(info))); };
  setTimeout(() => { console.log('FAIL out of time'); process.exit(3); }, o.ms || 240000).unref();
  for (const [name, engine, width, height] of [['phone', 'webkit', 393, 659], ['laptop', 'chromium', 1440, 900]]) {
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    const b = await pw[engine].launch(), c = await b.newContext({ viewport: { width, height }, serviceWorkers: 'block' }), p = await c.newPage();
    p.setDefaultTimeout(8000);
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
    const go = async () => { await p.goto(BASE + '/hub'); await p.click('#go'); await p.waitForFunction(() => document.readyState === 'complete'); await p.waitForTimeout(500); if (o.ready) await o.ready(p); await p.waitForTimeout(150); };
    const see = async s => ({ in: new URL(p.url()).pathname === '/game/', open: await p.locator(s).first().isVisible().catch(() => false) });
    const back = async () => { await p.goBack({ timeout: 4000, waitUntil: 'commit' }).catch(() => {}); await p.waitForTimeout(350); };
    // the page may keep its own tabs in the history: leaving takes as many Backs as before anything was opened
    const leave = async max => { let n = 0; while (n < max && (await see('body')).in) { await back(); n++; } return (await see('body')).in ? -1 : n; };
    for (const [what, l] of Object.entries(o.layers)) {
      try {
        await go(); const base = await leave(6);
        await go(); await l.open(p); await p.waitForTimeout(250); let s = await see(l.shown); ok(`${name}: ${what} opens`, s.in && s.open, s);
        if (o.shots) await p.screenshot({ path: `${o.shots}/${what.replace(/\W+/g, '-')}-${name}.png` });
        await back(); s = await see(l.shown); ok(`${name}: Back closes ${what} and stays in the game`, s.in && !s.open, s);
        if (!s.in) await go(); else { const n = await leave(6); ok(`${name}: then Back leaves as before`, n === base, { n, base }); await go(); }
        await l.open(p); await p.waitForTimeout(250); await p.locator(l.close).first().click(); await p.waitForTimeout(350); s = await see(l.shown); ok(`${name}: its button closes ${what}`, s.in && !s.open, s);
        let n = await leave(6); ok(`${name}: after that no dead Back`, n === base, { n, base });
        await go(); await l.open(p); await p.waitForTimeout(250); await p.keyboard.press('Escape'); await p.waitForTimeout(350); s = await see(l.shown);
        if (!s.open) { n = await leave(6); ok(`${name}: closed with Escape: no dead Back`, s.in && n === base, { n, base, s }); }
      } catch (e) { ok(`${name}: ${what}`, false, e.message.split('\n')[0]); }
    }
    if (o.more) { try { await go(); await o.more(p, (t, g, i) => ok(`${name}: ${t}`, g, i), name, { back, go, see }); } catch (e) { ok(`${name}: more`, false, e.message.split('\n')[0]); } }
    ok(`${name}: no page errors`, !errs.length, errs);
    await b.close();
  }
  server.closeAllConnections(); server.close();
  console.log(bad ? `FAILED ${bad}` : 'PASS'); process.exitCode = bad ? 1 : 0;
}
