import { Vector3 } from 'three';
import { hash, noise, rng, unit } from './rng';

export const R = 36;
export const WATER = -0.75;

export interface Palette {
  name: string; low: number; mid: number; high: number; alt: number; sand: number; water: number;
  leafA: number; leafB: number; trunk: number; rock: number; gem: number;
  zenith: number; horizon: number; night: number; nightHorizon: number; sun: number;
}
const PALETTES: Palette[] = [
  { name: 'Meadow', low: 0x7fb24a, mid: 0x9cc957, high: 0xc9d98a, alt: 0x4f9a63, sand: 0xe8cf94, water: 0x2f9fc4, leafA: 0x3f8f4f, leafB: 0xf2a23c, trunk: 0x7a4f35, rock: 0x98a0a8, gem: 0x7df0ff, zenith: 0x3c8fd6, horizon: 0xbfe6f2, night: 0x070b24, nightHorizon: 0x27305f, sun: 0xfff0cf },
  { name: 'Coral', low: 0xe58a6b, mid: 0xf0a67c, high: 0xf8d3a5, alt: 0xc9606d, sand: 0xfbe3b4, water: 0x2bb3a8, leafA: 0x2d8f88, leafB: 0xf2617a, trunk: 0x6d3f4b, rock: 0xb08a8f, gem: 0xfff07a, zenith: 0xe8788a, horizon: 0xffd9b0, night: 0x180a26, nightHorizon: 0x5a2350, sun: 0xffe2bd },
  { name: 'Glacier', low: 0xa8cfe0, mid: 0xd3e7ee, high: 0xffffff, alt: 0x7fb0cf, sand: 0xc9d4dd, water: 0x2d6fb5, leafA: 0x2f6f7f, leafB: 0x6fb7a8, trunk: 0x54505f, rock: 0x7d8ba0, gem: 0xff8fe0, zenith: 0x5aa6e0, horizon: 0xe4f5fb, night: 0x050d22, nightHorizon: 0x1c4466, sun: 0xfff6e6 },
  { name: 'Rust', low: 0xb8593a, mid: 0xcf7444, high: 0xe9a864, alt: 0x8a3f3f, sand: 0xe7b878, water: 0x3f8f7a, leafA: 0x8fa03f, leafB: 0xd9c24a, trunk: 0x4d2f2a, rock: 0x7c5a55, gem: 0x8dffc2, zenith: 0xd98a52, horizon: 0xf8dca6, night: 0x120a18, nightHorizon: 0x4a2434, sun: 0xffe0b0 },
  { name: 'Bloom', low: 0x8d7fd0, mid: 0xa999e0, high: 0xd9c8f5, alt: 0x5f6fc4, sand: 0xf0d5e6, water: 0x3d63c9, leafA: 0xe070a8, leafB: 0x6a4fb5, trunk: 0x4a3a66, rock: 0x8f88ad, gem: 0xffd75a, zenith: 0x7a6fd8, horizon: 0xf6cfe8, night: 0x0b0722, nightHorizon: 0x3d2470, sun: 0xfff0f2 },
  { name: 'Moss', low: 0x4d8a6a, mid: 0x6aa876, high: 0xb5cf8c, alt: 0x34706c, sand: 0xc9c48f, water: 0x1f7f8f, leafA: 0x1f6650, leafB: 0x9fc24a, trunk: 0x57473a, rock: 0x6f8580, gem: 0xffa05a, zenith: 0x4aa8a0, horizon: 0xe2f0c4, night: 0x051318, nightHorizon: 0x1a4a4c, sun: 0xfff3c4 },
];

export interface Trait { id: string; name: string; desc: string }
export const TRAITS: Trait[] = [
  { id: 'lush', name: 'Overgrown', desc: 'Trees give 50% more wood' },
  { id: 'gem', name: 'Crystalline', desc: 'Far more crystal veins' },
  { id: 'light', name: 'Low gravity', desc: 'Everyone moves 15% faster, Static included' },
  { id: 'haunt', name: 'Haunted', desc: 'Nights are 25% denser, each dawn pays shards' },
  { id: 'magnet', name: 'Magnetic', desc: 'Twice as many stars fall' },
  { id: 'dense', name: 'Ironbound', desc: 'Buildings have 35% more health' },
];

export type PropKind = 0 | 1 | 2; // tree, rock, crystal
export interface PropDef { k: PropKind; p: Vector3; s: number; v: number; rot: number }

const A = ['Amber', 'Quiet', 'Velvet', 'Hollow', 'Bright', 'Wander', 'Lucky', 'Copper', 'Drift', 'Salt', 'Ember', 'Pale', 'Echo', 'Marble', 'Thunder', 'Honey'];
const B = ['fox', 'comet', 'heron', 'lantern', 'otter', 'moth', 'pilot', 'tinker', 'sparrow', 'badger', 'orbit', 'willow', 'mantis', 'harbor', 'raven', 'cricket'];
const C = ['Oru', 'Vel', 'Tam', 'Kei', 'Nos', 'Ira', 'Zeph', 'Lum', 'Ark', 'Sol', 'Mir', 'Cae'];
const D = ['nia', 'dor', 'this', 'mora', 'vex', 'lune', 'bel', 'ros', 'quill', 'shar', 'tine', 'wen'];
/** Generated names only: nobody can type text that other players see. */
export const callsign = (pk: string) => { const h = hash('n' + pk); return A[h & 15] + ' ' + B[(h >>> 8) & 15]; };
export const worldName = (pk: string) => { const h = hash('w' + pk); return C[h % 12] + D[(h >>> 10) % 12]; };

export class Planet {
  seed: number; pal: Palette; trait: Trait; name: string;
  relays: Vector3[] = []; props: PropDef[] = [];
  constructor(public key: string) {
    this.seed = hash('planet' + key);
    this.name = worldName(key);
    this.pal = PALETTES[hash('pal' + key) % PALETTES.length];
    this.trait = TRAITS[hash('trait' + key) % TRAITS.length];
    const r = rng(this.seed);
    // Six relays: jittered octahedron, so every key gives a different but fair route.
    const x = unit(r), t = unit(r), y = t.sub(x.clone().multiplyScalar(t.dot(x))).normalize(), z = x.clone().cross(y);
    for (const v of [x, y, z, y.clone().negate(), z.clone().negate(), x.clone().negate()])
      this.relays.push(v.clone().addScaledVector(unit(r), 0.22).normalize());
    const want = [280, 125, this.trait.id === 'gem' ? 52 : 28];
    for (let k = 0; k < 3; k++) {
      let guard = 0;
      for (let n = 0; n < want[k] && guard < 9000; guard++) {
        const p = unit(r);
        if (k === 0 && noise(p.x * 3, p.y * 3, p.z * 3, this.seed + 5) < -0.12) continue;
        if (this.height(p) < WATER + 0.35) continue;
        if (this.relays.some((q, i) => q.distanceTo(p) * R < (i === 0 ? (k === 2 ? 16 : 6.5) : 5))) continue;
        if (this.props.some((q) => q.p.distanceTo(p) * R < 1.9)) continue;
        this.props.push({ k: k as PropKind, p, s: 0.8 + r() * 0.5, v: Math.floor(r() * 3), rot: r() * 6.28 });
        n++;
      }
    }
  }
  height(p: Vector3): number {
    const s = this.seed;
    let h = noise(p.x * 2.1, p.y * 2.1, p.z * 2.1, s) * 2.3 + noise(p.x * 5, p.y * 5, p.z * 5, s + 1) * 0.9 + 0.35;
    for (const q of this.relays) {
      const d = p.distanceTo(q) * R;
      if (d < 13) { const t = Math.min(1, Math.max(0, (d - 5) / 8)); h = 0.4 + (h - 0.4) * t * t * (3 - 2 * t); }
    }
    return Math.max(-1.7, h);
  }
  /** Walking height: creatures wade, they never sink to the lake bed. */
  ground(p: Vector3) { return Math.max(WATER - 0.35, this.height(p)); }
  wet(p: Vector3) { return this.height(p) < WATER; }
}
