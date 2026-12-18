import { chromium } from 'playwright';
const out = process.argv[2], url = process.argv[3] || 'http://localhost:5199/';
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true, args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 1440, height: 810 } }); const errs = [];
pg.on('pageerror', (e) => errs.push('PAGE ' + e.message)); pg.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errs.push(m.type() + ' ' + m.text().slice(0, 400)); });
await pg.goto(url); await pg.waitForTimeout(2500);
console.log(await pg.evaluate(() => { const g = qa.view.r.getContext(), i = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(i.UNMASKED_RENDERER_WEBGL) + ' ' + qa.view.quality; }));
await pg.screenshot({ path: out + '/1-title.png' });
await pg.click('text=Land here'); await pg.waitForTimeout(1500); await pg.mouse.move(900, 350); await pg.keyboard.down('KeyW'); await pg.waitForTimeout(900); await pg.keyboard.up('KeyW'); await pg.waitForTimeout(400);
await pg.screenshot({ path: out + '/2-day.png' });
// stage a defended base
await pg.evaluate(() => { const s = qa.sim, me = qa.me, r = s.relays[0].p; s.res = [900, 900, 300]; me.p.copy(r); const V = me.p.constructor; const f = qa.view.camF; let n = 0;
  for (let i = 0; i < 16; i++) { const p = r.clone(), d = f.clone().applyAxisAngle(r, i * 0.393); p.addScaledVector(d, (i % 2 ? 5.5 : 8) / 36).normalize(); s.act(me.id, { a: 'build', k: [1, 0, 2, 0, 3, 0, 4, 5][i % 8], p: p.toArray(), f: d.toArray() }); } });
await pg.keyboard.press('Digit2'); await pg.mouse.move(930, 300); await pg.waitForTimeout(700); await pg.screenshot({ path: out + '/3-build.png' }); await pg.keyboard.press('Digit2');
await pg.evaluate(() => { const s = qa.sim; s.night = 5; s.clock = 0.2; s.relays[1].lit = true; s.relays[1].hp = 300; s.owe(qa.me); });
await pg.waitForTimeout(1500); await pg.evaluate(() => { const s = qa.sim, r = s.relays[0].p; for (let i = 0; i < 34; i++) { const p = r.clone(), d = qa.view.camF.clone().applyAxisAngle(r, (i - 17) * 0.06); p.addScaledVector(d, (10 + (i % 5) * 1.6) / 36).normalize(); s.spawn([0, 1, 2, 3, 4, 0, 1][i % 7], p, 0); } const p = r.clone().addScaledVector(qa.view.camF, 14 / 36).normalize(); s.spawn(5, p, 0); });
await pg.mouse.move(760, 260); await pg.mouse.down(); await pg.waitForTimeout(1300); await pg.screenshot({ path: out + '/4-night.png' }); await pg.waitForTimeout(3500); await pg.screenshot({ path: out + '/5-fight.png' }); await pg.mouse.up();
console.log('fps', await pg.evaluate(() => new Promise((r) => { let n = 0; const t = performance.now(); const f = () => { n++; performance.now() - t > 3000 ? r((n / 3).toFixed(1)) : requestAnimationFrame(f); }; f(); })), await pg.evaluate(() => JSON.stringify(qa.view.r.info.render)), 'live', await pg.evaluate(() => qa.feed.live + ' relays ' + qa.pool.open));
console.log(errs.slice(0, 12).join('\n') || 'no errors'); await b.close();
