// The phone's Back and My stats, in WebKit and Chrome on demo.html: node test/back.page.mjs
// (Playwright from ~/.claude/tools; ROOT=<folder> tests another copy of the kit)
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const ROOT = process.env.ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
const pw = createRequire(join(homedir(), '.claude/tools/package.json'))('playwright');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/hub') { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<a id="go" href="/demo.html">demo</a> <a id="stats" href="/demo.html?stats">stats</a>'); return; }
  // early.html: a game whose own Back handler is added before Profile.init and also closes My stats (Texas Hold'em, Risk)
  if (p === '/early') { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<a id="go" href="/early.html">demo</a>'); return; }
  if (p === '/early.html') { const h = await readFile(join(ROOT, 'demo.html'), 'utf8'), own = h.replace(/<script src="profile\.js[^>]*><\/script>/, m => m + "<script>addEventListener('popstate', () => { if (Profile.isOpen()) { Profile.closePanel(); history.pushState({ game: 1 }, ''); } });</script>"); r.writeHead(own === h ? 500 : 200, { 'Content-Type': 'text/html' }); r.end(own); return; }
  try { const d = await readFile(join(ROOT, p)); r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'text/plain' }); r.end(d); } catch (e) { r.writeHead(404); r.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
let bad = 0;
const ok = (name, good, info) => { if (!good) bad++; console.log((good ? 'ok   ' : 'FAIL ') + name + (!good ? '  ' + JSON.stringify(info) : '')); };
setTimeout(() => { console.log('FAIL out of time'); process.exit(3); }, 280000).unref();

for (const engine of ['webkit', 'chromium']) {
  const b = await pw[engine].launch(), c = await b.newContext({ viewport: { width: 393, height: 659 } }), p = await c.newPage();
  p.setDefaultTimeout(6000);
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
  const see = () => p.evaluate(() => ({ at: location.pathname + location.hash, open: !!document.querySelector('.pf-panel'), sheets: window.sheets, pops: window.pops, len: history.length }));
  const go = async (link = '#go') => { await p.goto(BASE + '/hub'); await p.click(link); await p.waitForFunction(() => window.Profile); await p.evaluate(() => { window.pops = 0; window.sheets = 0; addEventListener('popstate', () => pops++); }); await p.waitForTimeout(120); };
  const open = async () => { await p.click('#me'); await p.waitForTimeout(120); };
  const close = async () => { await p.click('.pf-x'); await p.waitForTimeout(150); };
  const back = async () => { await p.goBack({ timeout: 3000, waitUntil: 'commit' }).catch(() => {}); await p.waitForTimeout(250); return see(); };
  const t = async (name, f) => { try { await f(); } catch (e) { ok(`${engine}: ${name}`, false, e.message.split('\n')[0]); } };
  let s;
  await t('Back', async () => {
    await go(); await open(); s = await back(); ok(`${engine}: Back closes My stats and stays in the game`, s.at === '/demo.html' && !s.open, s);
    ok(`${engine}: the game never hears about that Back`, s.pops === 0, s);
    s = await back(); ok(`${engine}: the next Back leaves as usual`, s.at === '/hub', s);
  });
  await t('X', async () => {
    await go(); await open(); await close(); s = await see(); ok(`${engine}: X closes it`, !s.open && s.at === '/demo.html' && s.pops === 0, s);
    s = await back(); ok(`${engine}: after X, one Back leaves (no dead tap)`, s.at === '/hub', s);
    await go(); for (let i = 0; i < 3; i++) { await open(); await close(); } await open(); await p.keyboard.press('Escape'); await p.waitForTimeout(150); s = await back(); ok(`${engine}: after four openings too`, s.at === '/hub', s);
  });
  await t('reload', async () => {
    await go(); await open(); await p.reload(); await p.waitForTimeout(400); s = await back(); ok(`${engine}: reloaded with it open: one Back leaves`, s.at === '/hub', s);
    await go(); await open(); await back(); await p.goForward().catch(() => {}); await p.waitForTimeout(300); s = await see(); ok(`${engine}: Forward opens nothing`, s.at === '/demo.html' && !s.open, s);
    s = await back(); ok(`${engine}: and Back still leaves`, s.at === '/hub', s);
  });
  await t('?stats', async () => {
    await go('#stats'); s = await see(); ok(`${engine}: the Hub's ?stats link opens it`, s.open, s);
    s = await back(); ok(`${engine}: Back from there goes straight to the Hub`, s.at === '/hub', s);
  });
  await t('own entry', async () => {
    await go(); await p.evaluate(() => { Profile.onChange(w => { if (w === 'open') setTimeout(() => { history.pushState({ depth: 1 }, ''); window.own = 1; }, 0); }); addEventListener('popstate', () => { if (Profile.isOpen()) Profile.closePanel(); }); });
    const n = (await see()).len; await open(); s = await see(); ok(`${engine}: a game that adds its own entry gets no second one`, s.len === n + 1, { n, s });
    s = await back(); ok(`${engine}: and its own handler still closes it`, s.at === '/demo.html' && !s.open && s.pops === 1, s);
    s = await back(); ok(`${engine}: then Back leaves`, s.at === '/hub', s);
  });
  await t('early handler', async () => {
    await p.goto(BASE + '/early'); await p.click('#go'); await p.waitForFunction(() => window.Profile); await p.waitForTimeout(120);
    await open(); s = await see(); ok(`${engine}: a game's own Back handler added before init: My stats opens`, s.open, s);
    s = await back(); ok(`${engine}: Back closes it`, s.at === '/early.html' && !s.open, s);
    s = await back(); ok(`${engine}: and the next Back leaves (no dead press)`, s.at === '/early', s);
  });
  await t('sheets', async () => {
    const sheet = () => p.evaluate(() => { window.openS = () => { let done; const close = () => { if (!done) return; sheets--; const d = done; done = null; d(); }; sheets++; done = Profile.backStep(close); return close; }; window.shut = openS(); });
    await go(); await sheet(); await p.waitForTimeout(100); await open(); s = await back(); ok(`${engine}: Back closes My stats over a sheet, the sheet stays`, !s.open && s.sheets === 1, s);
    s = await back(); ok(`${engine}: then the sheet`, s.sheets === 0 && s.at === '/demo.html', s); s = await back(); ok(`${engine}: then leaves`, s.at === '/hub', s);
    await go(); await sheet(); await p.waitForTimeout(100); await p.evaluate(() => { shut(); shut = openS(); }); await p.waitForTimeout(150); s = await back(); ok(`${engine}: a sheet swapped for another is still one step`, s.sheets === 0 && s.at === '/demo.html', s); s = await back(); ok(`${engine}: with nothing left over`, s.at === '/hub', s);
    await go(); await sheet(); await p.waitForTimeout(100); await p.evaluate(() => { shut(); history.pushState({ tab: 'x' }, '', '#x'); }); await p.waitForTimeout(150); s = await see(); ok(`${engine}: a sheet that closes into another tab stays in that tab`, s.at === '/demo.html#x', s);
    s = await back(); ok(`${engine}: Back from that tab is one step and the game hears it`, s.at === '/demo.html' && s.pops >= 1, s); s = await back(); ok(`${engine}: then leaves`, s.at === '/hub', s);
  });
  await t('ask', async () => {
    await go();
    const ask = o => p.evaluate(o => { window.answer = 'waiting'; Profile.confirmQuit('g', o).then(v => { window.answer = v; }); }, o), says = () => p.evaluate(() => { const d = document.querySelector('.pf-dlg'); return { answer: window.answer, text: d && d.innerText.replace(/\s+/g, ' ') }; });
    await ask({}); s = await says(); ok(`${engine}: a normal game is not asked about unless the game wants it`, s.answer === true && !s.text, s);
    await ask({ always: true }); s = await says(); ok(`${engine}: always: asks, without the line about a loss`, s.answer === 'waiting' && /^Quit this game\? Keep playing Quit$/.test(s.text || ''), s);
    await p.click('.pf-dlg [data-a="0"]'); await p.waitForTimeout(150); s = await says(); ok(`${engine}: Keep playing = no`, s.answer === false && !s.text, s);
    await ask({ always: true }); await p.click('.pf-dlg [data-a="1"]'); await p.waitForTimeout(150); s = await says(); ok(`${engine}: Quit = yes`, s.answer === true, s);
    await p.evaluate(() => { Profile.setChallenge(true); Profile.begin({ key: 'c1', mode: 'computer', level: 'medium', players: 2 }); }); await ask({ always: true }); s = await says(); ok(`${engine}: a challenge game still says it counts as a loss`, /^Quit this challenge game\? It counts as a loss\./.test(s.text || ''), s);
  });
  await t('Back on the ask box', async () => {
    const ask = () => p.evaluate(() => { window.answer = 'waiting'; window.told = 0; Profile.confirmQuit('g', { always: true }).then(v => { window.answer = v; told++; if (v && window.then) window.then(); }); }), box = async () => ({ ...await see(), ...await p.evaluate(() => ({ box: !!document.querySelector('.pf-ask'), answer: window.answer, told: window.told })) });
    await go(); await ask(); await p.waitForTimeout(120); await back(); s = await box(); ok(`${engine}: Back on the first screen closes the box and means Keep playing`, s.at === '/demo.html' && !s.box && s.answer === false && s.told === 1 && s.pops === 0, s);
    s = await back(); ok(`${engine}: the next Back leaves`, s.at === '/hub', s);
    for (const a of ['0', '1']) { await go(); await ask(); await p.waitForTimeout(120); await p.click(`.pf-dlg [data-a="${a}"]`); await p.waitForTimeout(200); s = await box(); ok(`${engine}: answered ${a === '1' ? 'yes' : 'no'}: said once, still in the game`, s.answer === (a === '1') && s.told === 1 && s.at === '/demo.html' && s.pops === 0, s); s = await back(); ok(`${engine}: then one Back leaves (no dead press)`, s.at === '/hub', s); }
    await go(); await ask(); await p.click('.pf-dlg [data-a="0"]'); await p.waitForTimeout(200); s = await back(); ok(`${engine}: answered at once: one Back leaves too`, s.at === '/hub', s);
    // over a sheet that is itself a layer
    await go(); await p.evaluate(() => { let d; sheets++; d = Profile.backStep(() => { sheets--; d(); }); }); await p.waitForTimeout(100); await ask(); await p.waitForTimeout(120); await back(); s = await box(); ok(`${engine}: over a sheet, Back closes only the box`, !s.box && s.answer === false && s.sheets === 1 && s.at === '/demo.html', s);
    s = await back(); ok(`${engine}: then the sheet`, s.sheets === 0 && s.at === '/demo.html', s); s = await back(); ok(`${engine}: then leaves`, s.at === '/hub', s);
    // a menu that closes as the box opens
    await go(); await p.evaluate(() => { sheets++; window.d = Profile.backStep(() => { sheets--; d(); }); }); await p.waitForTimeout(100); await p.evaluate(() => { sheets--; d(); }); await ask(); await p.waitForTimeout(150); await back(); s = await box(); ok(`${engine}: a menu swapped for the box is one step`, !s.box && s.answer === false && s.at === '/demo.html', s); s = await back(); ok(`${engine}: and then leaves`, s.at === '/hub', s);
    // yes, and the game then changes its own history
    await go(); await p.evaluate(() => { history.pushState({ screen: 'game' }, '', '#game'); window.then = () => history.back(); }); await ask(); await p.waitForTimeout(120); await p.click('.pf-dlg [data-a="1"]'); await p.waitForTimeout(400); s = await box(); ok(`${engine}: yes, then the game's own history.back() leaves its own screen`, s.at === '/demo.html' && s.answer === true && s.pops === 1, s); s = await back(); ok(`${engine}: and Back leaves`, s.at === '/hub', s);
    await go(); await p.evaluate(() => { window.then = () => history.pushState({ screen: 'home' }, '', '#home'); }); await ask(); await p.waitForTimeout(120); await p.click('.pf-dlg [data-a="1"]'); await p.waitForTimeout(400); s = await box(); ok(`${engine}: yes, then a new screen of the game`, s.at === '/demo.html#home', s); s = await back(); ok(`${engine}: Back from it is one step`, s.at === '/demo.html', s); s = await back(); ok(`${engine}: and then leaves`, s.at === '/hub', s);
  });
  // a game whose menu has a history entry of its own (Checkers): the menu closes with history.back() just as a kit box opens
  const box = async () => ({ ...await see(), ...await p.evaluate(() => ({ box: !!document.querySelector('.pf-ask'), answer: window.answer, state: history.state })) });
  const menu = (what, when) => p.evaluate(([what, when]) => {
    history.pushState({ layer: 'menu' }, '');
    const open = () => { if (what === 'stats') { Profile.openPanel(); return; } window.answer = 'waiting'; Profile.confirmQuit('g', { always: true }).then(v => { window.answer = v; }); };
    if (when === 'before') { history.back(); open(); } else { open(); if (when === 'after') history.back(); else setTimeout(() => history.back(), when); }
  }, [what, when]);
  for (const when of ['after', 'before', 15, 25, 35, 120]) await t(`menu ${when}`, async () => {
    const tag = `${engine}: a menu steps back ${typeof when === 'number' ? when + ' ms after' : 'just ' + when} the box opens`;
    await go(); await menu('ask', when); await p.waitForTimeout(400); s = await box(); ok(`${tag}: the box stays`, s.box && s.answer === 'waiting' && s.at === '/demo.html', s);
    await back(); s = await box(); ok(`${tag}: Back closes it`, !s.box && s.answer === false && s.at === '/demo.html', s);
    if (!(when > 30)) { s   /* later than that, the menu's own entry is under the box's: the game's to answer for */ = await back(); ok(`${tag}: and the next Back leaves`, s.at === '/hub', s); }
    await go(); await menu('ask', when); await p.waitForTimeout(400); await p.click('.pf-dlg [data-a="1"]'); await p.waitForTimeout(250); s = await box(); ok(`${tag}: Quit = yes`, s.answer === true && s.at === '/demo.html', s);
    await go(); await menu('stats', when); await p.waitForTimeout(400); s = await see(); ok(`${tag} (My stats): it stays open`, s.open && s.at === '/demo.html', s);
    s = await back(); ok(`${tag} (My stats): Back closes it`, !s.open && s.at === '/demo.html', s);
  });
  await t('menu, quick answer', async () => {
    await go(); await menu('ask', 'after'); await p.evaluate(() => document.querySelector('.pf-dlg [data-a="0"]')?.click()); await p.waitForTimeout(400); s = await box(); ok(`${engine}: answered while the menu is still stepping back`, s.answer === false && !s.box && s.at === '/demo.html', s);
    s = await back(); ok(`${engine}: then one Back leaves`, s.at === '/hub', s);
  });
  await t('a back() that goes nowhere', async () => {
    const q = await c.newPage(); await q.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort()); await q.goto(BASE + '/demo.html'); await q.evaluate(() => { history.go(5); Profile.openPanel(); }); await q.waitForTimeout(900);
    await q.goBack({ timeout: 3000, waitUntil: 'commit' }).catch(() => {}); await q.waitForTimeout(250); const o = await q.evaluate(() => ({ at: location.pathname, open: !!document.querySelector('.pf-panel') })); ok(`${engine}: a step that goes nowhere doesn't switch Back off`, o.at === '/demo.html' && !o.open, o); await q.close();
  });
  ok(`${engine}: no page errors`, !errs.length, errs);
  await b.close();
}
server.closeAllConnections(); server.close();
console.log(bad ? `FAILED ${bad}` : 'PASS'); process.exit(bad ? 1 : 0);
