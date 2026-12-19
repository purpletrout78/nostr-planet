import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type V = [number, number, number];
/** One coloured piece of a low-poly model. `glow` 0..1 makes it self-lit. */
export function part(g: T.BufferGeometry, color: number, pos: V = [0, 0, 0], rot: V = [0, 0, 0], scale: V | number = 1, glow = 0): T.BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal') o.deleteAttribute(k);
  const s = typeof scale === 'number' ? new T.Vector3(scale, scale, scale) : new T.Vector3(...scale);
  o.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...pos), new T.Quaternion().setFromEuler(new T.Euler(...rot)), s));
  o.computeVertexNormals();
  const n = o.attributes.position.count, c = new T.Color(color), col = new Float32Array(n * 3), gl = new Float32Array(n);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; gl[i] = glow; }
  o.setAttribute('color', new T.BufferAttribute(col, 3)); o.setAttribute('glow', new T.BufferAttribute(gl, 1));
  return o;
}
export const join = (...p: T.BufferGeometry[]) => mergeGeometries(p)!;
export const box = (x = 1, y = 1, z = 1) => new T.BoxGeometry(x, y, z);
export const cyl = (a: number, b: number, h: number, n = 7) => new T.CylinderGeometry(a, b, h, n);
export const ico = (r: number, d = 0) => new T.IcosahedronGeometry(r, d);
export const oct = (r: number) => new T.OctahedronGeometry(r);

/** Push vertices around so repeated primitives look hand-cut. */
function rough(g: T.BufferGeometry, amt: number, seed: number) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = Math.sin(x * 12.9 + y * 78.2 + z * 37.7 + seed) * 43758.5, n = (k - Math.floor(k)) * 2 - 1;
    const l = 1 + n * amt; p.setXYZ(i, x * l, y * l, z * l);
  }
  return g;
}

export interface Mats { lit: T.MeshLambertMaterial; sway: T.MeshLambertMaterial; uTime: { value: number }; uSun: { value: T.Vector3 }; sunlit: <A extends T.Material>(m: A) => A }
/** Day and night belong to the ground you look at: light 0 is the sun, light 1 the moon, and each only reaches its own half. */
function daylight(s: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }, uSun: { value: T.Vector3 }) {
  s.uniforms.uSun = uSun;
  s.vertexShader = 'varying float vDay; uniform vec3 uSun;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    vec4 wPos = vec4(transformed, 1.);
    #ifdef USE_INSTANCING
    wPos = instanceMatrix * wPos;
    #endif
    vDay = smoothstep(-.2, .16, dot(normalize((modelMatrix * wPos).xyz), uSun));`);
  const begin = T.ShaderChunk.lights_fragment_begin, call = 'getDirectionalLightInfo( directionalLight, directLight );';
  if (!begin.includes(call)) console.warn('three.js light chunk changed: day and night will look flat');
  s.fragmentShader = 'varying float vDay;\n' + s.fragmentShader.replace('#include <lights_fragment_begin>', begin.replace(call, call + '\n directLight.color *= UNROLLED_LOOP_INDEX == 0 ? vDay : 1. - vDay;') + '\n irradiance *= mix(vec3(.3, .36, .78), vec3(1.), vDay);');
}
export function makeMats(): Mats {
  const uTime = { value: 0 }, uSun = { value: new T.Vector3(0, 1, 0) };
  const mk = (sway: boolean) => {
    const m = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = uTime;
      s.vertexShader = 'attribute float glow; varying float vGlow; uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = glow;
        ${sway ? `float w = max(0., position.y) * .045;
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * .7 + instanceMatrix[3].z * .5 + instanceMatrix[3].y * .6;
        #else
        float ph = 0.;
        #endif
        transformed.x += sin(uTime * 1.7 + ph) * w; transformed.z += cos(uTime * 1.3 + ph * 1.3) * w;` : ''}`);
      s.fragmentShader = 'varying float vGlow;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vGlow;'); daylight(s, uSun);
    };
    m.customProgramCacheKey = () => 'npd' + sway;
    return m;
  };
  return { lit: mk(false), sway: mk(true), uTime, uSun, sunlit: (m) => { m.onBeforeCompile = (s) => daylight(s, uSun); m.customProgramCacheKey = () => 'npday'; return m; } };
}

import type { Palette } from './planet';
export function trees(c: Palette) {
  const t = (h: number) => part(cyl(0.13, 0.22, h, 6), c.trunk, [0, h / 2, 0]);
  return [
    join(t(1), part(new T.ConeGeometry(1.05, 1.5, 7), c.leafA, [0, 1.5, 0]), part(new T.ConeGeometry(0.8, 1.3, 7), c.leafA, [0, 2.25, 0], [0, 0.5, 0]), part(new T.ConeGeometry(0.5, 1, 7), c.leafB, [0, 3, 0], [0, 1, 0])),
    join(t(1.5), part(rough(ico(1.05), 0.12, 1), c.leafB, [0, 2.1, 0]), part(rough(ico(0.7), 0.12, 2), c.leafA, [0.6, 1.7, 0.3]), part(rough(ico(0.6), 0.1, 3), c.leafB, [-0.55, 1.75, -0.3])),
    join(t(2), part(new T.CylinderGeometry(0.35, 1.25, 0.55, 8), c.leafA, [0, 2.15, 0]), part(new T.CylinderGeometry(0.1, 0.8, 0.45, 8), c.leafB, [0, 2.6, 0]), part(cyl(0.07, 0.1, 0.8, 5), c.trunk, [0.35, 1.3, 0], [0, 0, -0.9]), part(ico(0.35), c.leafB, [0.75, 1.6, 0])),
  ];
}
export function rocks(c: Palette) {
  const d = new T.Color(c.rock).multiplyScalar(0.78).getHex();
  return [
    join(part(rough(ico(0.85), 0.2, 4), c.rock, [0, 0.35, 0], [0, 0, 0], [1, 0.85, 1.1]), part(rough(ico(0.45), 0.2, 5), d, [0.75, 0.15, 0.2])),
    join(part(rough(ico(0.7), 0.22, 6), d, [0, 0.6, 0], [0.4, 0, 0.2], [0.8, 1.5, 0.8]), part(rough(ico(0.5), 0.2, 7), c.rock, [-0.5, 0.2, 0.4])),
    join(part(rough(new T.DodecahedronGeometry(0.8), 0.15, 8), c.rock, [0, 0.3, 0]), part(rough(ico(0.35), 0.2, 9), c.rock, [0.6, 0.1, -0.6]), part(rough(ico(0.3), 0.2, 9), d, [-0.6, 0.1, -0.5])),
  ];
}
export function crystals(c: Palette) {
  const s = (h: number, r: number, p: V, t: V) => part(oct(1), c.gem, p, t, [r, h, r], 0.55);
  return [0, 1, 2].map((i) => join(part(rough(ico(0.6), 0.2, i), c.rock, [0, 0, 0], [0, 0, 0], [1.2, 0.5, 1.2]), s(1.25, 0.32, [0, 0.9, 0], [0.1, 0, 0.1]), s(0.8, 0.24, [0.4, 0.6, 0.1], [0, i, -0.5]), s(0.7, 0.2, [-0.35, 0.5, 0.25], [0.4, i, 0.45])));
}
export function tuft(c: Palette) {
  const b = (x: number, z: number, r: number, h: number) => part(new T.ConeGeometry(0.07, h, 3), c.alt, [x, h / 2, z], [0, r, r * 0.12 - 0.2]);
  return join(b(0, 0, 0, 0.55), b(0.14, 0.06, 1.5, 0.42), b(-0.12, 0.09, 3, 0.46));
}
export function flower(c: Palette) { return join(part(cyl(0.025, 0.03, 0.45, 3), c.leafA, [0, 0.22, 0]), part(oct(0.12), c.leafB, [0, 0.5, 0], [0, 0, 0], [1.3, 0.6, 1.3], 0.12)); }
export function cloud() { return join(part(ico(1, 1), 0xffffff, [0, 0, 0], [0, 0, 0], [1.5, 0.6, 1], 0.12), part(ico(0.8, 1), 0xffffff, [1.2, -0.05, 0.2], [0, 0, 0], [1.2, 0.5, 0.9], 0.12), part(ico(0.7, 1), 0xffffff, [-1.2, -0.08, -0.1], [0, 0, 0], [1.2, 0.5, 0.9], 0.12)); }

const STEEL = 0x4a5670, PALE = 0xe9edf5, DARK = 0x2a3145, WARM = 0xffb648, CY = 0x6ff2ff;
export interface StructModel { base: T.BufferGeometry; head?: T.BufferGeometry; headY: number }
export function structModels(c: Palette): StructModel[] {
  return [
    { base: join(part(box(1.35, 0.95, 0.5), c.trunk, [0, 0.45, 0]), part(box(1.45, 0.16, 0.6), 0xd8b98a, [0, 0.95, 0]), part(new T.ConeGeometry(0.16, 0.5, 5), 0xd8b98a, [-0.45, 1.2, 0]), part(new T.ConeGeometry(0.16, 0.5, 5), 0xd8b98a, [0, 1.2, 0]), part(new T.ConeGeometry(0.16, 0.5, 5), 0xd8b98a, [0.45, 1.2, 0]), part(box(1.4, 0.12, 0.56), STEEL, [0, 0.3, 0])), headY: 0 },
    { base: join(part(cyl(0.62, 0.8, 0.35, 8), STEEL, [0, 0.17, 0]), part(cyl(0.3, 0.4, 0.8, 8), PALE, [0, 0.7, 0])), headY: 1.25,
      head: join(part(box(0.75, 0.5, 0.8), PALE), part(box(0.8, 0.14, 0.85), 0xf2617a, [0, 0.2, 0]), part(cyl(0.1, 0.1, 0.9, 6), DARK, [0.2, 0, 0.7], [Math.PI / 2, 0, 0]), part(cyl(0.1, 0.1, 0.9, 6), DARK, [-0.2, 0, 0.7], [Math.PI / 2, 0, 0]), part(box(0.2, 0.12, 0.05), CY, [0, 0.05, 0.42], [0, 0, 0], 1, 1)) },
    { base: join(part(cyl(0.8, 0.95, 0.45, 8), DARK, [0, 0.22, 0]), part(cyl(0.65, 0.75, 0.25, 8), WARM, [0, 0.55, 0])), headY: 0.8,
      head: join(part(ico(0.55, 1), STEEL), part(cyl(0.36, 0.3, 1.1, 8), PALE, [0, 0.45, 0.35], [0.7, 0, 0]), part(cyl(0.4, 0.4, 0.16, 8), WARM, [0, 0.85, 0.68], [0.7, 0, 0])) },
    { base: join(part(cyl(0.5, 0.7, 0.35, 6), DARK, [0, 0.17, 0]), part(cyl(0.12, 0.2, 1.6, 6), STEEL, [0, 1, 0]), ...[0.7, 1.05, 1.4].map((y, i) => part(new T.TorusGeometry(0.38 - i * 0.07, 0.07, 5, 10), 0x9a7bff, [0, y, 0], [Math.PI / 2, 0, 0], 1, 0.5)), part(ico(0.3, 1), 0xc9b5ff, [0, 2, 0], [0, 0, 0], 1, 1)), headY: 0 },
    { base: join(part(cyl(0.75, 0.85, 0.3, 8), c.rock, [0, 0.15, 0]), ...[0, 1.05, 2.1, 3.14, 4.2, 5.25].map((a) => part(rough(ico(0.22), 0.2, a), c.rock, [Math.cos(a) * 0.7, 0.35, Math.sin(a) * 0.7])), part(cyl(0.1, 0.1, 1, 5), c.trunk, [0, 0.4, 0], [1.3, 0.4, 0]), part(new T.ConeGeometry(0.36, 1, 6), 0xff8a3d, [0, 0.85, 0], [0, 0, 0], 1, 1), part(new T.ConeGeometry(0.2, 0.7, 5), 0xffe27a, [0.05, 0.8, 0.12], [0, 0, 0], 1, 1)), headY: 0 },
    { base: join(part(cyl(0.85, 0.95, 0.25, 8), STEEL, [0, 0.12, 0]), part(box(0.8, 0.6, 0.6), WARM, [0, 0.5, -0.1]), part(box(0.6, 0.3, 0.1), DARK, [0, 0.5, 0.24])), headY: 1.75,
      head: join(part(ico(0.3, 1), PALE), part(box(1.3, 0.05, 0.16), DARK, [0, 0.28, 0]), part(box(0.16, 0.05, 1.3), DARK, [0, 0.28, 0]), part(ico(0.1), CY, [0, 0, 0.26], [0, 0, 0], 1, 1)) },
  ];
}
/** The Static: broken broadcast, black shards around a hot core. */
export function enemyModels() {
  const K = 0x1c1526, K2 = 0x33233f, M = 0xff2f7d, eye = (x: number, y: number, z: number, s = 0.1) => part(box(s * 1.6, s, s), M, [x, y, z], [0, 0, 0], 1, 1.6);
  const spike = (x: number, y: number, z: number, rx: number, rz: number, h: number, r = 0.13) => part(new T.ConeGeometry(r, h, 4), K2, [x, y, z], [rx, 0, rz]);
  return [
    join(part(rough(ico(0.52), 0.15, 1), K, [0, 0.5, 0], [0, 0, 0], [1, 0.8, 1.15]), eye(0.18, 0.6, 0.5), eye(-0.18, 0.6, 0.5), spike(0, 0.95, -0.1, -0.4, 0, 0.5), spike(0.3, 0.85, -0.2, -0.4, -0.5, 0.4), spike(-0.3, 0.85, -0.2, -0.4, 0.5, 0.4)),
    join(part(oct(0.42), K, [0, 0.45, 0], [0, 0, 0], [0.8, 0.7, 1.5]), eye(0, 0.52, 0.45, 0.12), spike(0.35, 0.3, 0.1, 0, -2.2, 0.6, 0.07), spike(-0.35, 0.3, 0.1, 0, 2.2, 0.6, 0.07), spike(0.35, 0.3, -0.3, 0, -2.2, 0.6, 0.07), spike(-0.35, 0.3, -0.3, 0, 2.2, 0.6, 0.07)),
    join(part(cyl(0.3, 0.6, 1, 6), K, [0, 0.5, 0]), part(new T.TorusGeometry(0.32, 0.12, 5, 8), 0x7dff5a, [0, 1.05, 0.1], [1.1, 0, 0], 1, 1), part(ico(0.4), K2, [0, 0.95, -0.15]), eye(0.2, 0.65, 0.48, 0.08), eye(-0.2, 0.65, 0.48, 0.08)),
    join(part(ico(0.55, 1), 0xff7a2e, [0, 0.6, 0], [0, 0, 0], 1, 0.9), part(new T.TorusGeometry(0.56, 0.1, 4, 8), K, [0, 0.6, 0]), part(new T.TorusGeometry(0.56, 0.1, 4, 8), K, [0, 0.6, 0], [0, 1.57, 0]), part(cyl(0.06, 0.06, 0.4, 4), K, [0, 1.3, 0]), part(oct(0.13), 0xffe27a, [0, 1.55, 0], [0, 0, 0], 1, 1.5)),
    join(part(rough(box(1.5, 1.4, 1.2), 0.08, 3), K, [0, 1.1, 0]), part(box(0.5, 1, 0.6), K2, [0.95, 0.75, 0.2]), part(box(0.5, 1, 0.6), K2, [-0.95, 0.75, 0.2]), part(box(0.9, 0.16, 0.1), M, [0, 1.35, 0.62], [0, 0, 0], 1, 1.6), spike(0.5, 2, -0.1, -0.3, -0.4, 0.8, 0.2), spike(-0.5, 2, -0.1, -0.3, 0.4, 0.8, 0.2)),
    join(part(rough(new T.DodecahedronGeometry(1.7), 0.07, 2), K, [0, 2.1, 0]), part(new T.TorusGeometry(2.3, 0.16, 5, 14), M, [0, 2.1, 0], [1.35, 0, 0], 1, 1), part(box(2.1, 0.42, 0.3), 0xffffff, [0, 2.4, 1.5], [0, 0, 0], 1, 1), part(box(2.3, 0.6, 0.2), M, [0, 2.4, 1.42], [0, 0, 0], 1, 1), ...[0, 1.26, 2.5, 3.77, 5].map((a) => spike(Math.cos(a) * 1.1, 3.6, Math.sin(a) * 1.1, Math.sin(a) * 0.5, -Math.cos(a) * 0.5, 1.5, 0.28))),
  ];
}

export class Suit {
  root = new T.Group(); private legL: T.Mesh; private legR: T.Mesh; private body = new T.Group(); private step = 0; blob: T.Mesh;
  constructor(hue: number, mats: Mats) {
    const main = new T.Color().setHSL(hue, 0.72, 0.58).getHex(), trim = new T.Color().setHSL(hue, 0.55, 0.36).getHex();
    const mesh = (g: T.BufferGeometry) => { const m = new T.Mesh(g, mats.lit); m.castShadow = true; return m; };
    const body = mesh(join(
      part(new T.CapsuleGeometry(0.34, 0.3, 3, 9), PALE, [0, 0.88, 0]), part(cyl(0.37, 0.37, 0.12, 9), main, [0, 0.8, 0]),
      part(new T.SphereGeometry(0.44, 12, 9), main, [0, 1.52, 0]), part(new T.SphereGeometry(0.37, 12, 8), 0x18243f, [0, 1.52, 0.13], [0, 0, 0], [1, 0.8, 1], 0.1), part(box(0.16, 0.06, 0.02), 0xffffff, [0.12, 1.66, 0.47], [0, 0, -0.3], 1, 1),
      part(box(0.5, 0.6, 0.26), trim, [0, 0.98, -0.38]), part(cyl(0.025, 0.025, 0.7, 4), PALE, [0.2, 1.6, -0.42]), part(ico(0.09), WARM, [0.2, 1.97, -0.42], [0, 0, 0], 1, 1.3),
      part(new T.CapsuleGeometry(0.11, 0.35, 2, 6), main, [0.42, 0.95, 0.2], [1.2, 0, 0.2]), part(new T.CapsuleGeometry(0.11, 0.35, 2, 6), main, [-0.4, 0.92, 0.22], [1.2, 0, -0.5]),
      part(box(0.16, 0.22, 0.7), DARK, [0.3, 0.98, 0.6]), part(cyl(0.07, 0.1, 0.3, 6), CY, [0.3, 1, 1.02], [Math.PI / 2, 0, 0], 1, 1)));
    const leg = () => { const g = join(part(new T.CapsuleGeometry(0.13, 0.24, 2, 6), PALE, [0, -0.2, 0]), part(box(0.26, 0.16, 0.38), trim, [0, -0.42, 0.06])); return mesh(g); };
    this.legL = leg(); this.legR = leg(); this.legL.position.set(0.17, 0.52, 0); this.legR.position.set(-0.17, 0.52, 0);
    this.body.add(body); this.root.add(this.body, this.legL, this.legR);
    this.blob = new T.Mesh(new T.RingGeometry(0.62, 0.74, 24).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: main, transparent: true, opacity: 0.8, depthWrite: false })); this.blob.position.y = 0.1; this.root.add(this.blob);
  }
  animate(dt: number, moving: number, recoil: number) {
    this.step += dt * 13 * moving; const s = Math.sin(this.step) * 0.75 * Math.min(1, moving);
    this.legL.rotation.x = s; this.legR.rotation.x = -s; this.body.position.y = Math.abs(Math.cos(this.step)) * 0.09 * Math.min(1, moving);
    this.body.rotation.x = 0.1 * Math.min(1.5, moving) - recoil * 0.12;
  }
}
export function relayModel(c: Palette) {
  const pad = join(part(cyl(1.7, 2, 0.35, 10), DARK, [0, 0.17, 0]), part(cyl(1.35, 1.45, 0.2, 10), STEEL, [0, 0.42, 0]), ...[0, 2.09, 4.19].map((a) => part(cyl(0.09, 0.14, 4.4, 5), PALE, [Math.cos(a) * 0.55, 2.5, Math.sin(a) * 0.55], [Math.sin(a) * -0.2, 0, Math.cos(a) * 0.2])), part(cyl(0.55, 0.6, 0.12, 8), STEEL, [0, 1.9, 0]), part(cyl(0.36, 0.4, 0.12, 8), STEEL, [0, 3.3, 0]), part(box(0.7, 0.8, 0.4), c.leafB, [0, 0.9, 1]));
  const dish = join(part(new T.SphereGeometry(1.15, 12, 5, 0, Math.PI * 2, 0, 1), PALE, [0, -0.55, 0], [Math.PI, 0, 0]), part(new T.SphereGeometry(1.05, 12, 5, 0, Math.PI * 2, 0, 1), STEEL, [0, -0.46, 0], [Math.PI, 0, 0], [1, 1, 1]), part(cyl(0.04, 0.04, 1, 4), DARK, [0, -0.9, 0]));
  const orb = part(ico(0.42, 1), 0xffffff, [0, 0, 0], [0, 0, 0], 1, 1);
  return { pad, dish, orb };
}
