// Records the game frame by frame: real rules and real input events, on a clock this script steps.
import { chromium } from 'playwright'; import { mkdirSync, writeFileSync, rmSync } from 'fs';
const out = process.argv[2], url = process.argv[3] || 'http://localhost:5199/', FPS = 30; rmSync(out + '/f', { recursive: true, force: true }); mkdirSync(out + '/f', { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=gl', '--enable-gpu', '--ignore-gpu-blocklist'] });
const init = () => {
  localStorage.setItem('nostrplanet.options', JSON.stringify({ quality: 'high' })); // the stepped clock would look like a slow machine
  let T = 1000, Q = []; performance.now = () => T; window.requestAnimationFrame = (f) => Q.push(f); window.__log = []; window.__t = 0;
  window.__step = (dt) => { if (window.__bot && window.qa?.me) window.__bot(dt); T += dt * 1000; window.__t += dt; const q = Q; Q = []; q.forEach((f) => f(T)); };
  const ev = (k, code) => window.dispatchEvent(new KeyboardEvent(k, { code, bubbles: true })), held = new Set();
  window.key = (c, d) => { if (d === held.has(c)) return; d ? held.add(c) : held.delete(c); ev(d ? 'keydown' : 'keyup', c); }; window.press = (c) => { ev('keydown', c); ev('keyup', c); };
  window.tap = (s) => { const l = [...document.querySelectorAll('button')], e = l.find((q) => q.textContent === s) || l.find((q) => q.textContent.startsWith(s)); if (!e) throw new Error('no button ' + s); e.click(); };
  let mx = 960, my = 400, down = false; const C = () => document.querySelector('#c');
  window.mouse = (x, y) => { mx += (x - mx) * 0.35; my += (y - my) * 0.35; window.dispatchEvent(new PointerEvent('pointermove', { clientX: mx, clientY: my })); };
  window.hold = (d) => { if (d === down) return; down = d; d ? C().dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: mx, clientY: my, bubbles: true })) : window.dispatchEvent(new PointerEvent('pointerup', { button: 0 })); };
  window.scr = (p, h = 0.6) => { const v = p.clone().multiplyScalar(36 + qa.view.planet.ground(p) + h).project(qa.view.cam); return [(v.x * .5 + .5) * innerWidth, (.5 - v.y * .5) * innerHeight]; };
  window.D = (a, b) => a.distanceTo(b) * 36; window.dir = (a, b) => b.clone().addScaledVector(a, -a.dot(b)).normalize();
  window.turnTo = (d, k) => { const f = qa.view.camF; f.lerp(d, k).addScaledVector(qa.me.p, -f.dot(qa.me.p)).normalize(); };
  window.unbuild = () => { C().dispatchEvent(new PointerEvent('pointerdown', { button: 2, bubbles: true })); window.dispatchEvent(new PointerEvent('pointerup', { button: 2 })); };
  window.walk = (d) => { const f = qa.view.camF, r = f.clone().cross(qa.me.p), y = d ? d.dot(f) : 0, x = d ? d.dot(r) : 0; key('KeyW', y > .35); key('KeyS', y < -.35); key('KeyD', x > .35); key('KeyA', x < -.35); };
  window.spot = (p, d, m) => p.clone().addScaledVector(d, m / 36).normalize();
  window.at = (base, ang, m) => { const r = base, t = dir(r, qa.sim.relays[1].p.distanceTo(r) > 0.01 ? qa.sim.relays[1].p : qa.sim.relays[2].p).applyAxisAngle(r, ang); return spot(r, t, m); };
  // ordinary play: shoot what is close, keep some distance, stay near a point
  window.fight = (home, side) => () => { const me = qa.me; let e = null, bd = 99, bs = 99; for (const q of qa.sim.enemies) { const d = D(q.p, me.p), z = d + (dir(me.p, q.p).dot(qa.view.camF) < 0.2 ? 6 : 0); if (d < 13 && z < bs) { bs = z; bd = d; e = q; } } const back = D(me.p, home) > 7 ? dir(me.p, home) : null;
    if (e) { mouse(...scr(e.p)); hold(true); const to = dir(me.p, e.p); turnTo(to, 0.035); walk(bd < 5 ? to.clone().negate() : back || to.clone().cross(me.p).multiplyScalar(Math.sin(__t * .9 + side) > 0 ? 1 : -1)); if (bd < 2) press('Space'); } else { hold(false); walk(back); } };
  window.base = (r, kinds, rad = 6) => kinds.forEach((k, i) => { const p = at(r, i / kinds.length * 6.283, k === 0 ? rad + 2.6 : rad); const why = qa.sim.blocked(k, p); if (why === 'Clear this spot first') qa.sim.props.forEach((q, j) => { if (D(qa.view.planet.props[j].p, p) < 1.3) { q.t = 60; } }); const keep = qa.me.p.clone(); qa.me.p.copy(p); qa.sim.act(qa.me.id, { a: 'build', k, p: p.toArray(), f: dir(p, r).negate().toArray() }); qa.me.p.copy(keep); });
};
const mk = async () => { const c = await b.newContext({ viewport: { width: 1920, height: 1080 } }), p = await c.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); await p.addInitScript(init); await p.goto(url); await p.waitForFunction(() => window.qa && document.querySelector('.btn.go'));
  await p.evaluate(() => { const f = qa.snd.fx.bind(qa.snd); qa.snd.fx = (...a) => { __log.push([__t, ...a]); f(...a); }; }); return p; };
let n = 0, vt = 0; const marks = [], fxlog = [];
const step = (ps, dt) => Promise.all(ps.map((p) => p.evaluate((d) => __step(d), dt)));
const run = async (ps, sec, { cap = true, speed = 1, shots = {}, until } = {}) => { const N = Math.round(sec * FPS), t0 = await ps[0].evaluate(() => { __log.length = 0; return __t; }), v0 = vt;
  for (let i = 0; i < N; i++) { await step(ps, speed / FPS); if (cap) { await ps[0].screenshot({ path: `${out}/f/${String(n++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 95 }); vt += 1 / FPS; } if (shots[i]) for (const [k, p] of ps.entries()) if (k === 0 || shots.both) await p.screenshot({ path: `${out}/${shots[i]}${k ? '-friend' : ''}.png` }); if (until && await ps[0].evaluate(until)) break; }
  if (cap) { const l = await ps[0].evaluate(() => ({ l: __log, night: qa.snd.night, danger: qa.snd.danger })); for (const [t, ...a] of l.l) fxlog.push([v0 + (t - t0) / speed, ...a]); marks.push([v0, vt, l.night, l.danger]); } };
const visit = async (p, key) => { await p.evaluate((k) => { tap('Find another planet'); document.querySelector('input').value = k; tap('Visit'); }, key); };
const find = (p, pal, from = 0) => p.evaluate(([pal, from]) => { for (let i = from; ; i++) { let x = i * 7919 + 13, k = ''; while (k.length < 64) { x = (x * 48271) % 2147483647; k += (x >>> 8 & 15).toString(16); } if (i > from + 400) throw new Error('no planet'); const q = new qa.Planet(k); if (q.pal.name === pal && !q.wet(q.relays[0])) return k; } }, [pal, from]);
const perks = { dmg: 2, rate: 2, multi: 1, hp: 2, speed: 1 };

// 1. title, three different planets
const a = await mk(); for (const pal of ['Coral', 'Meadow', 'Bloom']) { await visit(a, await find(a, pal, 3000)); await run([a], 0.4, { cap: false }); await run([a], 1.1, { shots: pal === 'Meadow' ? { 20: 'title' } : {} }); }
console.log('title done', n);
// 2. land and gather
await visit(a, await find(a, 'Meadow', 3000)); await a.evaluate(() => { tap('Land on'); window.__bot = null; }); await run([a], 4.2, { cap: false });
await a.evaluate(() => { const s = qa.sim, me = qa.me, pr = qa.view.planet.props; let b = 0, bd = 1e9; pr.forEach((q, i) => { const d = D(q.p, s.relays[0].p); if (q.k === 0 && d < bd && d > 15 && !qa.view.planet.wet(q.p)) { bd = d; b = i; } }); me.p.copy(spot(pr[b].p, dir(pr[b].p, s.relays[0].p), 7)); qa.view.camF.copy(dir(me.p, pr[b].p)); let tgt = b; window.__bot = () => { if (s.props[tgt].t > 0) { hold(false); let d2 = 1e9; pr.forEach((q, i) => { const d = D(q.p, me.p); if (s.props[i].t <= 0 && d < d2) { d2 = d; tgt = i; } }); } const p = pr[tgt].p, d = D(p, me.p); turnTo(dir(me.p, p), 0.04); mouse(...scr(p)); if (d > 5.5) { walk(dir(me.p, p)); hold(false); } else { walk(null); hold(true); } }; });
await run([a], 0.5, { cap: false }); await run([a], 4.6);
console.log('gather done', n);
// 3. build a ring of turrets by hand
await a.evaluate(() => { const s = qa.sim, me = qa.me, r = s.relays[0].p; hold(false); walk(null); s.res = [240, 190, 40]; s.props.forEach((q, i) => { if (D(qa.view.planet.props[i].p, r) < 10) q.t = 70; }); me.p.copy(at(r, 0, 4.5)); qa.view.camF.copy(dir(me.p, r)); const plan = [[1, 1.5], [1, 4.8], [2, 2.3], [3, 4], [0, 2.75], [0, 3.5]].map(([k, g]) => [k, at(r, g, k ? 5 : 8)]); let i = 0, w = 0; window.__bot = (dt) => { if (i >= plan.length) { if (w >= 0) { unbuild(); w = -1; } return; } const [k, p] = plan[i]; if (w === 0 && (i === 0 || plan[i - 1][0] !== k)) press('Digit' + (k + 1)); turnTo(dir(me.p, r), 0.05); walk(D(me.p, p) > 11 ? dir(me.p, p) : null); mouse(...scr(p, 0)); w += dt; if (w > 0.55 && D(me.aim, p) < 2.4) { hold(true); hold(false); i++; w = 0; } else if (w > 1.3) { i++; w = 0; } }; });
await run([a], 0.4, { cap: false }); await run([a], 4.8, { shots: { 110: 'building' } });
console.log('build done', n);
// 4. the planet turns: sunset, at double speed
await a.evaluate(() => { unbuild(); const s = qa.sim, r = s.relays[0].p; s.night = 2; s.res = [400, 400, 99]; qa.me.perks = {}; base(r, [1, 3, 1, 4, 2, 5], 6.5); s.enemies = s.enemies.filter((e) => D(e.p, r) > 22); s.clock = 4.5; s.turn(); qa.me.p.copy(spot(r, dir(r, s.sun).applyAxisAngle(r, 1.75), 8.5)); qa.view.camF.copy(dir(qa.me.p, s.sun)); let w = 0; window.__bot = (dt) => { w += dt; hold(false); turnTo(dir(qa.me.p, s.sun), 0.05); walk(null); mouse(700, 420); }; });
await run([a], 0.5, { cap: false }); await run([a], 6.2, { speed: 2, shots: { 150: 'sunset', 175: 'sunset-b' } });
console.log('sunset done', n);
// 5. two players, introduced by live Nostr relays, holding a night together
const h = await mk(), g = await mk(); await visit(h, await find(h, 'Bloom', 9000)); await h.evaluate(() => tap('Land on')); await run([h], 0.2, { cap: false });
await h.evaluate(() => { qa.net.host(false); }); const code = await h.evaluate(() => qa.net.code); await g.evaluate((c) => { tap('Play together'); document.querySelector('input').value = c; tap('Join'); }, code);
for (let i = 0; i < 400 && !(await g.evaluate(() => qa.sim.ghost && qa.net.count === 1)); i++) { await step([h, g], 1 / 30); await new Promise((r) => setTimeout(r, 50)); } { const k = await h.evaluate(() => qa.sim.players.size); console.log('co-op linked', k); if (k < 2) throw new Error('friend did not join'); }
await h.evaluate((pk) => { const s = qa.sim, r = s.relays[0].p; s.night = 6; s.res = [420, 380, 60]; s.props.forEach((q, i) => { if (D(qa.view.planet.props[i].p, r) < 9) { q.t = 70; s.ev({ e: 'fell', p: qa.view.planet.props[i].p, k: 0, n: i }); } }); { const f = s.rifts.find((q) => q.goal === 0).p, d0 = dir(r, f); for (const [k, a, m] of [[1, 1, 6], [1, -1, 6], [3, 1.9, 5.5], [2, -2.1, 5.5], [4, 2.9, 5], [0, 0.45, 10], [0, -0.45, 10]]) { const p = spot(r, d0.clone().applyAxisAngle(r, a), m), keep = qa.me.p.clone(); qa.me.p.copy(p); s.act(qa.me.id, { a: 'build', k, p: p.toArray(), f: dir(p, r).negate().toArray() }); qa.me.p.copy(keep); } } for (const q of s.players.values()) { q.perks = { ...pk }; q.hp = s.maxHp(q); } s.clock = 0.1; }, perks);
await step([h, g], 1 / 30); await new Promise((r) => setTimeout(r, 300));
const place = (p, side) => p.evaluate((side) => { const s = qa.sim, r = s.relays[0].p, f = s.rifts.find((q) => q.goal === 0).p; const at = spot(r, dir(r, f).applyAxisAngle(r, side), 5.5); qa.me.p.copy(at); qa.view.camF.copy(dir(at, f)); window.__home = at; window.__bot = () => { walk(null); hold(false); mouse(...scr(spot(at, dir(at, f), 9))); }; }, side);
await place(h, 0.25); await step([h, g], 1 / 30); await place(g, -0.3);
await run([h, g], 30, { cap: false, until: () => qa.sim.enemies.filter((e) => D(e.p, qa.me.p) < 9).length >= 5 }); for (const [p, k] of [[h, 0], [g, 2]]) await p.evaluate((k) => { window.__bot = fight(__home, k); }, k);
await run([h, g], 11, { shots: { both: true, 20: 'coop-a', 60: 'coop-b', 110: 'coop-c', 170: 'coop-d', 250: 'coop-e' } });
console.log('alive', await h.evaluate(() => [...qa.sim.players.values()].map((p) => Math.round(p.hp))));
console.log('co-op done', n);
// 6. lighting a second relay in daylight
await a.evaluate(() => { const s = qa.sim; s.enemies = []; s.dark = false; s.res = [200, 200, 40]; let i = 1; const c = [1, 2, 3, 4]; s.clock = 31; s.turn(); i = c.sort((x, y) => s.light(s.relays[y].p) - s.light(s.relays[x].p))[0]; s.clock = 45; s.turn(); if (s.light(s.relays[i].p) < 0.3) { s.clock = 20; s.turn(); } const r = s.relays[i].p; qa.me.p.copy(spot(r, dir(r, s.relays[0].p), 11)); qa.view.camF.copy(dir(qa.me.p, r)); let lit = 0; window.__bot = () => { s.enemies = s.enemies.filter((e) => D(e.p, r) > 14); hold(false); turnTo(dir(qa.me.p, r), 0.04); mouse(960, 400); if (D(qa.me.p, r) > 5) walk(dir(qa.me.p, r)); else { walk(null); if (!lit++) press('KeyF'); } }; });
await run([a], 0.4, { cap: false }); await run([a], 3.6, { shots: { 62: 'relay' } });
// 7. out
await a.evaluate(() => { window.__bot = null; press('Escape'); tap('Leave planet'); }); await run([a], 0.5, { cap: false }); await run([a], 2.4);
console.log('frames', n, 'seconds', vt.toFixed(1), 'sounds', fxlog.length);
// sound: replay the logged cues and the game's own music into an offline context
const wav = await a.evaluate(async ({ fxlog, marks, dur }) => {
  const { Sound } = await import('/src/audio.ts'), rate = 44100, off = new OfflineAudioContext(2, Math.ceil(dur * rate), rate); let now = 0;
  const px = new Proxy(off, { get: (o, k) => k === 'currentTime' ? now : k === 'state' ? 'running' : k === 'resume' ? async () => {} : typeof o[k] === 'function' ? o[k].bind(o) : o[k] }); const AC = window.AudioContext, SI = window.setInterval; window.AudioContext = function () { return px; }; window.setInterval = () => 0;
  const s = new Sound(); s.volume = 0.8; s.music = 0.75; s.start(); window.AudioContext = AC; window.setInterval = SI; s.play(true); let i = 0; fxlog.sort((x, y) => x[0] - y[0]);
  for (now = 0; now < dur; now += 0.02) { const m = marks.find((q) => now >= q[0] && now < q[1]); if (m) { s.night = m[2]; s.danger = m[3]; } while (i < fxlog.length && fxlog[i][0] <= now) { const [, ...a] = fxlog[i++]; s.fx(...a); } s.tick(); }
  const buf = await off.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1), o = new Int16Array(L.length * 2); for (let k = 0; k < L.length; k++) { o[k * 2] = Math.max(-1, Math.min(1, L[k])) * 32767; o[k * 2 + 1] = Math.max(-1, Math.min(1, R[k])) * 32767; } let t = ''; const u = new Uint8Array(o.buffer); for (let k = 0; k < u.length; k += 32768) t += String.fromCharCode(...u.subarray(k, k + 32768)); return btoa(t);
}, { fxlog, marks, dur: vt }); writeFileSync(out + '/sound.pcm', Buffer.from(wav, 'base64')); await b.close();
