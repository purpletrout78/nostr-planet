import * as T from 'three';
import { BUILDS, Cost, DAY, NIGHT, PERKS } from './defs';
import { R } from './planet';
import { Player, Sim, dist, toward } from './sim';
import type { View } from './view';

export const $ = <E extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as E;
export function el(tag: string, cls = '', text = '') { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
const RES = ['wood', 'stone', 'shards'], txt = (e: Element, s: string) => { if (e.textContent !== s) e.textContent = s; };
export function costEl(c: Cost, have: Cost) { const s = el('span', 'cost'); c.forEach((n, i) => { if (!n) return; const a = el('span', have[i] < n ? 'no' : ''); a.title = RES[i]; a.append(el('i', 'ci k' + i), String(n)); s.append(a); }); return s; }
const v = new T.Vector3(), d = new T.Vector3(), rt = new T.Vector3();

export class Hud {
  build = -1; onBuild = (_k: number) => {}; onPerk = (_i: number) => {}; private bars: HTMLElement[] = []; private offerKey = ''; private perkKey = ''; private promptKey = ''; private toastT = 0; private bannerT = 0; private floats: { e: HTMLElement; p: T.Vector3; t: number }[] = []; private marks: HTMLElement[] = []; private slow = 0; private ctx = $<HTMLCanvasElement>('#map').getContext('2d')!; hidden = false; private resEl = [...document.querySelectorAll<HTMLElement>('#res .r')]; private shown: Cost = [-1, -1, -1]; private relayEl: HTMLElement[] = [];
  constructor() {
    BUILDS.forEach((b, i) => { const e = el('button') as HTMLButtonElement; e.append(el('kbd', '', String(i + 1)), el('b', '', b.name), el('div')); e.title = b.desc; e.onclick = () => { this.onBuild(i); e.blur(); }; $('#bar').append(e); this.bars.push(e); });
    for (let i = 0; i < 6; i++) { const r = el('div'); r.append(el('i')); $('#relays').append(r); this.relayEl.push(r); }
    for (let i = 0; i < 9; i++) { const m = el('div'); m.append(el('i'), el('span')); m.style.display = 'none'; $('#marks').append(m); this.marks.push(m); }
  }
  toast(s: string) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); this.toastT = 2.2; }
  banner(a: string, b = '', cls = '') { const e = $('#banner'); e.className = 'on ' + cls; e.children[0].textContent = a; e.children[1].textContent = b; this.bannerT = 3.6; }
  feed(s: string) { const u = $('#feed ul'); u.prepend(el('li', '', s)); while (u.children.length > 4) u.lastChild!.remove(); }
  float(p: T.Vector3, s: string, c: string) { if (this.floats.length > 16) return; const e = el('span', '', s); e.style.color = c; $('#float').append(e); this.floats.push({ e, p: p.clone(), t: 1.1 }); }
  reset() { $('#feed ul').replaceChildren(); this.floats.forEach((f) => f.e.remove()); this.floats = []; this.offerKey = this.perkKey = ''; this.shown = [-1, -1, -1]; }

  goal(sim: Sim, me: Player): string {
    const t = sim.structs.filter((s) => s.k > 0).length;
    if (me.dead > 0) return `Reassembling in ${Math.ceil(me.dead)}…`;
    const lum = sim.light(me.p); if (sim.dark) return sim.final ? 'All six relays are lit. Hold them until dawn.' : sim.clock < 0 ? 'The sun will not rise while a Censor stands.' : lum > 0.1 ? 'Night is on your home relay. It needs you.' : 'Keep the Static off your home relay until sunrise.';
    if (sim.night === 0 && t === 0 && !sim.can(sim.price(BUILDS[1].cost))) return 'Hold left click on trees and rocks to gather.';
    if (t === 0) return 'Press 2, then click near the relay to build a turret.';
    if (me.offer) return 'Pick an upgrade on the right.'; const hot = sim.rifts.find((q) => q.open && sim.relays[q.goal].flash > 0); if (hot) return 'A relay on the dark side is under attack.';
    if (lum < -0.15) return 'You are on the dark side. Static gathers here.';
    if (sim.clock < 14) return 'Sunset is close. Static will pour from the red rift.';
    if (sim.lit < 6) return sim.night < 1 && t < 3 ? 'Face a few turrets toward the red rift on the map.' : sim.won ? 'You won. See how long the signal lasts.' : `Light all six relays (${sim.lit}/6), then survive the night.`;
    return sim.won ? 'You won. See how long the signal lasts.' : 'Last stand tonight. Build everything you can.';
  }

  update(sim: Sim, me: Player, view: View, dt: number, live: boolean, peers: number, tip: string, prompt: { key: string; rows: { k: string; s: string; c?: Cost }[] } | null) {
    this.resEl.forEach((e, i) => { const n = Math.floor(sim.res[i]); if (n !== this.shown[i]) { e.children[1].textContent = String(n); if (n > this.shown[i] && this.shown[i] >= 0) { e.classList.add('pop'); setTimeout(() => e.classList.remove('pop'), 130); } this.shown[i] = n; } });
    const hp = Math.max(0, me.hp), mx = sim.maxHp(me), hb = $('#hpb'); (hb.children[0] as HTMLElement).style.transform = `scaleX(${hp / mx})`; hb.classList.toggle('low', hp / mx < 0.35); txt(hb.children[1], `${Math.ceil(hp)} / ${mx}`); $('#vig').style.opacity = String(me.dead > 0 ? 0.12 : Math.min(0.75, me.hurt * 1.5 + (hp / mx < 0.3 && me.dead <= 0 ? 0.25 : 0)));
    $('#hud').classList.toggle('night', sim.dark); txt($('#phase'), sim.dark ? `Night ${sim.night}` : `Day ${sim.night + 1}`); $('#fill').style.transform = `scaleX(${Math.max(0, Math.min(1, sim.clock / (sim.dark ? NIGHT : DAY)))})`; txt($('#clock'), String(Math.max(0, Math.ceil(sim.clock)))); ($('#aur').firstChild as HTMLElement).style.transform = `scaleX(${sim.aurora > 0 ? 1 : Math.min(1, sim.hearts / 30)})`;
    const fh = $('#feedhead'); fh.classList.toggle('live', live); txt(fh.children[1], (live ? 'Live from Nostr' : 'Simulated signal') + (peers ? ` · ${peers + 1} players` : ''));
    if ((this.slow -= dt) <= 0) {
      this.slow = 0.12; txt($('#goal'), this.goal(sim, me));
      this.bars.forEach((e, i) => { const c = sim.price(BUILDS[i].cost), k = c.join() + sim.can(c); e.classList.toggle('on', this.build === i); if (e.dataset.k !== k) { e.dataset.k = k; e.classList.toggle('poor', !sim.can(c)); e.children[2].replaceChildren(costEl(c, sim.res)); } });
      this.relayEl.forEach((e, i) => { const r = sim.relays[i]; (e.firstChild as HTMLElement).style.transform = `scaleX(${r.lit ? r.hp / r.max : 0})`; e.classList.toggle('hit', r.flash > 0); });
      const ok = JSON.stringify(me.offer) + me.owed; if (ok !== this.offerKey) { this.offerKey = ok; const o = $('#offer'); o.style.display = me.offer ? 'block' : 'none'; o.replaceChildren(); if (me.offer) { o.append(el('h3', '', me.owed > 1 ? `Choose one (${me.owed} waiting)` : 'Choose one')); me.offer.forEach((id, i) => { const p = PERKS.find((q) => q.id === id); if (!p) return; const b = el('button'), t = el('b', '', p.name); t.prepend(el('kbd', '', String(7 + i))); b.append(el('i', '', p.icon), t, el('span', '', p.desc)); b.onclick = () => this.onPerk(i); o.append(b); }); } }
      const pk = JSON.stringify(me.perks); if (pk !== this.perkKey) { this.perkKey = pk; $('#perks').replaceChildren(...PERKS.filter((p) => me.perks[p.id]).map((p) => { const s = el('span', '', p.icon + (me.perks[p.id] > 1 ? ' ' + me.perks[p.id] : '')); s.title = p.name; return s; })); }
      this.map(sim, me, view.camF);
    }
    txt($('#tip'), tip); const pk = prompt ? prompt.key : ''; if (pk !== this.promptKey) { this.promptKey = pk; const p = $('#prompt'); p.style.display = prompt ? 'flex' : 'none'; p.replaceChildren(...(prompt?.rows || []).map((r) => { const s = el('span'); s.append(el('kbd', '', r.k), r.s + ' '); if (r.c) s.append(costEl(r.c, sim.res)); return s; })); }
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) $('#toast').classList.remove('on'); if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) $('#banner').classList.remove('on');
    for (const f of this.floats) { f.t -= dt; v.copy(f.p).multiplyScalar(R + view.planet.ground(f.p) + 2 + (1.1 - f.t) * 1.8).project(view.cam); f.e.style.transform = `translate(${(v.x * 0.5 + 0.5) * innerWidth}px,${(0.5 - v.y * 0.5) * innerHeight}px) translate(-50%,-50%)`; f.e.style.opacity = String(Math.min(1, f.t * 2.5)); if (f.t <= 0) f.e.remove(); } this.floats = this.floats.filter((f) => f.t > 0);
    this.arrows(sim, me, view);
  }
  private arrows(sim: Sim, me: Player, view: View) {
    const list: { p: T.Vector3; c: string; s: string }[] = [];
    sim.rifts.forEach((r) => { if (r.open || (r.goal === 0 && sim.clock < 25)) list.push({ p: r.p, c: '#ff5d8a', s: 'rift' }); }); sim.relays.forEach((r, i) => { if (r.lit && r.flash > 0) list.push({ p: r.p, c: '#ffffff', s: i ? 'relay under attack' : 'home under attack' }); });
    if (!sim.dark) { let b = -1, bd = 1e9; sim.relays.forEach((r, i) => { const q = dist(r.p, me.p); if (!r.lit && q < bd) { bd = q; b = i; } }); if (b > 0 && sim.night > 0) list.push({ p: sim.relays[b].p, c: '#7df0ff', s: 'dark relay' }); } if (dist(me.p, sim.relays[0].p) > 20) list.push({ p: sim.relays[0].p, c: '#ffd166', s: 'home' });
    for (const p of sim.players.values()) if (p.id !== me.id) list.push({ p: p.p, c: `hsl(${p.hue * 360} 80% 70%)`, s: p.name });
    rt.crossVectors(view.camF, me.p); const cx = innerWidth / 2, cy = innerHeight * 0.5, W = Math.min(innerWidth * 0.3, 430), H = innerHeight * 0.27;
    this.marks.forEach((m, i) => { const q = list[i], far = q ? dist(q.p, me.p) : 0; if (!q || far < 12) { m.style.display = 'none'; return; } toward(me.p, q.p, d); const x = d.dot(rt), y = d.dot(view.camF), a = Math.atan2(x, y); m.style.display = 'grid'; m.style.color = q.c; m.style.transform = `translate(${cx + Math.sin(a) * W}px,${cy - Math.cos(a) * H}px)`; (m.children[0] as HTMLElement).style.transform = `rotate(${a}rad)`; const l = m.children[1] as HTMLElement; txt(l, `${q.s} ${Math.round(R * Math.acos(Math.max(-1, Math.min(1, me.p.dot(q.p)))))}m`); l.style.transform = `translateY(${Math.cos(a) > 0 ? 20 : -20}px)`; });
  }
  /** The whole sphere unrolled around you: centre is here, rim is the far side. */
  private map(sim: Sim, me: Player, f: T.Vector3) {
    const c = this.ctx, S = 160; c.clearRect(0, 0, 320, 320); c.fillStyle = 'rgba(13,17,48,.78)'; c.beginPath(); c.arc(S, S, 156, 0, 7); c.fill(); c.strokeStyle = 'rgba(190,205,255,.2)'; c.lineWidth = 2; for (const r of [52, 104]) { c.beginPath(); c.arc(S, S, r, 0, 7); c.stroke(); }
    rt.crossVectors(f, me.p);
    // shade the half of the planet that is in the dark
    for (let a = 0; a < 36; a++) for (let q = 0; q < 10; q++) { const th = ((a + 0.5) / 36) * Math.PI * 2, al = ((q + 0.5) / 10) * Math.PI, sa = Math.sin(al), ca = Math.cos(al); v.copy(me.p).multiplyScalar(ca).addScaledVector(rt, Math.sin(th) * sa).addScaledVector(f, Math.cos(th) * sa); const l = sim.light(v), k = Math.min(1, Math.max(0, l * 3 + 0.5)); c.fillStyle = `rgba(255,209,120,${(0.3 * k).toFixed(3)})`; if (k < 0.02) continue; const r0 = (q / 10) * 150, r1 = r0 + 15.4, t0 = th - 0.09 - Math.PI / 2, t1 = th + 0.09 - Math.PI / 2; c.beginPath(); c.arc(S, S, r1, t0, t1); c.arc(S, S, r0, t1, t0, true); c.fill(); }
    const put = (p: T.Vector3) => { const a = Math.acos(Math.max(-1, Math.min(1, me.p.dot(p)))); toward(me.p, p, d); const r = (a / Math.PI) * 150; return [S + d.dot(rt) * r, S - d.dot(f) * r] as const; }; const dot = (p: T.Vector3, r: number, col: string) => { const [x, y] = put(p); c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    for (const r of sim.relays) if (r.lit) dot(r.p, 21, 'rgba(125,240,255,.16)'); for (const s of sim.structs) dot(s.p, 2.6, '#9aa6dd'); for (const r of sim.relays) { const [x, y] = put(r.p); c.fillStyle = r.lit ? (r.flash > 0 ? '#ff5d8a' : '#7df0ff') : '#59618f'; c.beginPath(); c.moveTo(x, y - 11); c.lineTo(x + 9, y + 7); c.lineTo(x - 9, y + 7); c.fill(); if (r === sim.relays[0]) { c.strokeStyle = '#ffd166'; c.lineWidth = 3; c.stroke(); } }
    { const [x, y] = put(sim.sun); c.fillStyle = '#ffd166'; c.beginPath(); c.arc(x, y, 9, 0, 7); c.fill(); c.strokeStyle = '#fff3cf'; c.lineWidth = 3; c.stroke(); }
    for (const r of sim.rifts) { if (!r.open && r.goal) continue; const [x, y] = put(r.p); c.strokeStyle = '#ff5d8a'; c.lineWidth = 4; c.beginPath(); c.arc(x, y, 8, 0, 7); c.stroke(); } for (const e of sim.enemies) dot(e.p, e.k > 3 ? 6 : 3.4, '#ff5d8a'); for (const s of sim.stars) dot(s.p, 5, '#ffd166'); for (const p of sim.players.values()) if (p.id !== me.id) dot(p.p, 6, `hsl(${p.hue * 360} 80% 70%)`);
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(S, S - 10); c.lineTo(S + 7, S + 8); c.lineTo(S, S + 4); c.lineTo(S - 7, S + 8); c.fill();
  }
}
