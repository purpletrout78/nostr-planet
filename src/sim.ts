import { Vector3 } from 'three';
import { Planet, R } from './planet';
import { BUILDS, Cost, DAY, ENEMIES, NIGHT, PERKS, POWER, lightCost } from './defs';
import { unit } from './rng';

export interface Player {
  id: string; name: string; hue: number; p: Vector3; f: Vector3; hp: number; dead: number; cd: number; hurt: number;
  perks: Record<string, number>; offer: string[] | null; owed: number; fire: boolean; aim: Vector3; kills: number;
  moving: number; tp?: Vector3; gone?: boolean;
}
export interface Enemy { id: number; k: number; p: Vector3; f: Vector3; hp: number; max: number; slow: number; cd: number; goal: number; flash: number; echo?: boolean; tp?: Vector3; role: number; w?: Vector3 } // role: 0 wave, 1 wanderer, 2 guard
export interface Struct { id: number; k: number; p: Vector3; f: Vector3; hp: number; max: number; lvl: number; cd: number; flash: number }
export interface Bullet { p: Vector3; d: Vector3; v: number; life: number; dmg: number; pierce: number; own: string; foe: boolean; prop: number; hit: number[]; kind: number }
export interface Shell { p: Vector3; from: Vector3; t: number; dmg: number; rad: number }
export interface Star { id: number; p: Vector3; t: number; amt: number; fall: number }
export interface Prop { hp: number; max: number; t: number }
export interface Relay { p: Vector3; lit: boolean; hp: number; max: number; cd: number; flash: number; fallen: boolean; night: boolean }
export interface Rift { p: Vector3; goal: number; open: boolean; budget: number; gap: number; cd: number; bosses: number; age: number }
export type Ev = { e: string; p?: Vector3; q?: Vector3; n?: number; k?: number; s?: string; id?: string };
export type Act =
  | { a: 'build'; k: number; p: number[]; f: number[] } | { a: 'up'; id: number } | { a: 'sell'; id: number }
  | { a: 'light'; i: number } | { a: 'perk'; i: number } | { a: 'early' } | { a: 'ping'; p: number[] };

const tmp = new Vector3(), tmp2 = new Vector3();
export const dist = (a: Vector3, b: Vector3) => a.distanceTo(b) * R;
/** Unit tangent at `a` pointing along the great circle to `b`. */
export function toward(a: Vector3, b: Vector3, out = new Vector3()) {
  out.copy(b).addScaledVector(a, -a.dot(b));
  const l = out.length();
  return l < 1e-5 ? anyTangent(a, out) : out.multiplyScalar(1 / l);
}
export function anyTangent(a: Vector3, out = new Vector3()) {
  out.set(Math.abs(a.y) < 0.9 ? 0 : 1, Math.abs(a.y) < 0.9 ? 1 : 0, 0);
  return out.addScaledVector(a, -a.dot(out)).normalize();
}
export function glide(p: Vector3, d: Vector3, len: number) { p.addScaledVector(d, len / R).normalize(); }
export function tangent(p: Vector3, f: Vector3) { f.addScaledVector(p, -p.dot(f)); return f.lengthSq() < 1e-8 ? anyTangent(p, f) : f.normalize(); }
const arr = (v: Vector3) => [Math.round(v.x * 1e4) / 1e4, Math.round(v.y * 1e4) / 1e4, Math.round(v.z * 1e4) / 1e4];
const vec = (a: number[]) => new Vector3(a[0], a[1], a[2]);
const uvec = (a: unknown): Vector3 | null => {
  if (!Array.isArray(a) || a.length !== 3 || !a.every((n) => Number.isFinite(n))) return null;
  const v = vec(a); return v.lengthSq() < 0.01 ? null : v.normalize();
};

export class Sim {
  t = 0; night = 0; dark = false; clock = DAY + 12; res: Cost = [20, 10, 0]; score = 0;
  players = new Map<string, Player>(); enemies: Enemy[] = []; structs: Struct[] = []; bullets: Bullet[] = []; shells: Shell[] = [];
  stars: Star[] = []; props: Prop[]; relays: Relay[]; rifts: Rift[] = []; events: Ev[] = [];
  over = false; won = false; final = false; kills = 0; hearts = 0; aurora = 0; auroraCd = 30; heartPulse = 0;
  starCd = 12; starQ = 0; echoCd = 20; echoQ = 0; nid = 1; dirty = true; rush = false;
  /** Direction to the sun. The planet turns once per home day and night. */
  sun = new Vector3(); private east = new Vector3(); private popCd = 2;

  constructor(public planet: Planet, public ghost = false) {
    this.props = planet.props.map((d) => { const m = [26, 40, 55][d.k]; return { hp: m, max: m, t: 0 }; });
    this.relays = planet.relays.map((p, i) => ({ p, lit: i === 0, hp: i === 0 ? 700 : 0, max: i === 0 ? 700 : 420, cd: 0, flash: 0, fallen: false, night: false }));
    toward(planet.relays[0], planet.relays[1], this.east); this.turn(); this.relays.forEach((r) => { r.night = this.light(r.p) < 0; });
    if (!ghost) { this.rollRift(0); this.relays.forEach((_, i) => this.guard(i)); }
  }

  addPlayer(id: string, name: string, hue: number): Player {
    const old = this.players.get(id);
    if (old) { old.gone = false; return old; }
    const p = this.planet.relays[0].clone(), f = anyTangent(p);
    f.applyAxisAngle(p, this.players.size * 1.6);
    glide(p, f, 4); tangent(p, f);
    const pl: Player = { id, name, hue, p, f, hp: 100, dead: 0, cd: 0, hurt: 0, perks: {}, offer: null, owed: 0, fire: false, aim: p.clone(), kills: 0, moving: 0 };
    this.players.set(id, pl);
    return pl;
  }
  removePlayer(id: string) { this.players.delete(id); }

  pk(p: Player, id: string) { return p.perks[id] || 0; }
  team(id: string) { let n = 0; for (const p of this.players.values()) n += p.perks[id] || 0; return Math.min(n, PERKS.find((q) => q.id === id)!.max + 2); }
  maxHp(p: Player) { return 100 + 35 * this.pk(p, 'hp'); }
  speed(p: Player) { return 8.2 * (1 + 0.12 * this.pk(p, 'speed')) * (this.planet.trait.id === 'light' ? 1.15 : 1) * (this.planet.wet(p.p) ? 0.62 : 1); }
  get lit() { let n = 0; for (const r of this.relays) if (r.lit) n++; return n; }
  price(c: Cost): Cost { const m = 1 - 0.12 * Math.min(3, this.team('thrift')); return [Math.ceil(c[0] * m), Math.ceil(c[1] * m), Math.ceil(c[2] * m)]; }
  upPrice(s: Struct): Cost { const c = BUILDS[s.k].cost; return this.price([c[0] * (0.6 + s.lvl * 0.5), c[1] * (0.6 + s.lvl * 0.5), c[2] * 0.8 + (s.k === 0 ? 0 : 2 * s.lvl)] as Cost); }
  lightPrice(i: number): Cost { const c = lightCost(this.lit - 1); const m = this.relays[i].fallen ? 0.5 : 1; return this.price([c[0] * m, c[1] * m, c[2] * m]); }
  can(c: Cost) { return this.res[0] >= c[0] && this.res[1] >= c[1] && this.res[2] >= c[2]; }
  pay(c: Cost) { for (let i = 0; i < 3; i++) this.res[i] -= c[i]; }
  range(s: Struct) { return BUILDS[s.k].range * (1 + 0.15 * this.team('trange')) * (1 + 0.08 * (s.lvl - 1)); }
  ev(e: Ev) { this.events.push(e); }

  /** Sun angle follows the home clock, so saves, guests and the host always agree on it. */
  turn() {
    const first = this.night === 0 && !this.dark, len = this.dark ? NIGHT : first ? DAY + 12 : DAY, f = 1 - Math.min(1, Math.max(0, this.clock / len));
    const a = this.dark ? Math.PI / 2 + f * Math.PI : first ? -0.95 + f * (0.95 + Math.PI / 2) : -Math.PI / 2 + f * Math.PI;
    this.sunAt(a, this.sun);
  }
  private sunAt(a: number, out: Vector3) { return out.copy(this.relays[0].p).multiplyScalar(Math.cos(a)).addScaledVector(this.east, Math.sin(a)); }
  /** 1 under the noon sun, 0 on the shadow line, -1 at midnight. */
  light(p: Vector3) { return p.dot(this.sun); }

  powered(p: Vector3) { return this.relays.some((r) => r.lit && dist(r.p, p) < POWER); }
  /** Why a spot cannot be built on, or null when it can. */
  blocked(k: number, p: Vector3): string | null {
    if (!this.powered(p)) return 'Too far from a lit relay';
    if (this.planet.wet(p)) return 'Too wet';
    if (this.relays.some((r) => dist(r.p, p) < 2.6)) return 'Too close to the relay';
    if (this.structs.some((s) => dist(s.p, p) < (k === 0 && s.k === 0 ? 1.25 : 1.6))) return 'Something is in the way';
    if (this.props.some((q, i) => q.t <= 0 && dist(this.planet.props[i].p, p) < 1.2)) return 'Clear this spot first';
    if (this.structs.length >= 140) return 'Building limit reached';
    return null;
  }

  act(pid: string, a: Act): string | null {
    const me = this.players.get(pid);
    if (!me || this.over) return null;
    switch (a.a) {
      case 'build': {
        const d = BUILDS[a.k], p = uvec(a.p), f = uvec(a.f);
        if (!d || !p || !f || me.dead > 0) return null;
        if (dist(me.p, p) > 13) return 'Get closer';
        const why = this.blocked(a.k, p); if (why) return why;
        const c = this.price(d.cost); if (!this.can(c)) return 'Not enough resources';
        this.pay(c);
        const hp = d.hp * (this.planet.trait.id === 'dense' ? 1.35 : 1);
        this.structs.push({ id: this.nid++, k: a.k, p, f: tangent(p, f), hp, max: hp, lvl: 1, cd: 0.4, flash: 0 });
        this.ev({ e: 'build', p, k: a.k }); this.dirty = true; return null;
      }
      case 'up': {
        const s = this.structs.find((q) => q.id === a.id);
        if (!s || dist(me.p, s.p) > 6) return null;
        if (s.lvl >= 3) return 'Already at top level';
        const c = this.upPrice(s); if (!this.can(c)) return 'Not enough resources';
        this.pay(c); s.lvl++; s.max *= 1.55; s.hp = s.max;
        this.ev({ e: 'up', p: s.p, k: s.k }); this.dirty = true; return null;
      }
      case 'sell': {
        const i = this.structs.findIndex((q) => q.id === a.id), s = this.structs[i];
        if (!s || dist(me.p, s.p) > 6) return null;
        const c = BUILDS[s.k].cost, m = 0.6 * (s.hp / s.max);
        for (let j = 0; j < 3; j++) this.res[j] += Math.floor(c[j] * m);
        this.structs.splice(i, 1); this.ev({ e: 'crumble', p: s.p }); this.dirty = true; return null;
      }
      case 'light': {
        const r = this.relays[a.i];
        if (!r || r.lit || dist(me.p, r.p) > 7) return null;
        const c = this.lightPrice(a.i); if (!this.can(c)) return 'Not enough resources';
        this.pay(c); const again = r.fallen;
        r.lit = true; r.hp = r.max; r.fallen = false; this.dirty = true;
        this.ev({ e: 'lit', p: r.p, n: this.lit });
        if (!again) { this.score += 250; for (const p of this.players.values()) this.owe(p); }
        if (this.lit === this.relays.length && !this.won) { this.final = true; this.ev({ e: 'final' }); }
        r.night = this.light(r.p) < 0; this.rollRift(a.i); for (const e of this.enemies) if (e.role === 2 && dist(e.p, r.p) < 14) { e.role = 0; e.goal = a.i; }
        return null;
      }
      case 'perk': {
        const id = me.offer?.[a.i]; if (!id) return null;
        me.perks[id] = (me.perks[id] || 0) + 1; me.offer = null; me.owed--;
        if (id === 'hp') me.hp = this.maxHp(me);
        this.ev({ e: 'perk', p: me.p, id: me.id, s: id });
        if (me.owed > 0) this.roll(me);
        this.dirty = true; return null;
      }
      case 'early':
        if (!this.dark && this.clock > 5) {
          const bonus = Math.floor(this.clock / 9); if (this.rush) return null; this.res[2] += bonus; this.rush = true;
          this.ev({ e: 'early', n: bonus, s: me.name });
        }
        return null;
      case 'ping': { const p = uvec(a.p); if (p) this.ev({ e: 'ping', p, s: me.name, id: me.id }); return null; }
    }
  }
  owe(p: Player) { p.owed++; if (!p.offer) this.roll(p); }
  roll(p: Player) {
    const pool = PERKS.filter((q) => (p.perks[q.id] || 0) < q.max), out: string[] = [];
    while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0].id);
    p.offer = out.length ? out : null; if (!out.length) p.owed = 0;
  }
  /** Pick where the next wave for relay `g` will break through: ground that is already dark at its dusk. */
  rollRift(g: number) {
    this.rifts = this.rifts.filter((f) => f.goal !== g); const at = this.relays[g].p, home = this.relays[0].p;
    const dusk = this.sunAt(Math.atan2(at.dot(this.east), at.dot(home)) + Math.PI / 2, new Vector3()), n = g === 0 && this.night >= 4 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      let p = at;
      for (let k = 0; k < 90; k++) {
        p = unit(Math.random); const d = dist(p, at);
        if (d > 22 && d < 34 && (k > 60 || p.dot(dusk) < -0.2) && this.relays.every((q) => !q.lit || dist(q.p, p) > 18) && !this.planet.wet(p)) break;
      }
      this.rifts.push({ p, goal: g, open: false, budget: 0, gap: 1, cd: 0.5, bosses: 0, age: 0 });
    }
    this.dirty = true;
  }
  /** Night has reached relay `g`: its rifts open. */
  private openRifts(g: number) {
    const mine = this.rifts.filter((f) => f.goal === g), lit = this.lit; if (this.night < 1) return;
    const total = (6 + 4.4 * Math.pow(this.night, 1.22)) * (1 + 0.5 * (this.players.size - 1)) * (this.planet.trait.id === 'haunt' ? 1.25 : 1) * (this.final ? 1.3 : 1) * (g === 0 ? (lit > 1 ? 0.85 : 1) : 0.26);
    mine.forEach((f, i) => { f.open = true; f.age = 0; f.cd = 0.5; f.budget = total / mine.length; f.gap = (NIGHT * 0.64) / Math.max(g === 0 ? 5 : 2, f.budget / 1.7); f.bosses = g === 0 && i === 0 ? (this.final ? 2 : this.night % 5 === 0 ? 1 : 0) : 0; });
    this.dirty = true; if (g > 0) this.ev({ e: 'dusk', p: this.relays[g].p, n: g });
  }
  private guard(i: number) {
    const r = this.relays[i]; if (r.lit || i === 0) return; const want = Math.min(6, 1 + this.lit + Math.floor(this.night / 3)); let n = 0;
    for (const e of this.enemies) if (e.role === 2 && e.goal === i) n++;
    for (const p of this.players.values()) if (dist(p.p, r.p) < 22) return;
    for (; n < want; n++) this.stray(r.p, 2, i);
  }
  private stray(at: Vector3, role: number, goal = 0) {
    const pool = ENEMIES.map((d, k) => ({ d, k })).filter((q) => q.k !== 3 && q.k < (role === 2 && this.night > 5 ? 5 : 3) && q.d.from <= Math.max(1, this.night));
    this.spawn(pool[Math.floor(Math.random() * pool.length)].k, at, goal); const e = this.enemies[this.enemies.length - 1]; e.role = role; e.w = e.p.clone();
  }
  /** Wanderers: the dark side is always the crowded one, daylight only holds a few. */
  private populate(dt: number) {
    if ((this.popCd -= dt) > 0) return; this.popCd = 1.1; const np = this.players.size, shade: Enemy[] = [], bright: Enemy[] = [];
    for (const e of this.enemies) if (e.role === 1) (this.light(e.p) < 0 ? shade : bright).push(e);
    const unseen = (p: Vector3, d: number) => { for (const q of this.players.values()) if (dist(q.p, p) < d) return false; return true; };
    const wantS = Math.min(22, 6 + this.night * 1.5) * (0.8 + 0.2 * np), wantB = this.night < 1 ? 0 : Math.min(5, 1 + this.night * 0.4), grow = (dark: boolean) => {
      for (let k = 0; k < 30; k++) { const p = unit(Math.random), l = this.light(p); if ((dark ? l < -0.2 : l > 0.15) && unseen(p, 17) && this.relays.every((r) => !r.lit || dist(r.p, p) > 19) && !this.planet.wet(p)) { this.stray(p, 1); return; } }
    };
    if (this.enemies.length < 120) { if (shade.length < wantS) grow(true); if (bright.length < wantB) grow(false); }
    if (bright.length > wantB) { const e = bright.find((q) => unseen(q.p, 17)); if (e) this.enemies.splice(this.enemies.indexOf(e), 1); } // it goes to ground
  }

  /** Social activity from Nostr (or the built-in simulation) becomes weather. */
  feed(kind: number) {
    if (kind === 1) this.starQ = Math.min(3, this.starQ + 1);
    else if (kind === 6) this.starQ = Math.min(4, this.starQ + 2);
    else if (kind === 7) { this.hearts++; this.heartPulse = Math.min(1, this.heartPulse + 0.03); }
    else if (kind === 5) this.echoQ = 1;
  }

  spawn(k: number, at: Vector3, goal: number, echo = false) {
    const d = ENEMIES[k], p = at.clone().addScaledVector(unit(Math.random), 2.2 / R).normalize();
    const hp = d.hp * (1 + 0.14 * Math.max(0, this.night - 1)) * (k === 5 ? 0.7 + 0.3 * this.players.size : 1) * (echo ? 2 : 1);
    this.enemies.push({ id: this.nid++, k, p, f: toward(p, this.relays[goal].p), hp, max: hp, slow: 0, cd: 0.6, goal, flash: 0, echo, role: 0 });
  }

  step(dt: number) {
    this.t += dt;
    for (const p of this.players.values()) { p.hurt = Math.max(0, p.hurt - dt); }
    for (const e of this.enemies) e.flash = Math.max(0, e.flash - dt * 6);
    for (const s of this.structs) s.flash = Math.max(0, s.flash - dt * 5);
    for (const r of this.relays) r.flash = Math.max(0, r.flash - dt * 4);
    this.moveBullets(dt);
    if (this.ghost) { this.clock -= dt; this.turn(); }
    if (this.ghost || this.over) return;
    this.cycle(dt); this.weather(dt); this.stepPlayers(dt); this.stepStructs(dt); this.stepEnemies(dt);
    for (const s of this.shells) {
      s.t -= dt;
      if (s.t <= 0) { this.boom(s.p, s.rad, s.dmg, ''); this.ev({ e: 'boom', p: s.p, n: s.rad }); }
    }
    this.shells = this.shells.filter((s) => s.t > 0);
    this.enemies = this.enemies.filter((e) => e.hp > 0);
    const n = this.structs.length; this.structs = this.structs.filter((s) => s.hp > 0); if (this.structs.length !== n) this.dirty = true;
  }

  cycle(dt: number) {
    this.clock -= dt; if (this.rush) { if (this.dark || this.clock <= 3) this.rush = false; else this.clock = Math.max(3, this.clock - dt * 17); }
    if (!this.dark && this.clock <= 0) {
      this.dark = true; this.night++; this.clock = NIGHT; this.ev({ e: 'night', n: this.night, k: this.final ? 1 : 0 });
    } else if (this.dark && this.clock <= 0 && !(this.clock > -45 && this.enemies.some((e) => e.k === 5))) { // the sun waits for a Censor
      this.dark = false; this.clock = DAY; this.score += 100 * this.night;
      if (this.planet.trait.id === 'haunt') this.res[2] += 4 + this.night;
      for (const p of this.players.values()) { this.owe(p); if (p.dead > 0) p.dead = 0.01; }
      if (this.final && !this.won && this.lit === this.relays.length) { this.won = true; this.final = false; this.score += 2500; this.ev({ e: 'won' }); }
      else if (this.lit < this.relays.length) this.final = false;
      this.relays.forEach((_, i) => this.guard(i)); this.ev({ e: 'dawn', n: this.night });
    }
    this.turn();
    // Every relay lives through its own night as the planet turns.
    this.relays.forEach((r, i) => {
      const n = i === 0 ? this.dark : this.light(r.p) < 0; if (n === r.night) return; r.night = n; if (!r.lit) return;
      if (n) this.openRifts(i); else this.rollRift(i);
    });
    for (const f of this.rifts) {
      if (!f.open) continue; f.cd -= dt; f.age += dt;
      while (f.cd <= 0 && f.budget > 0 && this.enemies.length < 140) {
        f.cd += f.gap;
        if (f.bosses > 0 && f.age > NIGHT * 0.25) { f.bosses--; this.spawn(5, f.p, f.goal); this.ev({ e: 'boss', p: f.p }); continue; }
        const pool = ENEMIES.map((d, k) => ({ d, k })).filter((q) => q.d.from <= this.night), pick = Math.random() < 0.42 ? pool[0] : pool[Math.floor(Math.random() * pool.length)];
        f.budget -= pick.d.cost; this.spawn(pick.k, f.p, f.goal);
      }
    }
    // A wave does not outlive its night: sunrise at the relay it came for burns it off.
    for (const e of this.enemies) if (e.role === 0 && !e.echo && !this.relays[e.goal].night && this.light(e.p) > -0.15) this.hurtEnemy(e, e.max * 0.3 * dt, null, true);
    this.populate(dt);
  }

  weather(dt: number) {
    this.starCd -= dt; this.echoCd -= dt; this.auroraCd -= dt; this.heartPulse = Math.max(0, this.heartPulse - dt * 0.2);
    const luck = this.team('luck');
    if (this.starQ > 0 && this.starCd <= 0 && this.stars.length < 10) {
      this.starQ--; this.starCd = (11 / (1 + 0.35 * luck)) * (this.planet.trait.id === 'magnet' ? 0.5 : 1);
      const ps = [...this.players.values()], c = ps[Math.floor(Math.random() * ps.length)];
      if (c) {
        const p = c.p.clone(), d = anyTangent(p).applyAxisAngle(p, Math.random() * 6.28);
        glide(p, d, 7 + Math.random() * 16);
        this.stars.push({ id: this.nid++, p, t: 45, amt: 3 + luck + Math.floor(this.night / 4), fall: 1.6 }); this.ev({ e: 'starfall', p });
      }
    }
    if (this.echoQ > 0 && this.echoCd <= 0 && this.night >= 2) {
      this.echoQ = 0; this.echoCd = 50; const ps = [...this.players.values()].filter((p) => p.dead <= 0);
      if (ps.length) {
        const c = ps[Math.floor(Math.random() * ps.length)], p = c.p.clone(); glide(p, anyTangent(p).applyAxisAngle(p, Math.random() * 6.28), 13);
        this.spawn(this.night > 6 ? 4 : 1, p, 0, true); this.ev({ e: 'echo', p });
      }
    }
    const need = 30;
    if (this.hearts >= need && this.auroraCd <= 0) {
      this.hearts = 0; this.auroraCd = 55; this.aurora = 14; this.ev({ e: 'aurora' });
      for (const s of this.structs) s.hp = Math.min(s.max, s.hp + s.max * 0.25);
      for (const r of this.relays) if (r.lit) r.hp = Math.min(r.max, r.hp + r.max * 0.15);
      for (const p of this.players.values()) if (p.dead <= 0) p.hp = Math.min(this.maxHp(p), p.hp + 40);
    }
    if (this.hearts > need) this.hearts = need;
    this.aurora = Math.max(0, this.aurora - dt);
    for (const s of this.stars) {
      s.t -= dt; s.fall = Math.max(0, s.fall - dt);
      if (s.fall <= 0) for (const p of this.players.values()) if (s.t > 0 && p.dead <= 0 && dist(p.p, s.p) < 2) {
        s.t = 0; this.res[2] += s.amt; this.score += 15; this.ev({ e: 'gain', p: s.p, k: 2, n: s.amt, id: p.id }); this.ev({ e: 'star', p: s.p });
      }
    }
    this.stars = this.stars.filter((s) => s.t > 0);
    const mend = this.team('mend');
    if (mend) { for (const s of this.structs) s.hp = Math.min(s.max, s.hp + mend * 1.6 * dt); for (const r of this.relays) if (r.lit) r.hp = Math.min(r.max, r.hp + mend * 2 * dt); }
    for (const r of this.relays) if (r.lit && !r.night) r.hp = Math.min(r.max, r.hp + 9 * dt);
    for (let i = 0; i < this.props.length; i++) {
      const q = this.props[i];
      if (q.t > 0) { q.t -= dt; if (q.t <= 0) { q.t = 0; if (this.structs.some((s) => dist(s.p, this.planet.props[i].p) < 1.6)) q.t = 20; else { q.hp = q.max; this.ev({ e: 'grow', n: i }); } } }
    }
  }

  stepPlayers(dt: number) {
    for (const p of this.players.values()) {
      if (p.dead > 0) {
        p.dead -= dt;
        if (p.dead <= 0) { p.dead = 0; p.hp = this.maxHp(p); p.p.copy(this.relays[0].p); glide(p.p, anyTangent(p.p), 4); tangent(p.p, p.f); this.ev({ e: 'respawn', p: p.p.clone(), id: p.id }); }
        continue;
      }
      if (this.light(p.p) > 0) p.hp = Math.min(this.maxHp(p), p.hp + 5 * dt);
      p.cd -= dt;
      if (p.fire && p.cd <= 0) this.shoot(p);
    }
  }

  propAt(p: Player): number {
    let best = -1, bd = 1.9;
    for (let i = 0; i < this.props.length; i++) {
      if (this.props[i].t > 0) continue; const q = this.planet.props[i].p, d = dist(q, p.aim);
      if (d < bd && dist(q, p.p) < 11) { bd = d; best = i; }
    }
    return best;
  }
  shoot(p: Player) {
    let tgt = p.aim, bd = 2, foe = false;
    for (const e of this.enemies) { const d = dist(e.p, p.aim) - ENEMIES[e.k].r; if (d < bd) { bd = d; tgt = e.p; foe = true; } }
    const prop = foe ? -1 : this.propAt(p); if (prop >= 0) tgt = this.planet.props[prop].p;
    toward(p.p, tgt, p.f);
    const rate = 4.6 * (1 + 0.22 * this.pk(p, 'rate')) * (this.aurora > 0 ? 1.5 : 1) * (prop >= 0 ? 1 + 0.25 * this.pk(p, 'harvest') : 1);
    p.cd = 1 / rate;
    const n = prop >= 0 ? 1 : 1 + this.pk(p, 'multi');
    for (let i = 0; i < n; i++) {
      const d = p.f.clone().applyAxisAngle(p.p, (i - (n - 1) / 2) * 0.13), q = p.p.clone(); glide(q, d, 0.8); tangent(q, d);
      const crit = Math.random() < 0.15 * this.pk(p, 'crit');
      const b: Bullet = { p: q, d, v: 34, life: 0.52, dmg: 11 * (1 + 0.3 * this.pk(p, 'dmg')) * (crit ? 3 : 1), pierce: this.pk(p, 'pierce'), own: p.id, foe: false, prop, hit: [], kind: crit ? 1 : 0 };
      this.bullets.push(b); this.ev({ e: 'shot', p: q.clone(), q: d.clone(), k: b.kind, id: p.id, n: prop });
    }
  }

  moveBullets(dt: number) {
    for (const b of this.bullets) {
      b.life -= dt; glide(b.p, b.d, b.v * dt); tangent(b.p, b.d);
      if (b.prop >= 0) {
        if (dist(b.p, this.planet.props[b.prop].p) < 1.1) { b.life = 0; if (!this.ghost) this.chop(b); }
        continue;
      }
      if (b.foe) {
        for (const p of this.players.values()) if (p.dead <= 0 && dist(p.p, b.p) < 0.9) { if (!this.ghost) this.hurtPlayer(p, b.dmg); b.life = 0; break; }
        if (b.life > 0) for (const s of this.structs) if (dist(s.p, b.p) < 0.9) { if (!this.ghost) this.hurtStruct(s, b.dmg); b.life = 0; break; }
        if (b.life > 0) for (const r of this.relays) if (r.lit && dist(r.p, b.p) < 1.6) { if (!this.ghost) this.hurtRelay(r, b.dmg); b.life = 0; break; }
        continue;
      }
      for (const e of this.enemies) {
        if (e.hp <= 0 || b.hit.includes(e.id) || dist(e.p, b.p) > ENEMIES[e.k].r + 0.55) continue;
        b.hit.push(e.id);
        if (!this.ghost) { this.hurtEnemy(e, b.dmg, b.own); if (e.k < 4) glide(e.p, b.d, 0.22); }
        this.ev({ e: 'hit', p: e.p.clone(), k: b.kind });
        if (b.pierce-- <= 0) { b.life = 0; break; }
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
  }
  chop(b: Bullet) {
    const q = this.props[b.prop], d = this.planet.props[b.prop], pl = this.players.get(b.own);
    if (q.t > 0) return;
    q.hp -= 11 * (pl ? 1 + 0.2 * this.pk(pl, 'harvest') : 1); this.ev({ e: 'chop', p: d.p, k: d.k, n: b.prop });
    if (q.hp <= 0) {
      q.t = [80, 100, 130][d.k] + Math.random() * 30;
      const n = Math.round([6, 5, 4][d.k] * (pl ? 1 + 0.5 * this.pk(pl, 'harvest') : 1) * (d.k === 0 && this.planet.trait.id === 'lush' ? 1.5 : 1));
      this.res[d.k] += n; this.ev({ e: 'gain', p: d.p, k: d.k, n, id: b.own }); this.ev({ e: 'fell', p: d.p, k: d.k, n: b.prop });
    }
  }

  hurtEnemy(e: Enemy, dmg: number, own: string | null, burn = false) {
    if (e.hp <= 0) return;
    if (!burn && this.light(e.p) > 0.1) dmg *= 1.35; // sunlight makes Static brittle
    e.hp -= dmg; if (!burn) e.flash = 1;
    if (e.hp > 0) return;
    this.ev({ e: 'die', p: e.p.clone(), k: e.k });
    if (burn) return;
    this.kills++; this.score += ENEMIES[e.k].score;
    if (e.echo) { this.res[2] += 6; this.ev({ e: 'gain', p: e.p.clone(), k: 2, n: 6 }); }
    else if (e.k === 5) { this.res[2] += 15; this.ev({ e: 'gain', p: e.p.clone(), k: 2, n: 15 }); }
    else if (Math.random() < 0.09 + e.k * 0.03) { this.res[2] += 1; this.ev({ e: 'gain', p: e.p.clone(), k: 2, n: 1 }); }
    if (e.k === 3) this.ev({ e: 'boom', p: e.p.clone(), n: 1.5 });
    const p = own ? this.players.get(own) : null;
    if (p) {
      p.kills++; const l = this.pk(p, 'leech'), b = this.pk(p, 'blast');
      if (l && p.dead <= 0) p.hp = Math.min(this.maxHp(p), p.hp + 3 * l);
      if (b) { this.boom(e.p, 2.2 + 0.4 * b, 12 * b, null); this.ev({ e: 'boom', p: e.p.clone(), n: 2 }); }
    }
  }
  boom(p: Vector3, rad: number, dmg: number, own: string | null) { for (const e of this.enemies) if (e.hp > 0 && dist(e.p, p) < rad + ENEMIES[e.k].r) this.hurtEnemy(e, dmg, own); }
  hurtPlayer(p: Player, d: number) {
    if (p.dead > 0) return;
    p.hp -= d; p.hurt = 0.4; this.ev({ e: 'hurt', p: p.p.clone(), id: p.id });
    if (p.hp <= 0) { p.hp = 0; p.dead = 7; p.fire = false; this.ev({ e: 'down', p: p.p.clone(), id: p.id, s: p.name }); }
  }
  hurtStruct(s: Struct, d: number, by?: Enemy) {
    if (s.hp <= 0) return; s.hp -= d; s.flash = 1;
    const th = this.team('thorn'); if (th && s.k === 0 && by) this.hurtEnemy(by, 9 * th, null);
    if (s.hp <= 0) this.ev({ e: 'crumble', p: s.p });
  }
  hurtRelay(r: Relay, d: number) {
    if (!r.lit) return; r.hp -= d; r.flash = 1;
    const i = this.relays.indexOf(r); this.ev({ e: 'alarm', p: r.p, n: i });
    if (r.hp > 0) return;
    r.hp = 0; r.lit = false; r.fallen = true; this.dirty = true; this.ev({ e: 'dark', p: r.p, n: i });
    if (i === 0) { this.over = true; this.ev({ e: 'over' }); return; }
    this.rifts = this.rifts.filter((f) => f.goal !== i);
  }

  stepStructs(dt: number) {
    const td = 1 + 0.25 * this.team('tdmg');
    const near = (p: Vector3, max: number, min = 0) => {
      let b: Enemy | null = null, bd = max;
      for (const e of this.enemies) { if (e.hp <= 0) continue; const d = dist(e.p, p); if (d < bd && d >= min) { bd = d; b = e; } }
      return b;
    };
    for (const r of this.relays) {
      if (!r.lit) continue; r.cd -= dt;
      if (r.cd <= 0) { const e = near(r.p, 8); if (e) { r.cd = 1; this.hurtEnemy(e, 12 * td, null); this.ev({ e: 'zap', p: r.p, q: e.p.clone(), k: 1 }); } }
    }
    for (const s of this.structs) {
      s.cd -= dt; if (s.cd > 0 || s.hp <= 0) continue;
      const m = 1 + 0.55 * (s.lvl - 1), rg = this.range(s);
      if (s.k === 1) {
        const e = near(s.p, rg); if (!e) { s.cd = 0.15; continue; }
        toward(s.p, e.p, s.f); s.cd = 0.55; const q = s.p.clone(), d = s.f.clone(); glide(q, d, 0.9); tangent(q, d);
        this.bullets.push({ p: q, d, v: 32, life: rg / 30, dmg: 9.5 * m * td, pierce: 0, own: '', foe: false, prop: -1, hit: [], kind: 2 });
        this.ev({ e: 'shot', p: q.clone(), q: d.clone(), k: 2, n: -1 });
      } else if (s.k === 2) {
        const e = near(s.p, rg, 4); if (!e) { s.cd = 0.3; continue; }
        toward(s.p, e.p, s.f); s.cd = 2.5; const at = e.p.clone(); glide(at, e.f, ENEMIES[e.k].spd * 0.8); 
        this.shells.push({ p: at, from: s.p.clone(), t: 0.95, dmg: 36 * m * td, rad: 2.9 }); this.ev({ e: 'lob', p: s.p, q: at });
      } else if (s.k === 3) {
        let from = s.p, n = 2 + s.lvl; const hit: Enemy[] = [];
        while (n-- > 0) {
          let b: Enemy | null = null, bd = from === s.p ? rg : 4.5;
          for (const e of this.enemies) { if (e.hp <= 0 || hit.includes(e)) continue; const d = dist(e.p, from); if (d < bd) { bd = d; b = e; } }
          if (!b) break; hit.push(b); this.ev({ e: 'zap', p: from.clone(), q: b.p.clone(), k: 0 }); from = b.p;
        }
        for (const e of hit) { e.slow = 1.4; this.hurtEnemy(e, 13 * m * td, null); }
        s.cd = hit.length ? 1.15 : 0.2;
      } else if (s.k === 4) {
        s.cd = 1; let any = false;
        for (const p of this.players.values()) if (p.dead <= 0 && p.hp < this.maxHp(p) && dist(p.p, s.p) < rg) { p.hp = Math.min(this.maxHp(p), p.hp + 6 * m); any = true; }
        for (const q of this.structs) if (q !== s && q.hp < q.max && dist(q.p, s.p) < rg) { q.hp = Math.min(q.max, q.hp + 4.5 * m); any = true; }
        if (any) this.ev({ e: 'heal', p: s.p });
      } else if (s.k === 5) {
        s.cd = 6.5 / m; const r = Math.random(), k = r < 0.5 ? 0 : r < 0.88 ? 1 : 2, n = k === 2 ? 1 : 2; this.res[k] += n; this.ev({ e: 'gain', p: s.p, k, n, s: 'q' });
      } else s.cd = 1;
    }
  }

  stepEnemies(dt: number) {
    const fast = this.planet.trait.id === 'light' ? 1.15 : 1, E = this.enemies;
    for (let i = 0; i < E.length; i++) {
      const e = E[i], d = ENEMIES[e.k]; if (e.hp <= 0) continue;
      e.slow = Math.max(0, e.slow - dt); e.cd -= dt;
      if (!this.relays[e.goal].lit) { let b = 0, bd = 1e9; this.relays.forEach((r, j) => { const q = dist(r.p, e.p); if (r.lit && q < bd) { bd = q; b = j; } }); e.goal = b; }
      const goal = this.relays[e.goal]; let tp = goal.p, reach = 1.7 + d.r, tl: Player | null = null, ts: Struct | null = null;
      const lum = this.light(e.p); let pd = e.echo ? 60 : e.role ? (lum < 0 ? 10 : 7) : 6.5;
      for (const p of this.players.values()) if (p.dead <= 0) { const q = dist(p.p, e.p); if (q < pd) { pd = q; tl = p; tp = p.p; reach = 0.75 + d.r; } }
      // Buildings touching the path get chewed; spitters and fuses look further ahead.
      let sd = e.k === 2 ? 8.5 : e.k === 3 ? 3.4 : 0.95 + d.r;
      for (const s of this.structs) { const q = dist(s.p, e.p); if (q < sd && s.hp > 0) { if (e.k < 2 || e.k > 3) { toward(e.p, s.p, tmp2); if (tmp2.dot(toward(e.p, tp, tmp)) < 0.1) continue; } sd = q; ts = s; } }
      if (ts) { tl = null; tp = ts.p; reach = 0.95 + d.r; }
      if (e.role && !tl && !ts) { // nobody around: wander, or keep near the relay it guards
        if (!e.w || dist(e.w, e.p) < 1) { if (e.cd > 0) continue; e.cd = 1 + Math.random() * 2.5; const c = e.role === 2 ? this.relays[e.goal].p.clone() : e.p.clone(); glide(c, anyTangent(c).applyAxisAngle(c, Math.random() * 6.28), 3 + Math.random() * (e.role === 2 ? 3 : 7)); if (e.role === 1 && this.relays.some((r) => r.lit && dist(r.p, c) < 17)) continue; e.w = c; }
        toward(e.p, e.w, tmp); e.f.lerp(tmp, Math.min(1, dt * 4)); tangent(e.p, e.f); glide(e.p, e.f, d.spd * 0.42 * dt); tangent(e.p, e.f); continue;
      }
      const far = dist(tp, e.p); toward(e.p, tp, tmp); e.f.lerp(tmp, Math.min(1, dt * 7)); tangent(e.p, e.f);
      const ranged = e.k === 2, stop = ranged ? 8 : reach;
      if (far > stop) {
        let sp = d.spd * fast * (e.slow > 0 ? 0.5 : 1) * (lum > 0.1 ? 0.75 : 1) * (this.planet.wet(e.p) ? 0.7 : 1); tmp.copy(e.f).multiplyScalar(sp);
        for (let j = 0; j < E.length; j++) if (j !== i) { const o = E[j], q = dist(o.p, e.p), m = (ENEMIES[o.k].r + d.r) * 0.95; if (q < m && q > 1e-3) { toward(o.p, e.p, tmp2); tmp.addScaledVector(tmp2, (1 - q / m) * 3.5); } }
        e.p.addScaledVector(tmp, dt / R).normalize();
      } else if (e.cd <= 0) {
        e.cd = ranged ? 1.9 : e.k === 5 ? 1.6 : 0.9; const dmg = d.dmg * (1 + 0.07 * (this.night - 1));
        if (ranged) {
          const dir = toward(e.p, tp), q = e.p.clone(); glide(q, dir, 0.8); tangent(q, dir);
          this.bullets.push({ p: q, d: dir, v: 11, life: 1, dmg, pierce: 0, own: '', foe: true, prop: -1, hit: [], kind: 3 }); this.ev({ e: 'shot', p: q.clone(), q: dir.clone(), k: 3, n: -1 });
        } else if (e.k === 3) {
          e.hp = 0; this.ev({ e: 'boom', p: e.p.clone(), n: 3 });
          for (const s of this.structs) if (dist(s.p, e.p) < 3) this.hurtStruct(s, dmg);
          for (const r of this.relays) if (dist(r.p, e.p) < 4) this.hurtRelay(r, dmg);
          for (const p of this.players.values()) if (dist(p.p, e.p) < 3) this.hurtPlayer(p, dmg * 0.5);
        } else {
          this.ev({ e: 'bite', p: e.p.clone() });
          if (ts) this.hurtStruct(ts, dmg, e); else if (tl) this.hurtPlayer(tl, dmg); else this.hurtRelay(goal, dmg);
          if (e.k === 5) { this.ev({ e: 'boom', p: e.p.clone(), n: 3.5 }); if (E.length < 120) for (let j = 0; j < 2; j++) this.spawn(1, e.p, e.goal); }
        }
      }
    }
  }

  // ---- save games and network state ----
  save() {
    return {
      v: 2, key: this.planet.key, t: this.t, n: this.night, d: this.dark, c: this.clock, r: this.res, sc: this.score, k: this.kills, w: this.won, fi: this.final,
      rel: this.relays.map((r) => [+r.lit, Math.round(r.hp), +r.fallen]), st: this.structs.map((s) => [s.id, s.k, ...arr(s.p), ...arr(s.f), Math.round(s.hp), Math.round(s.max), s.lvl]),
      pr: this.props.map((q, i) => [i, Math.ceil(q.t)]).filter((q) => q[1] > 0), ri: this.rifts.map((f) => [...arr(f.p), f.goal, +f.open, Math.round(f.budget), f.gap, f.bosses]), id: this.nid,
      pl: [...this.players.values()].map((p) => ({ id: p.id, perks: p.perks, owed: p.owed })),
    };
  }
  load(s: ReturnType<Sim['save']>) {
    this.t = s.t; this.night = s.n; this.dark = s.d; this.clock = s.c; this.res = [...s.r] as Cost; this.score = s.sc; this.kills = s.k; this.won = s.w; this.final = s.fi; this.nid = s.id + 1000;
    s.rel.forEach((q, i) => { const r = this.relays[i]; r.lit = !!q[0]; r.hp = q[1]; r.fallen = !!q[2]; });
    this.setStructs(s.st); this.turn(); this.relays.forEach((r, i) => { r.night = i === 0 ? this.dark : this.light(r.p) < 0; });
    if (s.v >= 2) this.setRifts(s.ri); else { this.rifts = []; this.relays.forEach((r, i) => { if (r.lit) this.rollRift(i); }); } // older saves had one shared night
    if (!this.ghost) { this.enemies = []; this.relays.forEach((_, i) => this.guard(i)); }
    for (const q of this.props) { q.t = 0; q.hp = q.max; }
    for (const [i, t] of s.pr) if (this.props[i]) this.props[i].t = t;
  }
  setStructs(a: number[][]) {
    const old = new Map(this.structs.map((s) => [s.id, s]));
    this.structs = a.map((q) => { const o = old.get(q[0]); return { id: q[0], k: q[1], p: vec(q.slice(2, 5)).normalize(), f: o ? o.f : vec(q.slice(5, 8)), hp: q[8], max: q[9], lvl: q[10], cd: 0, flash: o && o.hp > q[8] ? 1 : 0 }; });
  }
  setRifts(a: number[][]) { this.rifts = a.map((q) => ({ p: vec(q).normalize(), goal: q[3], open: !!q[4], budget: q[5] || 0, gap: q[6] || 1, cd: 0.5, bosses: q[7] || 0, age: 0 })); }
  /** Compact host snapshot. Structures travel only when something changed or on a slow beat. */
  snap(full: boolean) {
    const o: Record<string, unknown> = {
      c: [this.clock, +this.dark, this.night, ...this.res, this.score, this.kills, +this.over, +this.won, +this.final, this.aurora, this.hearts],
      e: this.enemies.map((e) => [e.id, e.k, ...arr(e.p), Math.round(e.hp), Math.round(e.max), +(e.slow > 0), +!!e.echo]),
      p: [...this.players.values()].map((p) => [p.id, p.name, p.hue, ...arr(p.p), ...arr(p.f), Math.round(p.hp), Math.round(p.dead * 10) / 10, p.perks, p.offer, p.kills, p.moving, p.owed]),
      r: this.relays.map((r) => [+r.lit, Math.round(r.hp), +r.fallen]), s: this.stars.map((s) => [s.id, ...arr(s.p), s.fall]),
      x: this.events.map((e) => ({ ...e, p: e.p && arr(e.p), q: e.q && arr(e.q) })),
    };
    if (full) { o.st = this.structs.map((s) => [s.id, s.k, ...arr(s.p), ...arr(s.f), Math.round(s.hp), Math.round(s.max), s.lvl]); o.ri = this.rifts.map((f) => [...arr(f.p), f.goal, +f.open]); }
    return o;
  }
  /** Client side: adopt the host's truth, keep our own position unless we were moved. */
  apply(o: any, self: string): Ev[] {
    const c = o.c; [this.clock] = c; this.dark = !!c[1]; this.night = c[2]; this.res = [c[3], c[4], c[5]]; this.score = c[6]; this.kills = c[7]; this.over = !!c[8]; this.won = !!c[9]; this.final = !!c[10]; this.aurora = c[11]; this.hearts = c[12];
    const old = new Map(this.enemies.map((e) => [e.id, e]));
    this.enemies = o.e.map((q: number[]) => {
      const tp = vec(q.slice(2, 5)).normalize(), was = old.get(q[0]);
      if (was) { if (q[5] < was.hp - 1) was.flash = 1; was.tp = tp; was.hp = q[5]; was.slow = q[7]; return was; }
      return { id: q[0], k: q[1], p: tp.clone(), tp, f: anyTangent(tp), hp: q[5], max: q[6], slow: q[7], cd: 0, goal: 0, flash: 0, echo: !!q[8], role: 0 };
    });
    const seen = new Set<string>();
    for (const q of o.p) {
      seen.add(q[0]); let p = this.players.get(q[0]); const tp = vec(q.slice(3, 6)).normalize();
      if (!p) { p = this.addPlayer(q[0], q[1], q[2]); p.p.copy(tp); }
      if (q[0] !== self) { p.tp = tp; p.f = vec(q.slice(6, 9)); p.moving = q[14]; } 
      p.hp = q[9]; p.dead = q[10]; p.perks = q[11]; p.offer = q[12]; p.kills = q[13]; p.owed = q[15];
    }
    for (const id of [...this.players.keys()]) if (!seen.has(id)) this.players.delete(id);
    o.r.forEach((q: number[], i: number) => { const r = this.relays[i]; if (q[1] < r.hp - 1) r.flash = 1; r.lit = !!q[0]; r.hp = q[1]; r.fallen = !!q[2]; });
    this.stars = o.s.map((q: number[]) => ({ id: q[0], p: vec(q.slice(1, 4)).normalize(), t: 9, amt: 0, fall: q[4] }));
    if (o.st) { this.setStructs(o.st); this.setRifts(o.ri); }
    const evs: Ev[] = o.x.map((e: any) => ({ ...e, p: e.p && vec(e.p), q: e.q && vec(e.q) }));
    for (const e of evs) {
      if (e.e === 'shot' && e.p && e.q) this.bullets.push({ p: e.p.clone(), d: e.q.clone(), v: e.k === 3 ? 11 : 34, life: e.k === 3 ? 1 : 0.5, dmg: 0, pierce: 0, own: e.id || '', foe: e.k === 3, prop: e.n ?? -1, hit: [], kind: e.k! });
      if (e.e === 'fell') this.props[e.n!].t = 999; if (e.e === 'grow') { this.props[e.n!].t = 0; }
      if (e.e === 'respawn' && e.id === self) { const p = this.players.get(self)!; p.p.copy(e.p!); tangent(p.p, p.f); }
      if (e.e === 'lob') this.shells.push({ p: e.q!, from: e.p!, t: 0.95, dmg: 0, rad: 0 });
    }
    return evs;
  }
  /** Smooth remote entities between snapshots. */
  lerp(dt: number, self: string) {
    const k = 1 - Math.exp(-dt * 12);
    for (const e of this.enemies) if (e.tp) { toward(e.p, e.tp, tmp); if (dist(e.p, e.tp) > 0.05) { e.f.lerp(tmp, 0.2); tangent(e.p, e.f); } e.p.lerp(e.tp, k).normalize(); }
    for (const p of this.players.values()) if (p.id !== self && p.tp) p.p.lerp(p.tp, k).normalize();
    for (const s of this.shells) s.t -= dt; this.shells = this.shells.filter((s) => s.t > 0);
  }
}
