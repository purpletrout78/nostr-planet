// Headless balance and invariants: a simple bot plays whole runs without a renderer.
import { Planet, R } from '../src/planet';
import { Sim, dist, glide, tangent, toward, anyTangent } from '../src/sim';
import { BUILDS } from '../src/defs';
const skill = (process.argv[2] || 'good') as 'idle' | 'good';
function run(key: string) {
  const s = new Sim(new Planet(key)), me = s.addPlayer('bot', 'Bot', 0), log: string[] = []; let lastNight = 0, maxMs = 0, shade = 0, bright = 0;
  for (let i = 0; i < 30 * 60 * 30 && !s.over && !s.won; i++) {
    const dt = 1 / 30;
    if (skill === 'good' && me.dead <= 0) {
      if (me.offer) s.act('bot', { a: 'perk', i: 0 });
      let tgt = null as any, fire = false;
      const foes = s.enemies.filter((e) => dist(e.p, me.p) < 14).sort((a, b) => dist(a.p, me.p) - dist(b.p, me.p));
      const hurt = s.relays.filter((r) => r.lit && r.flash > 0)[0];
      const next = s.relays.findIndex((r) => !r.lit);
      if (foes[0]) { me.aim.copy(foes[0].p); fire = true; tgt = dist(foes[0].p, me.p) < 6 ? me.p.clone().addScaledVector(toward(me.p, foes[0].p), -0.2).normalize() : null; }
      else if (hurt || s.dark) tgt = (hurt || s.relays[0]).p;
      else if (next > 0 && s.can(s.lightPrice(next)) && s.structs.length >= 5 * s.lit) { tgt = s.relays[next].p; if (dist(me.p, tgt) < 6) s.act('bot', { a: 'light', i: next }); }
      else {
        const need = s.res[0] < 40 ? 0 : s.res[1] < 40 ? 1 : s.res[2] < 12 ? 2 : s.res[0] < s.res[1] ? 0 : 1;
        const star = s.stars.find((q) => dist(q.p, me.p) < 20);
        let b = -1, bd = 1e9; s.props.forEach((q, j) => { if (q.t <= 0 && s.planet.props[j].k === need) { const d = dist(s.planet.props[j].p, me.p); if (d < bd) { bd = d; b = j; } } });
        if (star) tgt = star.p; else if (b >= 0) { const p = s.planet.props[b].p; if (bd < 8) { me.aim.copy(p); fire = true; } else tgt = p; }
      }
      if (i % 15 === 0 && s.structs.length < 12 * s.lit) for (const r of s.relays) if (r.lit && dist(r.p, me.p) < 14) {
        const cnt = s.structs.filter((q) => dist(q.p, r.p) < 14).length; if (cnt >= 12) continue;
        const p = r.p.clone(); glide(p, anyTangent(p).applyAxisAngle(p, Math.random() * 6.28), 3 + Math.random() * 4);
        s.act('bot', { a: 'build', k: [1, 1, 2, 1, 3, 4][Math.floor(Math.random() * 6)], p: p.toArray(), f: anyTangent(p).toArray() });
      }
      if (i % 40 === 0 && s.structs.length >= 10) { const q = s.structs.find((q) => q.lvl < 3 && dist(q.p, me.p) < 6); if (q) s.act('bot', { a: 'up', id: q.id }); }
      me.fire = fire; if (tgt) { glide(me.p, toward(me.p, tgt), s.speed(me) * dt); tangent(me.p, me.f); }
    }
    if (Math.random() < dt * 0.2) s.feed(1); if (Math.random() < dt * 0.6) s.feed(7); if (Math.random() < dt * 0.02) s.feed(5);
    const t0 = performance.now(); s.step(dt); maxMs = Math.max(maxMs, i > 100 ? performance.now() - t0 : 0); s.events.length = 0;
    if (s.night !== lastNight) { lastNight = s.night; log.push(`n${s.night}:lit${s.lit},b${s.structs.length},hp${Math.round(s.relays[0].hp)},res${s.res}`); }
    if (i % 30 === 0) for (const e of s.enemies) s.light(e.p) < 0 ? shade++ : bright++;
    for (const e of s.enemies) if (!Number.isFinite(e.p.x)) throw new Error('NaN enemy');
    if (s.res.some((n) => n < 0 || !Number.isFinite(n))) throw new Error('bad resources ' + s.res);
  }
  // Round trip: a save must rebuild the same world.
  const a = s.save(), b = new Sim(new Planet(key)); b.load(JSON.parse(JSON.stringify(a))); if (b.structs.length !== s.structs.length || b.lit !== s.lit) throw new Error('save mismatch');
  console.log(key, s.planet.trait.id, s.won ? 'WON' : s.over ? 'LOST' : 'timeout', 'night', s.night, 'lit', s.lit, 'min', (s.t / 60).toFixed(1), 'kills', s.kills, 'dark/light enemies', (shade / Math.max(1, bright)).toFixed(1), 'worst step ms', maxMs.toFixed(1));
  if (process.argv[3]) console.log('  ' + log.join('\n  '));
}
for (const k of ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot']) run(k);
void BUILDS; void R;
