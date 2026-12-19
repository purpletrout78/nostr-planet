import '@fontsource-variable/unbounded/wght.css';
import '@fontsource-variable/rubik/wght.css';
import './style.css';
import { Vector3 } from 'three';
import { og } from '@opengamehq/sdk';
import { Planet, R, callsign } from './planet';
import { Act, Ev, Player, Sim, anyTangent, dist, glide, tangent } from './sim';
import { BUILDS, Cost } from './defs';
import { View, Quality } from './view';
import { Hud, $, el } from './ui';
import { Sound } from './audio';
import { Feed, Identity, Pool, npubOf, parseKey, shortNpub } from './nostr';
import { Net, OPEN } from './net';
import { hash } from './rng';

const SAVE = 'nostrplanet.save', OPT = 'nostrplanet.options', BEST = 'nostrplanet.best';
const store = { get: (k: string) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }, set: (k: string, v: unknown) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };
const opt = { quality: 'auto' as Quality | 'auto', volume: 0.8, music: 0.6, muted: false, live: true, ...(store.get(OPT) || {}) }; const saveOpt = () => store.set(OPT, opt);
const canvas = $<HTMLCanvasElement>('#c'), menu = $('#menu'), view = new View(canvas), hud = new Hud(), snd = new Sound(), pool = new Pool();
Object.assign(snd, { volume: opt.volume, music: opt.music, muted: opt.muted });

const id = await Identity.load(), net = new Net(id, pool);
let planet = new Planet(id.pk), sim = new Sim(planet), me: Player = null!, mode: 'title' | 'play' = 'title', paused = false, hostPaused = false, ended = false, t = 0, joining = false;
const hueOf = (pk: string) => (hash('hue' + pk) % 360) / 360, keys = new Set<string>(), mouse = { x: 0, y: 0, down: false, rot: false }, move = new Vector3(), right = new Vector3(), dashV = new Vector3(); let dash = 0, dashCd = 0, quality: Quality = 'high';
const feed = new Feed(pool, (kind, pk) => {
  if (mode !== 'play' || net.role === 'client' || paused) return; sim.feed(kind);
  if (kind === 1 || kind === 6) { if (Math.random() < 0.35) say(kind, pk); } else if (kind === 5) say(5, pk);
});
const say = (kind: number, pk: string) => { const who = pk ? shortNpub(pk) : 'A far voice'; hud.feed(kind === 1 ? `✦ ${who} posted` : kind === 6 ? `✦✦ ${who} reposted` : `✕ ${who} deleted a post`); };
const applyQuality = () => { quality = opt.quality === 'auto' ? quality : opt.quality; view.setQuality(quality); };
// Software renderers and tiny GPUs start low instead of finding out the slow way.
{ const x = view.r.getContext(), i = x.getExtension('WEBGL_debug_renderer_info'), name = i ? String(x.getParameter(i.UNMASKED_RENDERER_WEBGL)) : ''; quality = /swiftshader|llvmpipe|software|basic render/i.test(name) ? 'low' : /intel|mali|adreno|uhd|iris/i.test(name) ? 'medium' : 'high'; }
applyQuality(); view.setPlanet(planet); snd.root = 196 * 2 ** ((planet.seed % 7) / 12);

function load(p: Planet) { planet = p; view.setPlanet(p); snd.root = 196 * 2 ** ((p.seed % 7) / 12); sim = new Sim(p); }
function begin(s: Sim) {
  sim = s; me = sim.players.get(net.self) || sim.addPlayer(net.self, callsign(id.pk), hueOf(id.pk)); mode = 'play'; paused = ended = false; hud.reset(); closeMenu(); $('#hud').hidden = false; canvas.classList.add('play'); canvas.focus(); view.camF.copy(anyTangent(me.p)); snd.start(); snd.play(true); keys.clear(); mouse.down = false; hud.build = -1; if (opt.live && net.role !== 'client') { pool.start(); feed.start(); }
}
function fresh() { store.set(SAVE, null); begin(new Sim(planet)); hud.banner(planet.name, planet.trait.name + '. ' + planet.trait.desc + '.', 'good'); }
function resume() { const s = store.get(SAVE); if (!s) return; try { if (planet.key !== s.key) load(new Planet(s.key)); const n = new Sim(planet); n.load(s); const p = n.addPlayer(net.self, callsign(id.pk), hueOf(id.pk)), was = s.pl.find((q: any) => q.id.startsWith(id.pk)) || s.pl[0]; if (was) { p.perks = was.perks; for (let i = 0; i < was.owed; i++) n.owe(p); p.hp = n.maxHp(p); } begin(n); hud.banner('Welcome back', `Day ${n.night + 1} on ${planet.name}`, 'good'); } catch (e) { console.warn('save unreadable', e); store.set(SAVE, null); title(); } }
function quit() { if (net.role !== 'client' && !sim.over && sim.night > 0 && !sim.dark) store.set(SAVE, sim.save()); net.close(); mode = 'title'; $('#hud').hidden = true; canvas.classList.remove('play'); snd.play(false); sim = new Sim(planet); title(); }

// ---- menus ----
const btn = (s: string, f: () => void, cls = '') => { const b = el('button', 'btn ' + cls, s) as HTMLButtonElement; b.onclick = () => { snd.start(); snd.fx('ui'); f(); }; return b; };
function open(mid: boolean, ...kids: (Node | string)[]) { const c = el('div', 'card'); c.append(...kids); menu.className = mid ? 'on mid' : 'on'; menu.replaceChildren(c); mouse.down = false; keys.clear(); }
function closeMenu() { menu.className = ''; menu.replaceChildren(); paused = false; canvas.focus(); }
const btns = (...b: Node[]) => { const d = el('div', 'btns'); d.append(...b); return d; }, p = (s: string, c = '') => el('p', c, s), h2 = (s: string) => el('h2', '', s);
/** Inside OpenGame's frame links go through its own dialog; standalone, the browser opens them. */
function outLink(text: string, url: string, label = '') { const a = el('a', '', text) as HTMLAnchorElement; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; if (label) { a.title = label; a.setAttribute('aria-label', label); } a.onclick = (e) => { if (window.parent !== window) { e.preventDefault(); void og.openLink(url).catch(() => {}); } }; return a; }
const nostrLink = () => outLink('nostr.org', 'https://nostr.org/');
/** Copies the full public key. If the frame blocks the clipboard, it shows the whole key to select instead. */
function keyChip(pk: string) { const short = shortNpub(pk), full = npubOf(pk), b = el('button', 'key', short) as HTMLButtonElement; b.title = 'Copy public key'; b.setAttribute('aria-label', `Copy public key ${short}`); b.onclick = () => { const shown = () => { const t = el('span', 'key full', full); b.replaceWith(t); getSelection()?.selectAllChildren(t); }; if (!navigator.clipboard) return shown(); navigator.clipboard.writeText(full).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = short; }, 1200); }, shown); }; return b; }
function title() {
  const what = p('Nostr is an open social network, like a public message board that no company owns. Learn more at ', 'what'); what.append(nostrLink(), '.');
  const w = el('div', 'world'), mine = planet.key === id.pk, s = store.get(SAVE), best = store.get(BEST); const from = el('small', '', mine ? 'Grown from your key ' : 'Grown from '); from.append(keyChip(planet.key)); w.append(el('b', '', planet.name), from, `${planet.trait.name}: ${planet.trait.desc.toLowerCase()}`); if (best) w.append(el('small', '', `Your best: night ${best.night}, ${best.score.toLocaleString('en')} points`));
  open(false, el('h1', '', 'Nostr Planet'), el('p', 'lead', 'Every key on Nostr grows its own planet. Build in the sunlight, light the relays, and hold back the Static on the dark side.'), what, w, btns(btn(mine ? 'Land here' : 'Land on this planet', fresh, 'go'), ...(s ? [btn(`Continue day ${s.n + 1}`, resume)] : []), btn('Play together', coop), btn('Find another planet', visit)), el('div'), btns(btn('What is Nostr?', about, 'link'), btn('How to play', () => help(title), 'link'), btn('Settings', () => settings(title), 'link'), ...(mine ? [] : [btn('Back to my planet', () => { load(new Planet(id.pk)); title(); }, 'link')])), p('This game connects to public Nostr servers, which can see your IP address. In co-op, the people you play with can see it too.', 'note'));
}
function about() {
  const k = el('div', 'facts'); for (const [a, b] of [['A social network', 'People post short messages, like and repost. Anyone can run a server for it, so no single company controls it.'], ['A key is an account name', 'Instead of signing up, each person has a public key: a long, unique name that starts with npub. This game makes one for you, and you never have to log in.'], ['What the game does with it', 'Each public key grows a different planet. Posts made around the world right now fall as stars, and likes build an aurora. Nostr also helps friends’ browsers find each other for co-op.']]) { const d = el('div'); d.append(el('b', '', a), el('span', '', b)); k.append(d); }
  const more = p('Learn more at '); more.append(nostrLink(), '.');
  open(true, h2('What is Nostr?'), k, more, btns(btn('Got it', title, 'go')));
}
function visit(err = '') {
  const i = el('input') as HTMLInputElement; i.placeholder = 'npub1…'; i.setAttribute('aria-label', 'Public key to visit'); const r = el('div', 'row'), go = (k: string) => { load(new Planet(k)); title(); };
  const look = () => { const k = parseKey(i.value); k ? go(k) : visit('That is not a public key. It should start with npub1.'); }; i.onkeydown = (e) => { if (e.key === 'Enter') look(); }; r.append(i, btn('Visit', look));
  if (opt.live) { pool.start(); feed.start(); }
  open(true, h2('Find another planet'), p('Paste anyone’s public key to land on their planet, or let the network pick a stranger who is posting right now.'), ...(err ? [p(err, 'err')] : []), r, btns(btn('Surprise me', () => { const s = feed.strangers; go(s.length ? s[Math.floor(Math.random() * s.length)] : [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')); }, 'go'), btn('Back', title)));
}
function coop(err = '') {
  const i = el('input') as HTMLInputElement; i.placeholder = 'Friend’s code'; i.maxLength = 9; i.setAttribute('aria-label', 'Friend’s code'); const r = el('div', 'row'); const j = () => { const c = i.value.trim().toUpperCase(); if (/^[A-Z0-9]{4,9}$/.test(c)) join(c); else coop('Codes are six letters and numbers.'); }; i.onkeydown = (e) => { if (e.key === 'Enter') j(); }; r.append(i, btn('Join', j));
  open(true, h2('Play together'), p('Up to four players share one planet. Nostr relays introduce you, then your browsers talk directly, so people you play with can see your IP address.'), ...(err ? [p(err, 'err')] : []), btns(btn('Host for friends', () => hostGame(false), 'go'), btn('Host for anyone', () => hostGame(true)), btn('Join any open planet', () => join(OPEN))), r, btns(btn('Back', title)));
}
function hostGame(isOpen: boolean) { if (mode !== 'play') { begin(new Sim(planet)); } net.host(isOpen); invite(); }
function invite() { const link = (() => { try { return og.invite.link(net.code); } catch { return null; } })(), b = btn(link ? 'Copy invite link' : 'Copy code', () => { navigator.clipboard?.writeText(link || net.code).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Select the code to copy it'; }); }); open(true, h2('Your planet is open'), p(net.isOpen ? 'Anyone can drop in. Friends can use this code:' : 'Friends choose Play together and enter this code:'), el('div', 'code', net.code), p('They can arrive at any time, even in the middle of a night.'), btns(btn('Start playing', closeMenu, 'go'), b)); }
function join(code: string) { joining = true; net.join(code); open(true, h2('Looking for the planet…'), p(code === OPEN ? 'Asking Nostr for open planets. This takes up to 30 seconds.' : `Knocking with code ${code}. This takes up to 30 seconds.`), btns(btn('Cancel', () => { joining = false; net.close(); coop(); }))); }
function help(back: () => void) {
  const k = el('div', 'keys'); for (const [a, b] of [['WASD', 'Walk around the planet'], ['Mouse', 'Aim. Hold left click to shoot and to gather'], ['Space', 'Dash'], ['1 – 6', 'Choose a building, click to place, right click to cancel'], ['F', 'Light a relay or upgrade a building'], ['X', 'Salvage a building'], ['Q  E', 'Turn the view (or drag with right mouse)'], ['N', 'Speed the sun to sunset for bonus shards'], ['G', 'Ping a spot for your team'], ['Esc', 'Pause']]) { const d = el('div'); d.append(el('kbd', '', a)); k.append(d, el('div', '', b)); }
  open(true, h2('How to play'), p('Your planet turns, and half of it is always in the dark. Static gathers there, and when night reaches one of your relays it attacks. If the home relay falls, the planet goes silent. Light all six and survive one more home night to win.'), k, p('Sunlight heals you and weakens Static. The map shows where the sun is, and you can walk fast enough to follow it.'), p('Real activity on Nostr shapes the world: posts fall as stars you can collect, likes build an aurora that heals and speeds you up, and deleted posts return as hostile echoes.'), btns(btn('Got it', back, 'go')));
}
function settings(back: () => void) {
  const s = el('div', 'set'), range = (n: string, k: 'volume' | 'music') => { const i = el('input') as HTMLInputElement; i.type = 'range'; i.min = '0'; i.max = '1'; i.step = '0.05'; i.value = String(opt[k]); i.setAttribute('aria-label', n); i.oninput = () => { opt[k] = snd[k] = +i.value; snd.level(); saveOpt(); }; s.append(el('span', '', n), i); }; range('Volume', 'volume'); range('Music', 'music');
  const seg = (n: string, o: [string, unknown][], cur: () => unknown, set: (x: any) => void) => { const g = el('div', 'seg'); o.forEach(([l, x]) => { const b = el('button', x === cur() ? 'on' : '', l); b.onclick = () => { set(x); saveOpt(); [...g.children].forEach((c, i) => c.classList.toggle('on', o[i][1] === cur())); }; g.append(b); }); s.append(el('span', '', n), g); };
  seg('Graphics', [['Auto', 'auto'], ['Low', 'low'], ['Med', 'medium'], ['High', 'high']], () => opt.quality, (x) => { opt.quality = x; applyQuality(); }); seg('Live Nostr activity', [['On', true], ['Off', false]], () => opt.live, (x) => { opt.live = x; if (x) { pool.start(); feed.start(); } else { feed.stop(); if (net.role === 'solo') pool.stop(); } });
  open(true, h2('Settings'), s, p('Live activity connects to public Nostr relays, which see your IP address like any website does.'), btns(btn('Done', back, 'go'), btn('Back up my key', () => backup(back))));
}
function backup(back: () => void) { const box = el('div', 'sec', id.npub), b = btn('Reveal secret key', () => { box.textContent = id.nsec(); b.remove(); }); open(true, h2('Your key'), p('This browser made a Nostr key for you. The public part, below, is your planet’s address and safe to share.'), box, el('br'), p(id.stored ? 'The secret part stays encrypted in this browser. Save it somewhere private if you want to use this identity in other Nostr apps. Never share it.' : 'This browser would not store the key, so you will get a new planet next time. Save the secret part if you want to keep this one.'), btns(btn('Done', () => settings(back), 'go'), b)); }
function pause() { if (mode !== 'play' || ended) return; paused = net.role === 'solo'; const back = () => { pause(); }; open(true, h2(paused ? 'Paused' : 'Menu'), p(`${planet.name}, day ${sim.night + 1}. ${net.role === 'client' ? 'You are visiting.' : 'Progress saves every dawn.'}`), btns(btn('Keep playing', closeMenu, 'go'), ...(net.role === 'solo' ? [btn('Invite friends', () => hostGame(false))] : net.role === 'host' ? [btn('Show code', invite)] : []), btn('How to play', () => help(back)), btn('Settings', () => settings(back)), btn('Leave planet', quit))); }
function finish(won: boolean) {
  ended = true; const best = store.get(BEST); if (!best || sim.score > best.score) store.set(BEST, { night: sim.night, score: sim.score }); if (!won && net.role !== 'client') store.set(SAVE, null); if (net.role !== 'client') void og.leaderboard('signal').submit(Math.round(sim.score)).catch(() => {});
  const st = el('div', 'stats'); for (const [a, b] of [[sim.night, 'nights'], [sim.lit, 'relays lit'], [sim.kills, 'Static cleared'], [sim.score.toLocaleString('en'), 'points']]) { const d = el('div'); d.append(el('b', '', String(a)), String(b)); st.append(d); }
  const share = btn('Post to Nostr', () => sharePost(won, () => finish(won))); const go = () => { closeMenu(); ended = false; };
  open(true, h2(won ? `${planet.name} is on the air` : 'The signal went dark'), p(won ? 'All six relays are broadcasting and the Static has broken. The nights keep coming if you want to see how far it goes.' : net.role === 'client' ? 'The home relay fell. The host can start again.' : 'The home relay fell. Light relays early for upgrades, but only as many as you can guard.'), st, btns(...(won ? [btn('Keep going', go, 'go')] : net.role === 'client' ? [] : [btn('Try again', () => { if (net.role === 'host') { const old = [...sim.players.values()]; const n = new Sim(planet); for (const q of old) if (q.id !== net.self) n.addPlayer(q.id, q.name, q.hue); begin(n); for (const q of old) if (q.id !== net.self) hello(q.id); } else fresh(); }, 'go')]), btn('Leave planet', quit), share));
}
function sharePost(won: boolean, back: () => void) { const text = `${won ? 'I put' : 'I defended'} planet ${planet.name} ${won ? 'on the air' : `for ${sim.night} nights`} in NostrPlanet, with ${sim.score.toLocaleString('en')} points. It grew from nostr:${npubOf(planet.key)}`; open(true, h2('Post this publicly?'), el('div', 'sec', text), el('br'), p('This publishes a normal Nostr note, signed with the key this game made for you. It cannot be reliably deleted.'), btns(btn('Post it', () => { pool.start(); pool.publish(id.sign(1, text, [['t', 'nostrplanet'], ['p', planet.key]])); back(); hud.toast('Posted to Nostr'); }, 'go'), btn('Cancel', back))); }


// ---- co-op ----
const okAct = (a: any): a is Act => a && typeof a === 'object' && typeof a.a === 'string' && ['k', 'i', 'id'].every((k) => a[k] === undefined || (Number.isInteger(a[k]) && a[k] >= 0));
const hello = (to: string) => net.send({ t: 'hello', save: sim.save() }, to);
net.onJoin = (pid, pk) => { const pl = sim.addPlayer(pid, callsign(pk), hueOf(pk)); if (sim.night > 0) for (let i = 0; i < Math.min(4, Math.ceil(sim.night / 2)); i++) sim.owe(pl); hello(pid); hud.toast(`${pl.name} landed`); snd.fx('star'); };
net.onLeave = (pid) => { const q = sim.players.get(pid); if (q) hud.toast(`${q.name} left`); sim.removePlayer(pid); };
net.onMsg = (pid, m) => {
  if (net.role === 'host') {
    const q = sim.players.get(pid); if (!q || !m) return;
    if (m.t === 'p' && Array.isArray(m.p) && [...m.p, ...m.f, ...m.a].every(Number.isFinite) && m.p.length === 3 && m.f.length === 3 && m.a.length === 3) { if (q.dead <= 0) { const n = new Vector3(...(m.p as [number, number, number])).normalize(); if (dist(n, q.p) < 12) q.p.copy(n); } q.f.set(...(m.f as [number, number, number])); tangent(q.p, q.f); q.aim.set(...(m.a as [number, number, number])).normalize(); q.fire = !!m.s; q.moving = Math.min(2, Math.max(0, +m.m || 0)); }
    else if (m.t === 'a' && okAct(m.a)) { const why = sim.act(pid, m.a); if (why) net.send({ t: 'no', s: why }, pid); }
  } else if (m.t === 'hello') {
    if (typeof m.save?.key !== 'string' || !/^[0-9a-f]{64}$/.test(m.save.key)) return; joining = false; if (planet.key !== m.save.key) load(new Planet(m.save.key)); const s = new Sim(planet, true); s.load(m.save); begin(s); hud.banner(planet.name, 'You have landed', 'good');
  } else if (m.t === 's' && sim.ghost) { hostLive = !!m.l; const was = sim.over, wasWon = sim.won; for (const e of sim.apply(m.d, net.self)) on(e); me = sim.players.get(net.self) || me; for (const q of sim.players.values()) q.name = callsign(q.id.slice(0, 64)); if (sim.over && !was) finish(false); else if (sim.won && !wasWon) finish(true); }
  else if (m.t === 'no') { hud.toast(String(m.s).slice(0, 60)); snd.fx('no'); }
};
net.onLost = () => { if (mode !== 'play' || ended) { if (mode === 'play') quit(); return; } const s = sim.save(), n = new Sim(planet); n.load(s); for (const q of n.props) if (q.t > 0) q.t = 30 + Math.random() * 60; const q = n.addPlayer(net.self, me.name, me.hue); q.perks = me.perks; q.p.copy(me.p); q.hp = Math.max(20, me.hp); begin(n); hud.banner('The host left', 'The planet is yours now. Carry on.', ''); };
net.onFail = (w) => { joining = false; coop(w); };
const act = (a: Act) => { if (net.role === 'client') { net.send({ t: 'a', a }); return; } const why = sim.act(net.self, a); if (why) { hud.toast(why); snd.fx('no'); } };
hud.onPerk = (i) => act({ a: 'perk', i }); hud.onBuild = (k) => { hud.build = hud.build === k ? -1 : k; snd.fx('ui'); };

// ---- events to light and sound ----
function on(e: Ev) {
  view.on(e, net.self, me.p); const near = e.p ? Math.max(0, 1 - dist(e.p, me.p) / 34) : 1, mine = e.id === net.self;
  switch (e.e) {
    case 'shot': snd.fx(e.k === 3 ? 'spit' : e.k === 2 ? 'shot2' : 'shot', near); break; case 'hit': case 'die': case 'boom': case 'lob': case 'zap': snd.fx(e.e, near); break; case 'chop': if (near > 0.6) snd.fx('chop', near, e.k); break;
    case 'gain': if (!e.s || near > 0.75) hud.float(e.p!, `+${e.n}`, ['#f0a860', '#dfe6f5', '#7df0ff'][e.k!]); if (mine) snd.fx('gain', 1, e.k); break;
    case 'build': case 'up': case 'crumble': snd.fx(e.e === 'crumble' ? 'boom' : e.e, near * 0.8); break; case 'star': snd.fx('star', near); break; case 'starfall': snd.fx('fall', 1); break; case 'hurt': if (mine) snd.fx('hurt'); break;
    case 'down': if (mine) { snd.fx('down'); hud.banner('Suit breached', 'Back at the home relay in a moment', 'bad'); } else hud.toast(`${callsign((e.id || '').slice(0, 64))} is down`); break;
    case 'night': snd.night = true; snd.fx('night'); hud.banner(e.k ? 'The last stand' : `Night ${e.n}`, e.k ? 'Two Censors are coming. Hold until dawn.' : e.n === 1 ? 'The sun has set on your home relay' : e.n! % 5 === 0 ? 'Something large is on its way' : '', 'bad'); break;
    case 'dusk': hud.toast('Night has reached another of your relays'); snd.fx('alarm'); break;
    case 'dawn': snd.night = false; snd.fx('dawn'); if (!sim.won || e.n! > 1) hud.banner(`Day ${e.n! + 1}`, 'Sunrise at home. Pick an upgrade.', 'good'); if (net.role !== 'client') store.set(SAVE, sim.save()); unlock(sim.night >= 5 ? 'five_nights' : 'first_dawn'); break;
    case 'won': unlock('on_air'); if (net.role !== 'client') finish(true); break; case 'over': snd.fx('dark'); if (net.role !== 'client') finish(false); break;
    case 'lit': snd.fx('lit'); hud.banner('Relay lit', e.n === 6 ? 'All six are on. Survive the next night to win.' : `${e.n} of 6. Pick an upgrade.`, 'good'); unlock('second_relay'); break; case 'dark': snd.fx('dark'); if (e.n) hud.banner('Relay lost', 'Relight it for half the price', 'bad'); break;
    case 'alarm': if (t - alarmT > 4) { alarmT = t; snd.fx('alarm'); } break; case 'boss': hud.banner('The Censor', 'Bring it down before dawn', 'bad'); break; case 'aurora': snd.fx('lit'); hud.toast('Aurora: healed, and firing 50% faster'); break; case 'echo': hud.toast('An echo has surfaced nearby. It carries shards.'); break; case 'early': hud.toast(`${e.s === me.name ? 'You' : callsign('')} hurried the sunset: +${e.n} shards`.replace(callsign(''), 'A teammate')); break; case 'ping': snd.fx('ping'); break;
  }
}
let alarmT = -9, hostLive = false; const unlock = (a: string) => void og.achievements.unlock(a).catch(() => {});

// ---- input ----
const free = () => mode === 'play' && !menu.classList.contains('on');
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return; if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'play' && !ended) { if (menu.classList.contains('on')) closeMenu(); else if (hud.build >= 0) hud.build = -1; else pause(); } return; }
  if (e.code === 'KeyM') { opt.muted = snd.muted = !snd.muted; snd.level(); saveOpt(); if (mode === 'play') hud.toast(snd.muted ? 'Sound off' : 'Sound on'); } if (!free()) return; if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault(); if (e.repeat) return; keys.add(e.code); snd.start();
  const n = /^Digit([1-9])$/.exec(e.code); if (n) { const k = +n[1]; if (k <= 6) hud.onBuild(k - 1); else if (me.offer) act({ a: 'perk', i: k - 7 }); } if (e.code === 'Space' && dashCd <= 0 && me.dead <= 0) { dash = 0.17; dashCd = 1.5 / (1 + 0.2 * sim.pk(me, 'speed')); dashV.copy(move.lengthSq() > 0.01 ? move : me.f).normalize(); snd.fx('dash'); view.burst(me.p, 8, 0xffffff, { v: 3, up: 1, size: 0.25, life: 0.35 }); }
  if (e.code === 'KeyF') use(); if (e.code === 'KeyX') { const s = nearStruct(); if (s) act({ a: 'sell', id: s.id }); } if (e.code === 'KeyN') act({ a: 'early' }); if (e.code === 'KeyG') act({ a: 'ping', p: me.aim.toArray() });
});
addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); mouse.down = mouse.rot = false; });
addEventListener('pointermove', (e) => { mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = 1 - (e.clientY / innerHeight) * 2; if (mouse.rot && free()) { view.camF.applyAxisAngle(me.p, -e.movementX * 0.005); } });
canvas.addEventListener('pointerdown', (e) => { if (!free()) return; snd.start(); mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = 1 - (e.clientY / innerHeight) * 2; if (e.button === 0) { if (hud.build >= 0) place(); else mouse.down = true; } else { if (hud.build >= 0) hud.build = -1; mouse.rot = true; } });
addEventListener('pointerup', (e) => { if (e.button === 0) mouse.down = false; else mouse.rot = false; }); addEventListener('contextmenu', (e) => { if (mode === 'play') e.preventDefault(); }); addEventListener('wheel', (e) => { if (free()) view.zoom = Math.min(1.5, Math.max(0.75, view.zoom + Math.sign(e.deltaY) * 0.07)); }, { passive: true }); addEventListener('resize', () => view.resize());
const nearStruct = () => { let b = null as Sim['structs'][0] | null, bd = 3.2; for (const s of sim.structs) { if (dist(s.p, me.p) > 5.8) continue; const d = dist(s.p, me.aim); if (d < bd) { bd = d; b = s; } } return b; }, nearRelay = () => sim.relays.findIndex((r) => !r.lit && dist(r.p, me.p) < 6.5);
function use() { if (me.dead > 0) return; const r = nearRelay(); if (r >= 0) { act({ a: 'light', i: r }); return; } const s = nearStruct(); if (s) act({ a: 'up', id: s.id }); }
function place() { act({ a: 'build', k: hud.build, p: me.aim.toArray(), f: view.camF.toArray() }); }
function prompt() { if (me.dead > 0) return null; const r = nearRelay(); if (r >= 0) { const c = sim.lightPrice(r); return { key: 'r' + r + c + sim.can(c), rows: [{ k: 'F', s: 'Light relay', c: c as Cost }] }; } const s = hud.build < 0 ? nearStruct() : null; if (!s) return null; const c = sim.upPrice(s); return { key: 's' + s.id + s.lvl + c + sim.can(c), rows: [...(s.lvl < 3 ? [{ k: 'F', s: `Upgrade ${BUILDS[s.k].name.toLowerCase()} to ${s.lvl + 1}`, c: c as Cost }] : [{ k: '★', s: `${BUILDS[s.k].name}, top level` }]), { k: 'X', s: 'Salvage' }] }; }

// ---- loop ----
let acc = 0, last = performance.now(), lastHidden = last, snapT = 0, beat = 0, frames = 0, fpsT = 0, slowN = 0, fastN = 0, readySent = false;
const STEP = 1 / 30;
function simulate(dt: number) {
  if (net.role === 'client') { sim.step(dt); for (const e of sim.events) if (e.e === 'hit') view.on(e, net.self, me.p); sim.events.length = 0; sim.lerp(dt, net.self); }
  else { acc = Math.min(acc + dt, 0.25); while (acc >= STEP) { acc -= STEP; feed.step(STEP); sim.step(STEP); if (net.role === 'host') netEvents.push(...sim.events); const ev = sim.events; sim.events = []; for (const e of ev) { on(e); if (mode !== 'play') return; } } }
  if ((snapT += dt) > 0.066 && net.role !== 'solo') { snapT = 0; if (net.role === 'host') { if (!net.count) { netEvents.length = 0; return; } const full = sim.dirty || ++beat % 24 === 0; sim.dirty = false; const keep = sim.events; sim.events = netEvents.filter((e) => e.e !== 'hit'); const d = sim.snap(full); sim.events = keep; netEvents.length = 0; net.send({ t: 's', d, l: feed.live ? 1 : 0 }); } else net.send({ t: 'p', p: me.p.toArray(), f: me.f.toArray(), a: me.aim.toArray(), s: me.fire ? 1 : 0, m: me.moving }); }
}
const netEvents: Ev[] = [];
function control(dt: number) {
  const alive = me.dead <= 0 && free(); move.set(0, 0, 0); tangent(me.p, view.camF); right.crossVectors(view.camF, me.p); const k = (a: string, b: string) => (keys.has(a) || keys.has(b) ? 1 : 0);
  if (free()) { const turn = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0); if (turn) view.camF.applyAxisAngle(me.p, -turn * dt * 2.1); }
  if (alive) { move.addScaledVector(view.camF, k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown')).addScaledVector(right, k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft')); if (move.lengthSq() > 0) move.normalize(); }
  dashCd -= dt; let sp = sim.speed(me); const going = alive && (move.lengthSq() > 0 || dash > 0); me.moving += ((going ? 1 : 0) - me.moving) * Math.min(1, dt * 14);
  if (going) { if (dash > 0) { dash -= dt; move.copy(dashV); sp = 30; tangent(me.p, dashV); } glide(me.p, move, sp * dt); tangent(me.p, me.f);
    for (const r of sim.relays) push(r.p, 2.3); for (const s of sim.structs) push(s.p, s.k === 0 ? 0.95 : 1.15); for (let i = 0; i < sim.props.length; i++) if (sim.props[i].t <= 0) push(planet.props[i].p, 0.85); }
  view.aim(mouse.x, mouse.y, me.p, me.aim); me.fire = alive && mouse.down && hud.build < 0;
  if (alive) { if (me.fire) { if (net.role === 'client') tangent(me.p, me.f.copy(me.aim)); } else if (going) { me.f.lerp(move, Math.min(1, dt * 12)); tangent(me.p, me.f); } }
}
const pv = new Vector3(); function push(q: Vector3, r: number) { const d = me.p.distanceTo(q) * R; if (d < r && d > 1e-4) { pv.copy(me.p).sub(q); tangent(me.p, pv); glide(me.p, pv, r - d); } }
function tune(dt: number) {
  frames++; fpsT += dt; if (fpsT < 1) return; const f = frames / fpsT; frames = fpsT = 0; if (opt.quality !== 'auto' || document.hidden || mode !== 'play') return; f < 48 ? (slowN++, fastN = 0) : f > 57 ? (slowN = 0, fastN++) : (slowN = fastN = 0);
  if (slowN >= 3) { slowN = 0; if (view.pixel > 0.95 && quality !== 'low') { view.pixel = Math.max(0.9, view.pixel - 0.25); view.resize(); } else if (quality === 'high') { quality = 'medium'; view.setQuality(quality); } else if (quality === 'medium') { quality = 'low'; view.setQuality(quality); } else if (view.pixel > 0.55) { view.pixel -= 0.12; view.resize(); } }
}
function frame(now: number) {
  requestAnimationFrame(frame); const raw = Math.min(0.25, (now - last) / 1000); last = now; if (document.hidden) return; const dt = Math.min(raw, 0.1), halt = paused || hostPaused && net.role === 'solo'; t += dt; tune(raw);
  if (mode === 'title') { view.orbit(t, dt); view.draw(sim, '', dt, t, false); }
  else {
    if (!halt) { control(dt); simulate(dt); } if (mode !== 'play') return; snd.danger = Math.min(1, sim.enemies.length / 40); snd.night = sim.light(me.p) < -0.05 || sim.dark && dist(me.p, sim.relays[0].p) < 26;
    const b = hud.build; let tip = ''; if (b >= 0 && me.dead <= 0 && !halt) { const why = dist(me.p, me.aim) > 13 ? 'Get closer' : sim.blocked(b, me.aim) || (sim.can(sim.price(BUILDS[b].cost)) ? null : 'Not enough resources'); view.setGhost(b, me.aim, view.camF, !why, BUILDS[b].range * (1 + 0.15 * sim.team('trange'))); tip = why || BUILDS[b].desc; } else view.setGhost(0, null);
    view.draw(sim, net.self, halt ? 0 : dt, t, true); hud.update(sim, me, view, dt, net.role === 'client' ? hostLive : feed.live, net.count, tip, prompt());
  }
  if (!readySent) { readySent = true; try { og.ready(); } catch { /* outside OpenGame */ } }
}
// A hidden host tab would freeze everyone else, so a worker keeps time for it.
try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'], { type: 'text/javascript' }))); w.onmessage = () => { const n = performance.now(); if (document.hidden && mode === 'play' && net.role === 'host' && !ended) { me.fire = false; simulate(Math.min(0.2, (n - lastHidden) / 1000)); } lastHidden = n; }; } catch { /* no worker: host should keep the tab visible */ }
const autosave = () => { if (mode === 'play' && net.role !== 'client' && !sim.over && !sim.dark && sim.night > 0) store.set(SAVE, sim.save()); }; setInterval(autosave, 8000); addEventListener('pagehide', autosave);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (mode === 'play' && net.role === 'solo' && !ended && !paused) pause(); if (snd.ctx && net.role === 'solo') void snd.ctx.suspend(); } else { last = performance.now(); if (snd.ctx) void snd.ctx.resume(); } });

title(); requestAnimationFrame(frame);
void (async () => {
  try { await og.init(); og.onPause((x) => { hostPaused = x; }); og.audio.onHostMute((x) => { snd.hostMuted = x; snd.level(); }); } catch { /* standalone */ }
  const code = (() => { try { return og.invite.code; } catch { return null; } })() || new URLSearchParams(location.search).get('join'); if (code && /^[A-Z0-9]{4,9}$/.test(code) && mode === 'title') join(code);
})();
if (import.meta.env.DEV) Object.assign(window, { qa: { snd, Planet, get sim() { return sim; }, get me() { return me; }, view, net, feed, pool, on, get fps() { return frames / fpsT; } } });
void joining;
