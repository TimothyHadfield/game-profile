/* Headless check of a game's challenge games and game log, the same for every game.
 *   import { check } from '<...>/_profile/tools/challenge-check.mjs';
 *   await check({ game: 'cribbage', url, out, start, resume, leave, again, off, finish, need: ['sc', 'k'], x: ['hand'] });
 * Steps (each gets the page): start = new-game screen -> playing; leave = tap quit; resume = after a reload;
 * again = start another game while one is open (optional); off = check that help is off (optional);
 * slot = the record's slot when it isn't 'g' (an online game). finish = play the game on screen to its end. need / x = fields the finished record must have. */
import { createRequire } from 'node:module';
import path from 'node:path'; import os from 'node:os'; import fs from 'node:fs';
const require = createRequire(import.meta.url);
const pw = require(path.join(os.homedir(), '.claude/tools/node_modules/playwright'));

export async function check(o) {
  const bad = [], ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad.push(t); };
  if (o.out) fs.mkdirSync(o.out, { recursive: true });
  const run = async (tag, engine, ctxOpt, full) => {
    // localOnly: only the page's own server is reachable (games whose page opens a live database by itself). A dead proxy for
    // everything else plus no service worker: ctx.route alone lets a service worker's page through (seen in WebKit).
    const b = await pw[engine].launch(o.localOnly ? { proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1,localhost' } } : {}), ctx = await b.newContext(o.localOnly ? { ...ctxOpt, serviceWorkers: 'block' } : ctxOpt), page = await ctx.newPage();
    page.setDefaultTimeout(o.timeout || 15000);
    const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.accept());
    if (o.init) await ctx.addInitScript(o.init);
    let reached = 0; if (o.localOnly) { const home = new URL(o.url).origin; await ctx.route(u => u.origin !== home && /^https?:$/.test(u.protocol), r => r.abort()); page.on('response', r => { if (/^http/.test(r.url()) && new URL(r.url()).origin !== home) reached++; }); }
    const shot = n => (o.out ? page.screenshot({ path: path.join(o.out, `${tag}-${n}.png`) }) : null);
    const st = () => page.evaluate(k => ({ log: Profile.log(), open: Profile.openGame(k), stats: Profile.stats(), chal: Profile.isChallenge(k) }), o.slot || 'g');
    const markShown = () => page.evaluate(() => [...document.querySelectorAll('.pf-mark')].some(n => { const r = n.getBoundingClientRect(); return r.width > 20 && r.left >= 0 && r.right <= innerWidth + 1 && r.top >= 0 && r.bottom <= innerHeight + 1 && [0.1, 0.9].every(f => { const e = document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2); return e && (n === e || n.contains(e) || (getComputedStyle(n).pointerEvents === 'none' && e.contains(n))); }); }));
    const load = async () => { await page.goto(o.url, { waitUntil: 'load' }); await page.waitForFunction(() => window.Profile && Profile.version >= '2'); await page.waitForTimeout(400); if (o.ready) await o.ready(page); };
    try {
      await load();
      const sw = page.locator('.pf-chal:visible').first();
      if (o.setup) await o.setup(page);
      await sw.waitFor({ state: 'visible' });
      ok(!(await sw.locator('input').isChecked()), `${tag}: the switch is off by default`);
      const box = await sw.boundingBox(), vp = page.viewportSize();
      ok(o.scrollOk || (box.y >= 0 && box.y + box.height <= vp.height), `${tag}: the switch is on screen (${Math.round(box.y)}..${Math.round(box.y + box.height)} of ${vp.height})`);
      await sw.click(); ok(await sw.locator('input').isChecked(), `${tag}: the switch turns on`);
      await shot('1-new');
      await o.start(page); await page.waitForTimeout(500);
      let s = await st();
      ok(s.open && s.open.c === 1 && s.chal, `${tag}: an open challenge record exists as soon as it starts`);
      ok(await markShown(), `${tag}: the Challenge mark shows`);
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${tag}: no sideways scroll`);
      await shot('2-play');
      if (full) {
        if (o.off) ok(await o.off(page), `${tag}: undo / hints are off`);
        const id = s.open.i;
        if (o.resume) {
          if (o.move) await o.move(page);
          await load(); s = await st();
          ok(s.log.length === 0 && s.open && s.open.i === id, `${tag}: closing the page is not an abort`);
          await o.resume(page); await page.waitForTimeout(400); s = await st();
          ok(s.open && s.open.i === id && s.chal && await markShown(), `${tag}: resumed as the same challenge game`);
        }
        await o.leave(page); const dlg = page.locator('.pf-dlg');
        await dlg.waitFor({ state: 'visible' }); ok(/loss/.test(await dlg.textContent()), `${tag}: quitting says it counts as a loss`); await shot('3-quit');
        await dlg.locator('[data-a="0"]').click(); s = await st(); ok(s.open && s.open.i === id && s.log.length === 0, `${tag}: Keep playing keeps it`);
        await o.leave(page); await dlg.locator('[data-a="1"]').click(); await page.waitForTimeout(500); s = await st();
        ok(s.log.length === 1 && s.log[0].r === 'a' && s.log[0].c === 1 && s.stats.losses === 1 && (!s.open || s.open.i !== id), `${tag}: quit = one abort, one loss`);
        if (o.home) await o.home(page);
        if (o.lost) {   // the save disappears while the page is closed
          if (o.setup) await o.setup(page);
          await o.start(page); await page.waitForTimeout(400); const b4 = await st(); await page.evaluate(o.lost); await load(); s = await st();
          ok(b4.open && b4.open.c === 1 && s.log.length === b4.log.length + 1 && s.log.at(-1).r === 'a' && s.log.at(-1).i === b4.open.i && (!s.open || s.open.i !== b4.open.i), `${tag}: page closed and the save gone = abort`);
        }
        const n0 = (await st()).log.length;
        if (o.setup) await o.setup(page);
        await page.locator('.pf-chal:visible').first().click();
        await o.start(page); await page.waitForTimeout(300); s = await st();
        ok(s.open && !s.open.c && !(await markShown()), `${tag}: switch off = a regular game, no mark`);
        if (o.finish) {
          await o.finish(page); await page.waitForFunction(n => Profile.log().length > n, n0, { timeout: o.finishMs || 60000 }); s = await st();
          const g = s.log.at(-1); console.log('     ' + JSON.stringify(g));
          ok(['w', 'l', 'd', 'p'].includes(g.r) && !g.c && !s.open, `${tag}: the finished game is recorded as a regular one`);
          (o.need || []).forEach(k => ok(g[k] != null, `${tag}: it has "${k}"`));
          (o.x || []).forEach(k => ok(g.x && g.x[k] != null, `${tag}: it has its own number "${k}"`));
          if (o.verify) { const v = await o.verify(g, page); ok(v === true, `${tag}: the numbers add up ${v === true ? '' : v}`); }
          await page.waitForTimeout(600); await page.reload(); await page.waitForTimeout(700);
          ok((await st()).log.length === n0 + 1, `${tag}: still one record after a reload`);
        }
      }
      await page.evaluate(() => Profile.openPanel()); await page.waitForTimeout(350); await shot('4-stats');
      ok(await page.evaluate(() => { const p = document.querySelector('.pf-panel').getBoundingClientRect(), b = document.querySelector('.pf-body'); return p.right <= innerWidth + 1 && b.scrollWidth <= b.clientWidth + 1; }), `${tag}: the Stats tab fits`);
    } catch (e) { ok(false, `${tag}: ${String(e.message).split('\n')[0]}`); await shot('x-fail'); }
    if (o.localOnly) ok(!reached, `${tag}: nothing outside this computer was reached (${reached})`);
    ok(!errs.length, `${tag}: no page errors ${errs.slice(0, 2).join(' | ')}`);
    await b.close();
  };
  await run('393', 'webkit', { ...pw.devices['iPhone 15'], viewport: { width: 393, height: 659 } }, true);
  await run('1280', 'chromium', { viewport: { width: 1280, height: 800 } }, false);
  console.log(bad.length ? `\n${bad.length} FAILED` : '\nall ok'); process.exitCode = bad.length ? 1 : 0;
}
