// Checks the title menu at the window sizes the jam tests: node tools/menu.mjs [url] [screenshot folder]
import { chromium } from 'playwright';
const url = process.argv[2] || 'http://localhost:5199/', out = process.argv[3];
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ok = (n, v, x = '') => { console.log(v ? 'PASS' : 'FAIL', n, x); if (!v) process.exitCode = 1; };
const c = await b.newContext({ permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage();
await p.goto(url); await p.waitForSelector('text=Land here');
for (const [width, height] of [[1920, 1080], [1366, 768], [2560, 1440], [3440, 1440], [1024, 640]]) {
  await p.setViewportSize({ width, height }); await p.waitForTimeout(500);
  const bad = await p.evaluate(() => [...document.querySelectorAll('.card h1,.card p,.card button,.card a')].filter((e) => { const r = e.getBoundingClientRect(); return r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth; }).map((e) => e.textContent.slice(0, 30)));
  ok(`menu fits ${width}x${height}`, !bad.length, bad.join(' | ')); if (out) await p.screenshot({ path: `${out}/menu-${width}.png` });
}
ok('IP notice', await p.isVisible('.note')); ok('no Iris link', !(await p.content()).includes('iris.to'));
await p.click('button.key'); await p.waitForTimeout(150); const t = await p.evaluate(() => navigator.clipboard.readText()); ok('key copied', /^npub1[a-z0-9]{58}$/.test(t));
await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('blocked')); }); await p.waitForTimeout(1300); await p.click('button.key'); await p.waitForTimeout(150); ok('blocked clipboard shows key', (await p.textContent('.key.full')) === t);
await b.close();
