import { Vector3 } from 'three';

/** FNV-1a string hash. Integer-only, so every browser agrees on it. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

export type Rng = () => number;
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uniform point on the unit sphere by rejection: avoids trig so peers stay in step. */
export function unit(r: Rng): Vector3 {
  for (;;) {
    const x = r() * 2 - 1, y = r() * 2 - 1, z = r() * 2 - 1, l = x * x + y * y + z * z;
    if (l > 0.01 && l <= 1) return new Vector3(x, y, z).multiplyScalar(1 / Math.sqrt(l));
  }
}

const lat = (x: number, y: number, z: number, s: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ s;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const sm = (t: number) => t * t * (3 - 2 * t);

/** 3D value noise in -1..1 */
export function noise(x: number, y: number, z: number, s: number): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const u = sm(x - X), v = sm(y - Y), w = sm(z - Z);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(lat(X, Y, Z, s), lat(X + 1, Y, Z, s), u), l(lat(X, Y + 1, Z, s), lat(X + 1, Y + 1, Z, s), u), v),
    l(l(lat(X, Y, Z + 1, s), lat(X + 1, Y, Z + 1, s), u), l(lat(X, Y + 1, Z + 1, s), lat(X + 1, Y + 1, Z + 1, s), u), v),
    w,
  ) * 2 - 1;
}
