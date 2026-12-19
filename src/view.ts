import * as T from 'three';
import { Planet, R, WATER } from './planet';
import { noise, rng, unit } from './rng';
import { BUILDS, ENEMIES, POWER } from './defs';
import { Ev, Sim, anyTangent, dist, glide, tangent } from './sim';
import * as M from './models';

const X = new T.Vector3(), Z = new T.Vector3(), v1 = new T.Vector3(), v2 = new T.Vector3(), m4 = new T.Matrix4(), col = new T.Color(), ZERO = new T.Matrix4().makeScale(0, 0, 0);
/** Matrix for something standing at unit position p, facing tangent f, lifted h above the core. */
function stand(p: T.Vector3, f: T.Vector3, h: number, s: number, out = m4, sy = s) {
  X.crossVectors(p, f).normalize(); Z.crossVectors(X, p);
  out.makeBasis(X, p, Z); const e = out.elements;
  e[0] *= s; e[1] *= s; e[2] *= s; e[4] *= sy; e[5] *= sy; e[6] *= sy; e[8] *= s; e[9] *= s; e[10] *= s;
  e[12] = p.x * h; e[13] = p.y * h; e[14] = p.z * h; return out;
}
export type Quality = 'low' | 'medium' | 'high';
interface Fx { p: T.Vector3; v: T.Vector3; life: number; max: number; size: number; c: T.Color; grav: number }
interface Beam { a: T.Vector3; b: T.Vector3; t: number; c: T.Color }
interface Ring { p: T.Vector3; t: number; max: number; r: number; mesh: T.Mesh }

export class View {
  r: T.WebGLRenderer; scene = new T.Scene(); cam = new T.PerspectiveCamera(50, 1, 0.5, 900); mats = M.makeMats();
  planetGroup = new T.Group(); camF = new T.Vector3(0, 0, 1); zoom = 1; shake = 0; nightMix = 0;
  private sun = new T.DirectionalLight(0xffffff, 3); private moon = new T.DirectionalLight(0x86a0ff, 1.25); private sunV = new T.Vector3(); private hemi = new T.HemisphereLight(0xffffff, 0x665544, 1.2); private lamp = new T.PointLight(0xffc98a, 0, 16, 1.4);
  private sky: T.ShaderMaterial; private atmo!: T.ShaderMaterial; private propMesh: T.InstancedMesh[] = []; private propSlot: { m: T.InstancedMesh; i: number; mat: T.Matrix4 }[] = []; propShake = new Map<number, number>(); private propScale: Float32Array = new Float32Array();
  private enemyMesh: T.InstancedMesh[] = []; private base: T.InstancedMesh[] = []; private head: (T.InstancedMesh | null)[] = []; private headY: number[] = [];
  private bullets: T.InstancedMesh; private parts: T.InstancedMesh; private beams: T.InstancedMesh; private bars: T.InstancedMesh; private fx: Fx[] = []; private beamList: Beam[] = []; private rings: Ring[] = [];
  private suits = new Map<string, M.Suit>(); private relays: { g: T.Group; dish: T.Mesh; orb: T.Mesh; beam: T.Mesh; zone: T.Mesh }[] = []; private riftMesh: T.Group[] = []; private starMesh: T.Group[] = [];
  private clouds!: T.InstancedMesh; private cloudData: { p: T.Vector3; a: T.Vector3; s: number }[] = []; ghost: T.Mesh; ghostRing: T.Mesh; cursor: T.Mesh; private barFill: T.InstancedBufferAttribute; private look = new T.Vector3(); private water!: T.Mesh; private dead: T.BufferGeometry[] = [];
  quality: Quality = 'high'; pixel = 1; private glowTex: T.Texture; recoil = 0; private ghostK = -1; private models!: M.StructModel[]; planet!: Planet; private camPos = new T.Vector3(); reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(canvas: HTMLCanvasElement) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.toneMapping = T.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.05; this.r.shadowMap.enabled = true; this.r.shadowMap.type = T.PCFShadowMap;
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -24; sc.right = sc.top = 24; sc.near = 5; sc.far = 110; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.normalBias = 0.06; this.sun.shadow.bias = -0.0006; this.sun.castShadow = true;
    this.scene.add(this.sun, this.sun.target, this.moon, this.hemi, this.lamp, this.planetGroup);
    this.sky = new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, depthTest: false,
      uniforms: { uUp: { value: new T.Vector3(0, 1, 0) }, uN: { value: 0 }, uT: { value: 0 }, uA: { value: 0 }, uSun: { value: new T.Vector3() }, z: { value: new T.Color() }, h: { value: new T.Color() }, nz: { value: new T.Color() }, nh: { value: new T.Color() } },
      vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 uUp, uSun, z, h, nz, nh; uniform float uN, uT, uA;
        float hs(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7))) * 43758.5453); }
        void main(){ vec3 n = normalize(d); float u = dot(n, uUp); float g = smoothstep(-.75, .35, u);
          float sd = dot(n, uSun), N = clamp(uN - sd * .32 * (1. - abs(uN * 2. - 1.)), 0., 1.), tw = 1. - abs(uN * 2. - 1.);
          vec3 c = mix(mix(h, z, g), mix(nh, nz, g), N);
          c = mix(c, vec3(1.,.42,.2), tw * smoothstep(.0, 1., sd) * (1. - g) * .75);
          float s = max(0., sd), disc = smoothstep(.9945, .9957, sd); c += vec3(1.,.78,.5) * (pow(s, 90.) * .7 + pow(s, 12.) * .2) + disc * vec3(3.2,2.6,1.7);
          float md = dot(n, -uSun), moon = smoothstep(.9962, .9968, md); c += vec3(.45,.55,.9) * pow(max(0., md), 160.) * .5 * N;
          c = mix(c, vec3(.86,.9,1.) * (.78 + .22 * smoothstep(.35, .6, hs(floor(n * 70.)))), moon * (.35 + .65 * N));
          vec3 q = n * 150.; vec3 id = floor(q); float r = hs(id); vec3 f = fract(q) - .5;
          float st = step(.988, r) * smoothstep(.32, .0, length(f)) * (.6 + .4 * sin(uT * 2. + r * 900.)); c += st * (.06 + N) * (1. - disc) * (1. - moon) * vec3(.9,.95,1.);
          float b = sin(n.x * 6. + uT * .3 + sin(n.z * 5. + uT * .2) * 1.6) * .5 + .5; float band = smoothstep(-.5, -.1, u) * smoothstep(.7, .1, u);
          c += uA * band * pow(b, 2.5) * mix(vec3(.2,1.,.6), vec3(.8,.3,1.), smoothstep(-.4, .5, u)) * .9;
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const dome = new T.Mesh(new T.IcosahedronGeometry(1, 3), this.sky); dome.frustumCulled = false; dome.renderOrder = -10; this.scene.add(dome);
    const g = document.createElement('canvas'); g.width = g.height = 64; const cx = g.getContext('2d')!, gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64); this.glowTex = new T.CanvasTexture(g);
    const inst = (geo: T.BufferGeometry, mat: T.Material, n: number) => { const m = new T.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.count = 0; m.setColorAt(0, col.set(0xffffff)); this.scene.add(m); return m; };
    const add = (o: T.MeshBasicMaterialParameters = {}) => new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false, ...o });
    this.bullets = inst(new T.CapsuleGeometry(0.11, 0.7, 2, 6).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ toneMapped: false }), 400);
    this.parts = inst(new T.TetrahedronGeometry(0.5), new T.MeshBasicMaterial(), 700);
    this.beams = inst(new T.CylinderGeometry(0.06, 0.06, 1, 4).translate(0, 0.5, 0), add({ toneMapped: false }), 80);
    const bg = new T.PlaneGeometry(1.3, 0.16); this.barFill = new T.InstancedBufferAttribute(new Float32Array(260), 1); bg.setAttribute('fill', this.barFill);
    this.bars = inst(bg, new T.ShaderMaterial({ depthTest: false, transparent: true, vertexShader: 'attribute float fill; varying float f; varying vec2 u; void main(){ f = fill; u = uv; vec4 p = viewMatrix * modelMatrix * instanceMatrix * vec4(0.,0.,0.,1.); p.xy += position.xy; gl_Position = projectionMatrix * p; }', fragmentShader: 'varying float f; varying vec2 u; void main(){ float a = abs(f); vec3 on = f < 0. ? vec3(1.,.25,.5) : mix(vec3(1.,.55,.2), vec3(.4,1.,.65), a); gl_FragColor = vec4(u.x < a && u.y > .2 && u.y < .8 ? on : vec3(.03,.04,.1), .92); }' }), 260); this.bars.renderOrder = 8;
    this.ghost = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false })); this.ghost.matrixAutoUpdate = false; this.ghost.visible = false;
    this.ghostRing = new T.Mesh(new T.RingGeometry(0.985, 1, 64).rotateX(-Math.PI / 2), add({ color: 0x9fefff, opacity: 0.7, side: T.DoubleSide, depthTest: false })); this.ghostRing.matrixAutoUpdate = false; this.ghostRing.visible = false;
    this.cursor = new T.Mesh(new T.RingGeometry(0.4, 0.6, 4, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false })); this.cursor.matrixAutoUpdate = false; this.cursor.renderOrder = 9; this.scene.add(this.ghost, this.ghostRing, this.cursor);
    for (let i = 0; i < 8; i++) {
      const rf = new T.Group(), a = new T.Mesh(new T.TorusGeometry(1.7, 0.16, 5, 20).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: 0xff2f7d })), b = new T.Mesh(new T.CircleGeometry(1.7, 20).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x14061c })), c = new T.Mesh(new T.CylinderGeometry(0.5, 1.6, 22, 10, 1, true).translate(0, 11, 0), add({ color: 0xff2f7d, opacity: 0.2, side: T.DoubleSide }));
      a.position.y = 0.5; b.position.y = 0.45; rf.add(a, b, c); rf.matrixAutoUpdate = false; rf.visible = false; this.riftMesh.push(rf); this.scene.add(rf);
    }
    for (let i = 0; i < 10; i++) {
      const s = new T.Group(), a = new T.Mesh(new T.OctahedronGeometry(0.5), new T.MeshBasicMaterial({ color: 0xffe9a0, toneMapped: false })), b = new T.Sprite(new T.SpriteMaterial({ map: this.glowTex, color: 0xffcf5a, blending: T.AdditiveBlending, depthWrite: false })), c = new T.Mesh(new T.CylinderGeometry(0.05, 0.28, 12, 6, 1, true).translate(0, 6, 0), add({ color: 0xffd76a, opacity: 0.4, side: T.DoubleSide }));
      b.scale.setScalar(3.4); s.add(a, b, c); s.matrixAutoUpdate = false; s.visible = false; this.starMesh.push(s); this.scene.add(s);
    }
  }

  setQuality(q: Quality) {
    this.quality = q; this.pixel = Math.min(devicePixelRatio, q === 'high' ? 1.75 : q === 'medium' ? 1.15 : 0.8);
    this.sun.castShadow = q !== 'low'; const s = q === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== s) { this.sun.shadow.mapSize.set(s, s); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
    this.resize();
  }
  resize() { this.r.setPixelRatio(this.pixel); this.r.setSize(innerWidth, innerHeight, false); this.cam.aspect = innerWidth / Math.max(1, innerHeight); this.cam.updateProjectionMatrix(); }

  setPlanet(pl: Planet) {
    this.planet = pl; const c = pl.pal, G = this.planetGroup;
    for (const d of this.dead) d.dispose(); this.dead = []; G.clear(); for (const m of [...this.enemyMesh, ...this.base, ...this.head]) if (m) { this.scene.remove(m); m.dispose(); }
    this.enemyMesh = []; this.base = []; this.head = []; this.propMesh = []; this.propSlot = []; this.suits.forEach((s) => this.scene.remove(s.root)); this.suits.clear(); this.relays = []; this.ghostK = -1;
    const keep = <A extends T.BufferGeometry>(g: A) => { this.dead.push(g); return g; };
    const geo = keep(new T.IcosahedronGeometry(1, 44)), p = geo.attributes.position, cols = new Float32Array(p.count * 3), q = new T.Vector3(), a = new T.Color(), b = new T.Color();
    for (let i = 0; i < p.count; i += 3) {
      let hh = 0; v2.set(0, 0, 0);
      for (let j = 0; j < 3; j++) { q.fromBufferAttribute(p, i + j).normalize(); v2.add(q); const h = pl.height(q); hh += h / 3; p.setXYZ(i + j, q.x * (R + h), q.y * (R + h), q.z * (R + h)); }
      v2.normalize(); const n = noise(v2.x * 4, v2.y * 4, v2.z * 4, pl.seed + 5), fine = noise(v2.x * 22, v2.y * 22, v2.z * 22, pl.seed + 9);
      { a.set(c.low).lerp(b.set(c.mid), T.MathUtils.smoothstep(hh, -0.5, 0.8)).lerp(b.set(c.high), T.MathUtils.smoothstep(hh, 1.1, 2.2)); a.lerp(b.set(c.alt), T.MathUtils.smoothstep(n, 0.0, 0.45) * 0.75); }
      a.lerp(b.set(c.sand), 1 - T.MathUtils.smoothstep(hh + fine * 0.1, WATER + 0.1, WATER + 0.75)); const rd = Math.min(...pl.relays.map((r) => dist(r, v2))); a.lerp(b.set(c.sand), 0.75 * (1 - T.MathUtils.smoothstep(rd + fine * 0.5, 2.4, 5.2)));
      a.multiplyScalar(1 + fine * 0.09); for (let j = 0; j < 3; j++) { cols[(i + j) * 3] = a.r; cols[(i + j) * 3 + 1] = a.g; cols[(i + j) * 3 + 2] = a.b; }
    }
    geo.setAttribute('color', new T.BufferAttribute(cols, 3)); geo.setAttribute('glow', new T.BufferAttribute(new Float32Array(p.count), 1)); geo.computeVertexNormals();
    const ground = new T.Mesh(geo, this.mats.lit); ground.receiveShadow = true; G.add(ground);
    this.water = new T.Mesh(keep(new T.IcosahedronGeometry(R + WATER, 24)), this.mats.sunlit(new T.MeshPhongMaterial({ color: c.water, transparent: true, opacity: 0.82, shininess: 90, specular: 0x99bbcc, flatShading: true }))); G.add(this.water);
    this.atmo = new T.ShaderMaterial({ side: T.BackSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { c: { value: new T.Color(c.horizon) }, k: { value: 1 }, uSun: this.mats.uSun }, vertexShader: 'varying vec3 n, e; varying float y; uniform vec3 uSun; void main(){ y = smoothstep(-.35, .3, dot(normalize(position), uSun)); vec4 p = modelViewMatrix * vec4(position,1.); n = normalize(normalMatrix * normal); e = normalize(-p.xyz); gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec3 n, e; varying float y; uniform vec3 c; uniform float k; void main(){ float f = max(0., -dot(n, e)); float t = 1. - abs(y * 2. - 1.); gl_FragColor = vec4(mix(c, vec3(1.,.5,.25), t * .6), pow(f, 2.6) * 1.15 * k * (.16 + .84 * y)); }' });
    G.add(new T.Mesh(keep(new T.IcosahedronGeometry(R * 1.17, 12)), this.atmo));

    const kinds = [M.trees(c), M.rocks(c), M.crystals(c)].flat(), count = kinds.map((_, i) => pl.props.filter((d) => d.k * 3 + d.v === i).length), used = kinds.map(() => 0);
    kinds.forEach((g, i) => { const m = new T.InstancedMesh(keep(g), i < 3 ? this.mats.sway : this.mats.lit, Math.max(1, count[i])); m.castShadow = true; m.receiveShadow = i >= 3; m.frustumCulled = false; this.propMesh.push(m); G.add(m); });
    this.propScale = new Float32Array(pl.props.length).fill(1);
    for (const d of pl.props) { const k = d.k * 3 + d.v, f = anyTangent(d.p).applyAxisAngle(d.p, d.rot), mt = stand(d.p, f, R + pl.height(d.p) - 0.08, d.s, new T.Matrix4()); const i = used[k]++; this.propMesh[k].setMatrixAt(i, mt); this.propSlot.push({ m: this.propMesh[k], i, mat: mt }); }
    const rr = rng(pl.seed + 77);
    for (const [g, n] of [[M.tuft(c), 2600], [M.flower(c), 620]] as const) {
      const m = new T.InstancedMesh(keep(g), this.mats.sway, n); let i = 0, guard = 0;
      while (i < n && guard++ < n * 8) { const u = unit(rr), h = pl.height(u); if (h < WATER + 0.3 || noise(u.x * 6, u.y * 6, u.z * 6, pl.seed + 21) < -0.1) continue; m.setMatrixAt(i++, stand(u, anyTangent(u).applyAxisAngle(u, rr() * 6.28), R + h - 0.04, 0.75 + rr() * 0.8)); }
      m.count = i; m.frustumCulled = false; m.receiveShadow = true; G.add(m);
    }
    this.clouds = new T.InstancedMesh(keep(M.cloud()), this.mats.sunlit(new T.MeshLambertMaterial({ color: 0xffffff, flatShading: true, transparent: true, opacity: 0.88 })), 26); this.clouds.frustumCulled = false; G.add(this.clouds);
    this.cloudData = Array.from({ length: 26 }, () => ({ p: unit(rr), a: unit(rr), s: 1 + rr() * 1.5 }));
    const mk = (g: T.BufferGeometry, n: number) => { const m = new T.InstancedMesh(keep(g), this.mats.lit, n); m.frustumCulled = false; m.castShadow = true; m.count = 0; m.setColorAt(0, col.set(0xffffff)); this.scene.add(m); return m; };
    this.enemyMesh = M.enemyModels().map((g) => mk(g, 160)); this.models = M.structModels(c); this.base = this.models.map((s) => mk(s.base, 150)); this.head = this.models.map((s) => s.head ? mk(s.head, 150) : null); this.headY = this.models.map((s) => s.headY);
    const rm = M.relayModel(c); keep(rm.pad); keep(rm.dish); keep(rm.orb);
    const postGeo = keep(M.join(M.part(M.cyl(0.05, 0.09, 0.55, 5), 0x2a3145, [0, 0.27, 0]), M.part(M.oct(0.14), c.gem, [0, 0.66, 0], [0, 0, 0], 1, 1))), postMat = this.mats.lit;
    for (const rp of pl.relays) {
      const g = new T.Group(), pad = new T.Mesh(rm.pad, this.mats.lit), dish = new T.Mesh(rm.dish, this.mats.lit), orb = new T.Mesh(rm.orb, new T.MeshBasicMaterial({ color: 0x334 }));
      pad.castShadow = dish.castShadow = true; pad.receiveShadow = true; dish.position.y = 5.3; orb.position.y = 5.9;
      const beam = new T.Mesh(new T.CylinderGeometry(0.1, 0.2, 60, 8, 1, true).translate(0, 36, 0), new T.MeshBasicMaterial({ color: c.gem, transparent: true, opacity: 0.28, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      // A ring of little lights marks how far this relay's power reaches.
      const zone = new T.InstancedMesh(postGeo, postMat, 44), inv = stand(rp, anyTangent(rp), R + 0.4 - 0.1, 1, new T.Matrix4()).invert();
      for (let i = 0; i < 44; i++) { const d = anyTangent(rp).applyAxisAngle(rp, (i / 44) * Math.PI * 2), q = rp.clone(); glide(q, d, POWER); q.normalize(); zone.setMatrixAt(i, stand(q, tangent(q, d), R + pl.ground(q), 1, new T.Matrix4()).premultiply(inv)); } zone.frustumCulled = false;
      g.add(pad, dish, orb, beam, zone); stand(rp, anyTangent(rp), R + 0.3, 1, g.matrix); g.matrixAutoUpdate = false; G.add(g); this.relays.push({ g, dish, orb, beam, zone });
    }
    const u = this.sky.uniforms; u.z.value.set(c.zenith); u.h.value.set(c.horizon); u.nz.value.set(c.night); u.nh.value.set(c.nightHorizon);
    this.fx = []; this.beamList = [];
  }

  burst(p: T.Vector3, n: number, color: number, o: { v?: number; up?: number; size?: number; life?: number; h?: number; grav?: number } = {}) {
    if (this.quality === 'low') n = Math.ceil(n / 2);
    const base = v1.copy(p).multiplyScalar(R + this.planet.ground(p) + (o.h ?? 0.6)).clone();
    for (let i = 0; i < n && this.fx.length < 690; i++) {
      const v = new T.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar((o.v ?? 6) * 1.6).addScaledVector(p, (o.up ?? 4) * (0.4 + Math.random())), life = (o.life ?? 0.6) * (0.6 + Math.random() * 0.8);
      this.fx.push({ p: base.clone(), v, life, max: life, size: (o.size ?? 0.35) * (0.5 + Math.random()), c: new T.Color(color).offsetHSL(0, 0, (Math.random() - 0.5) * 0.12), grav: o.grav ?? 16 });
    }
  }
  ring(p: T.Vector3, r: number, color: number, t = 0.5) {
    const mesh = new T.Mesh(new T.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color, transparent: true, depthWrite: false, depthTest: false, side: T.DoubleSide, blending: T.AdditiveBlending })); mesh.matrixAutoUpdate = false; this.scene.add(mesh); this.rings.push({ p: p.clone(), t, max: t, r, mesh });
  }
  beam(a: T.Vector3, b: T.Vector3, ha: number, hb: number, color: number, t = 0.16) {
    if (this.beamList.length < 78) this.beamList.push({ a: a.clone().multiplyScalar(R + this.planet.ground(a) + ha), b: b.clone().multiplyScalar(R + this.planet.ground(b) + hb), t, c: new T.Color(color) });
  }
  bump(n: number) { if (!this.reduced) this.shake = Math.min(1, this.shake + n); }

  on(e: Ev, self: string, me: T.Vector3) {
    const c = this.planet.pal, near = e.p ? dist(e.p, me) : 0;
    switch (e.e) {
      case 'shot': if (e.id === self) this.recoil = 1; break;
      case 'hit': this.burst(e.p!, e.k === 1 ? 7 : 3, e.k === 1 ? 0xffe27a : 0xff6fa5, { v: 5, size: 0.2, life: 0.3 }); break;
      case 'die': this.burst(e.p!, e.k === 5 ? 80 : e.k === 4 ? 30 : 12, 0x2a1836, { v: 8, size: 0.5 }); this.burst(e.p!, e.k === 5 ? 60 : 7, 0xff2f7d, { v: 9, size: 0.3 }); if (e.k === 5) { this.bump(1); this.ring(e.p!, 12, 0xff2f7d, 1); } break;
      case 'boom': this.burst(e.p!, 18, 0xffa03a, { v: 10, size: 0.5, life: 0.5 }); this.burst(e.p!, 8, 0x4a4050, { v: 5, size: 0.8, life: 0.9, grav: 2 }); this.ring(e.p!, e.n! * 1.2, 0xffb85a, 0.35); if (near < 15) this.bump(0.22); break;
      case 'chop': this.propShake.set(e.n!, 0.25); this.burst(e.p!, 4, [c.leafA, c.rock, c.gem][e.k!], { size: 0.25, h: 1 }); break;
      case 'fell': this.burst(e.p!, 20, [c.leafA, c.rock, c.gem][e.k!], { size: 0.45, h: 1.2, v: 8 }); break;
      case 'build': this.burst(e.p!, 14, c.sand, { v: 6, up: 2, size: 0.4, h: 0.2, grav: 6 }); this.ring(e.p!, 2.2, 0xffffff, 0.3); break;
      case 'up': this.burst(e.p!, 18, 0xffe27a, { up: 9, v: 3, size: 0.25, life: 0.9 }); this.ring(e.p!, 2.6, 0xffe27a, 0.5); break;
      case 'crumble': this.burst(e.p!, 22, c.rock, { v: 7, size: 0.5 }); if (near < 14) this.bump(0.12); break;
      case 'zap': this.beam(e.p!, e.q!, e.k === 1 ? 5.4 : 1.8, 0.8, e.k === 1 ? c.gem : 0xb79bff); this.burst(e.q!, 3, 0xc9b5ff, { size: 0.18, life: 0.25 }); break;
      case 'heal': this.ring(e.p!, 4, 0x7dffb0, 0.7); break;
      case 'lit': this.burst(e.p!, 90, c.gem, { v: 7, up: 16, size: 0.4, life: 1.6, h: 5 }); this.ring(e.p!, POWER, c.gem, 1.4); this.bump(0.5); break;
      case 'dark': this.burst(e.p!, 70, 0x2a1836, { v: 11, size: 0.8, life: 1.2, h: 3 }); this.bump(0.8); break;
      case 'star': this.burst(e.p!, 26, 0xffe27a, { up: 10, size: 0.28, life: 0.9 }); break;
      case 'hurt': if (e.id === self) this.bump(0.25); this.burst(e.p!, 4, 0xff5a5a, { size: 0.2 }); break;
      case 'down': this.burst(e.p!, 40, 0xffffff, { v: 8, size: 0.35, life: 1 }); break;
      case 'respawn': this.ring(e.p!, 3, 0xffffff, 0.6); break;
      case 'echo': this.ring(e.p!, 5, 0xb79bff, 0.9); this.burst(e.p!, 30, 0xb79bff, { v: 8 }); break;
      case 'ping': this.ring(e.p!, 4, 0xffffff, 1); this.beam(e.p!, e.p!.clone(), 0, 14, 0xffffff, 1.2); break;
    }
  }

  /** Where the mouse points on the planet, as a unit vector. */
  aim(nx: number, ny: number, around: T.Vector3, out: T.Vector3) {
    const o = this.cam.position, d = v1.set(nx, ny, 0.5).unproject(this.cam).sub(o).normalize(), rad = R + this.planet.ground(around) + 0.5;
    const b = o.dot(d), c = o.lengthSq() - rad * rad, D = b * b - c;
    out.copy(o).addScaledVector(d, D >= 0 ? -b - Math.sqrt(D) : -b).normalize(); return out;
  }
  setGhost(k: number, p: T.Vector3 | null, f?: T.Vector3, ok = true, range = 0) {
    this.ghost.visible = !!p; this.ghostRing.visible = !!p && range > 0; if (!p || !f) return;
    if (this.ghostK !== k) { const m = this.models[k]; this.ghost.geometry = m.head ? M.join(m.base, m.head.clone().translate(0, m.headY, 0)) : m.base; this.ghostK = k; }
    const h = R + this.planet.ground(p); stand(p, f, h, 1.02, this.ghost.matrix); (this.ghost.material as T.MeshBasicMaterial).color.set(ok ? 0x8dffc0 : 0xff5a6a);
    if (range) { const a = range / R; stand(p, f, Math.cos(a) * (R + 0.6), Math.sin(a) * (R + 0.6), this.ghostRing.matrix); }
  }

  /** Title screen: the planet turning in space. */
  orbit(t: number, dt: number) {
    const a = t * 0.07; this.cam.position.set(Math.sin(a) * 96, 34, Math.cos(a) * 96); const side = innerWidth > 900 ? 24 : 0;
    this.cam.up.set(0, 1, 0); this.cam.lookAt(0, 0, 0); this.cam.translateX(-side); this.camPos.copy(this.cam.position);
    this.cursor.visible = false; this.setGhost(0, null); this.nightMix += (0.88 - this.nightMix) * Math.min(1, dt * 3);
    const b = a + 1.75 + Math.sin(t * 0.11) * 0.3; this.sunV.set(Math.sin(b), 0.22, Math.cos(b)).normalize(); this.lightUp(new T.Vector3(0, 0, 0), t, 0, new T.Vector3(0, 1, 0)); this.sun.castShadow = false; this.lamp.intensity = 0;
    if (this.atmo) this.atmo.uniforms.k.value = 1.15;
  }
  private lightUp(focus: T.Vector3, t: number, aurora: number, up: T.Vector3) {
    const c = this.planet.pal; this.mats.uSun.value.copy(this.sunV); this.sun.target.position.copy(focus); this.sun.position.copy(focus).addScaledVector(this.sunV, 60); this.sun.target.updateMatrixWorld();
    const low = 1 - Math.min(1, Math.abs(up.dot(this.sunV)) * 2.2); this.sun.color.set(c.sun).lerp(col.set(0xff9a5c), low * 0.65); this.sun.intensity = 3.2; this.moon.position.copy(this.sunV).multiplyScalar(-60);
    this.hemi.position.copy(up); this.hemi.color.set(c.horizon); this.hemi.groundColor.set(c.low); this.hemi.intensity = 1.5;
    const u = this.sky.uniforms; u.uUp.value.copy(up); u.uN.value = this.nightMix; u.uT.value = t; u.uA.value += ((aurora > 0 ? 1 : 0) - u.uA.value) * 0.03; u.uSun.value.copy(this.sunV); if (this.atmo) this.atmo.uniforms.k.value = 0.8; this.mats.uTime.value = t;
  }

  draw(sim: Sim, self: string, dt: number, t: number, live: boolean) {
    const pl = this.planet, me = sim.players.get(self);
    if (live && me) {
      tangent(me.p, this.camF); if (this.sunV.dot(sim.sun) < 0.9) this.sunV.copy(sim.sun); else this.sunV.lerp(sim.sun, Math.min(1, dt * 6)).normalize();
      this.nightMix = 1 - T.MathUtils.smoothstep(me.p.dot(this.sunV), -0.24, 0.2); this.lightUp(v2.copy(me.p).multiplyScalar(R).clone(), t, sim.aurora, me.p); this.sun.castShadow = this.quality !== 'low' && this.nightMix < 0.97;
      const h = R + pl.ground(me.p), z = this.zoom; v1.copy(me.p).multiplyScalar(h + 12.2 * z).addScaledVector(this.camF, -11 * z); const snap = this.camPos.distanceTo(v1) > 40 ? 1 : Math.min(1, dt * 9); this.camPos.lerp(v1, snap);
      this.look.lerp(v2.copy(me.p).multiplyScalar(h + 0.9).addScaledVector(this.camF, 3.2), snap); this.cam.position.copy(this.camPos); this.cam.up.copy(me.p);
      this.shake = Math.max(0, this.shake - dt * 2.2); if (this.shake > 0) { const s = this.shake * this.shake * 0.9; this.cam.position.x += Math.sin(t * 71) * s; this.cam.position.y += Math.sin(t * 83 + 1) * s; this.cam.position.z += Math.sin(t * 67 + 2) * s; }
      this.cam.lookAt(this.look); this.lamp.position.copy(me.p).multiplyScalar(h + 3); this.lamp.intensity = this.nightMix * 42;
      this.cursor.visible = me.dead <= 0; const pr = sim.propAt(me), cp = pr >= 0 ? pl.props[pr].p : me.aim; stand(cp, this.camF, R + pl.ground(cp) + 0.15, pr >= 0 ? 2.1 : 1, this.cursor.matrix); (this.cursor.material as T.MeshBasicMaterial).color.set(pr >= 0 ? [0xb8ff9a, 0xdfe8f5, pl.pal.gem][pl.props[pr].k] : 0xffffff);
    }
    // props: only touch matrices that change
    sim.props.forEach((q, i) => {
      const want = q.t > 0 ? 0 : 1, s = this.propScale[i], sh = this.propShake.get(i) || 0; if (s === want && !sh) return;
      const ns = this.propScale[i] = Math.abs(want - s) < 0.02 ? want : s + (want - s) * Math.min(1, dt * (want ? 4 : 14)), sl = this.propSlot[i]; m4.copy(sl.mat); const k = ns * (1 + Math.sin(sh * 50) * sh * 0.4); m4.scale(v1.set(k, ns, k)); sl.m.setMatrixAt(sl.i, m4); sl.m.instanceMatrix.needsUpdate = true; sh > 0 && dt > 0 ? this.propShake.set(i, sh - dt) : 0; if (sh - dt <= 0) this.propShake.delete(i);
    });
    const n = this.enemyMesh.map(() => 0); let nb = 0;
    const bar = (p: T.Vector3, h: number, f: number) => { if (nb >= 260) return; v1.copy(p).multiplyScalar(R + pl.ground(p) + h); m4.makeTranslation(v1.x, v1.y, v1.z); this.bars.setMatrixAt(nb, m4); this.barFill.setX(nb++, f); };
    for (const e of sim.enemies) {
      const k = e.k, m = this.enemyMesh[k], i = n[k]++; if (i >= 160) continue; const ph = t * (k === 1 ? 16 : k > 3 ? 5 : 9) + e.id * 1.7, hop = k === 5 ? 0.3 + Math.sin(t * 2) * 0.2 : Math.abs(Math.sin(ph)) * 0.24, sq = 1 + Math.sin(ph * 2) * 0.07, s = e.echo ? 1.45 : 1;
      stand(e.p, e.f, R + pl.ground(e.p) + hop, s / Math.sqrt(sq), m4, s * sq); m.setMatrixAt(i, m4); col.setScalar(1 + e.flash * 5); if (e.slow > 0) col.multiply(v2c(1.2, 1.1, 2.4)); if (e.echo) col.multiply(v2c(3, 2, 5)); m.setColorAt(i, col);
      if (e.hp < e.max - 0.5) bar(e.p, [1.5, 1.2, 1.8, 2.1, 3.2, 5.2][k] * s, -Math.max(0.02, e.hp / e.max));
    }
    this.enemyMesh.forEach((m, k) => flush(m, Math.min(160, n[k])));
    const bn = this.base.map(() => 0);
    for (const s of sim.structs) {
      const i = bn[s.k]++; if (i >= 150) continue; const h = R + pl.ground(s.p), sc = 1 + (s.lvl - 1) * 0.14; stand(s.p, s.f, h - 0.05, sc, m4); this.base[s.k].setMatrixAt(i, m4); col.setScalar(1 + s.flash * 1.6); if (s.lvl > 1) col.multiply(s.lvl === 2 ? v2c(1.12, 1.1, 0.95) : v2c(1.45, 1.25, 0.75)); this.base[s.k].setColorAt(i, col);
      const hd = this.head[s.k]; if (hd) { const f = s.k === 5 ? v2.copy(s.f).applyAxisAngle(s.p, t * 5) : s.f, bob = s.k === 5 ? Math.sin(t * 2 + s.id) * 0.18 : 0; stand(s.p, f, h + (this.headY[s.k] + bob) * sc, sc, m4); hd.setMatrixAt(i, m4); hd.setColorAt(i, col); }
      if (s.hp < s.max - 0.5) bar(s.p, 2.1 * sc, Math.max(0.02, s.hp / s.max));
    }
    this.base.forEach((m, k) => { flush(m, bn[k]); const h = this.head[k]; if (h) flush(h, bn[k]); });
    for (const p of sim.players.values()) {
      let s = this.suits.get(p.id); if (!s) { s = new M.Suit(p.hue, this.mats); s.root.matrixAutoUpdate = false; this.suits.set(p.id, s); this.scene.add(s.root); }
      s.root.visible = p.dead <= 0 && live; s.animate(dt, p.moving, p.id === self ? this.recoil : 0); stand(p.p, p.f, R + pl.ground(p.p), 1, s.root.matrix); s.root.matrixWorldNeedsUpdate = true; if (p.id !== self && p.dead <= 0) bar(p.p, 2.5, p.hp / sim.maxHp(p));
    }
    for (const [id, s] of this.suits) if (!sim.players.has(id)) { this.scene.remove(s.root); this.suits.delete(id); }
    this.recoil = Math.max(0, this.recoil - dt * 9);
    sim.relays.forEach((r, i) => {
      const v = this.relays[i], on = r.lit, c = v.orb.material as T.MeshBasicMaterial; v.beam.visible = on; v.zone.visible = on && live; v.dish.rotation.y += dt * (on ? 0.9 : 0); v.dish.rotation.x = on ? 0.5 : 1.1; c.color.set(on ? (r.flash > 0 ? 0xff4a6a : pl.pal.gem) : 0x3a3550); v.orb.scale.setScalar(on ? 1 + Math.sin(t * 3 + i) * 0.1 : 0.8);
      if (on && (r.hp < r.max - 1)) bar(r.p, 7.3, r.hp / r.max);
    });
    this.riftMesh.forEach((g, i) => { const f = sim.rifts[i]; g.visible = !!f && live; if (f) { stand(f.p, anyTangent(f.p).applyAxisAngle(f.p, t * (f.open ? 1.4 : 0.2)), R + pl.ground(f.p), f.open ? 1.15 + Math.sin(t * 6) * 0.06 : 0.7, g.matrix); g.matrixWorldNeedsUpdate = true; (g.children[2] as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>).material.opacity = f.open ? 0.32 : 0.07; } });
    this.starMesh.forEach((g, i) => { const s = sim.stars[i]; g.visible = !!s && live; if (s) { stand(s.p, anyTangent(s.p).applyAxisAngle(s.p, t * 2), R + pl.ground(s.p) + 0.9 + s.fall * 38 + Math.sin(t * 3 + i) * 0.15, 1, g.matrix); g.matrixWorldNeedsUpdate = true; } });
    let k = 0;
    for (const b of sim.bullets) { if (k >= 380) break; stand(b.p, b.d, R + pl.ground(b.p) + (b.kind === 2 ? 1.25 : 1), b.kind === 1 ? 1.5 : b.kind === 3 ? 1.7 : 1, m4); this.bullets.setMatrixAt(k, m4); this.bullets.setColorAt(k++, col.set([0x8ff4ff, 0xffe27a, 0xff9ab0, 0x8dff5a][b.kind])); }
    for (const s of sim.shells) { if (k >= 399) break; const f = 1 - s.t / 0.95, p = v2.copy(s.from).lerp(s.p, f).normalize(); stand(p, anyTangent(p), R + pl.ground(p) + 1 + Math.sin(f * Math.PI) * 7, 2, m4); this.bullets.setMatrixAt(k, m4); this.bullets.setColorAt(k++, col.set(0xffc04a)); }
    flush(this.bullets, k);
    k = 0; for (const f of this.fx) { f.life -= dt; v1.copy(f.p).normalize(); f.v.addScaledVector(v1, -f.grav * dt); f.p.addScaledVector(f.v, dt); const gh = R + pl.ground(v1) + 0.05; if (f.p.length() < gh) { f.p.setLength(gh); f.v.multiplyScalar(0.4); } const s = f.size * Math.max(0, f.life / f.max); m4.makeScale(s, s, s).setPosition(f.p); this.parts.setMatrixAt(k, m4); this.parts.setColorAt(k++, f.c); } flush(this.parts, k); this.fx = this.fx.filter((f) => f.life > 0);
    k = 0; for (const b of this.beamList) { b.t -= dt; v1.subVectors(b.b, b.a); const l = v1.length(); if (l > 0.01) { m4.compose(b.a, Q.setFromUnitVectors(UP, v1.multiplyScalar(1 / l)), v2.set(1.4, l, 1.4)); this.beams.setMatrixAt(k, m4); this.beams.setColorAt(k++, b.c); } } flush(this.beams, k); this.beamList = this.beamList.filter((b) => b.t > 0);
    for (const r of this.rings) { r.t -= dt; const f = 1 - Math.max(0, r.t) / r.max, rad = 0.3 + r.r * (1 - (1 - f) * (1 - f)), a = rad / R; stand(r.p, anyTangent(r.p), Math.cos(a) * (R + pl.ground(r.p) + 0.25), Math.sin(a) * (R + 0.6), r.mesh.matrix); r.mesh.matrixWorldNeedsUpdate = true; (r.mesh.material as T.MeshBasicMaterial).opacity = 1 - f; if (r.t <= 0) { this.scene.remove(r.mesh); r.mesh.geometry.dispose(); (r.mesh.material as T.Material).dispose(); } } this.rings = this.rings.filter((r) => r.t > 0);
    this.cloudData.forEach((c, i) => { c.p.applyAxisAngle(c.a, dt * 0.012); stand(c.p, anyTangent(c.p), R + 17 + (i % 4), c.s, m4); this.clouds.setMatrixAt(i, m4); }); this.clouds.instanceMatrix.needsUpdate = true;
    this.bars.visible = live; flush(this.bars, nb); this.barFill.needsUpdate = true;
    this.r.render(this.scene, this.cam);
  }
}
const Q = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), tc = new T.Color(); const v2c = (r: number, g: number, b: number) => tc.setRGB(r, g, b);
function flush(m: T.InstancedMesh, n: number) { m.count = n; m.visible = n > 0; if (n) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
void BUILDS; void ENEMIES;
