import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type Event } from 'nostr-tools/pure';
import * as nip19 from 'nostr-tools/nip19';
import * as nip44 from 'nostr-tools/nip44';

export const RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.primal.net'];

// ---- identity: made in the browser, wrapped by a WebCrypto key scripts cannot export ----
const db = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('nostr-planet', 1); r.onupgradeneeded = () => r.result.createObjectStore('id'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const req = <A>(r: IDBRequest<A>) => new Promise<A>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export class Identity {
  readonly pk: string;
  constructor(private sk: Uint8Array, readonly stored: boolean) { this.pk = getPublicKey(sk); }
  get npub() { return nip19.npubEncode(this.pk); }
  /** Only called from the backup button. */
  nsec() { return nip19.nsecEncode(this.sk); }
  sign(kind: number, content: string, tags: string[][]) { return finalizeEvent({ kind, content, tags, created_at: Math.floor(Date.now() / 1000) }, this.sk); }
  seal(to: string, text: string) { return nip44.encrypt(text, nip44.getConversationKey(this.sk, to)); }
  open(from: string, text: string) { return nip44.decrypt(text, nip44.getConversationKey(this.sk, from)); }
  static async load(): Promise<Identity> {
    const slow = new Promise<null>((r) => setTimeout(() => r(null), 1500));
    return (await Promise.race([Identity.fromStore().catch(() => null), slow])) ?? new Identity(generateSecretKey(), false);
  }
  private static async fromStore() {
    const d = await db(), get = (k: string) => req(d.transaction('id').objectStore('id').get(k)), was = await get('main');
    if (was) return new Identity(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: was.iv }, was.wrap, was.data)), true);
    const sk = generateSecretKey(), wrap = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrap, sk as BufferSource);
    // `add` fails if another tab won the race; then we read that tab's key instead.
    try { await req(d.transaction('id', 'readwrite').objectStore('id').add({ wrap, iv, data }, 'main')); } catch { const w = await get('main'); return new Identity(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: w.iv }, w.wrap, w.data)), true); }
    return new Identity(sk, true);
  }
}
export function parseKey(s: string): string | null {
  s = s.trim().replace(/^nostr:/, ''); if (/^[0-9a-f]{64}$/i.test(s)) return s.toLowerCase();
  if (!/^n(pub|profile)1/.test(s)) return null; // never accept secret keys here
  try { const d = nip19.decode(s); return d.type === 'npub' ? d.data : d.type === 'nprofile' ? d.data.pubkey : null; } catch { return null; }
}
export const shortNpub = (pk: string) => { try { const n = nip19.npubEncode(pk); return n.slice(0, 9) + '…' + n.slice(-4); } catch { return 'someone'; } };

// ---- relay pool ----
type Filter = Record<string, unknown>; type Sub = { f: Filter; cb: (e: Event) => void };
export class Pool {
  private ws = new Map<string, WebSocket>(); private subs = new Map<string, Sub>(); private n = 0; private seen = new Set<string>(); private timers = new Map<string, number>(); private wait = new Map<string, number>(); private on = false; private queue: Event[] = [];
  onStatus = (_open: number) => {};
  get open() { return [...this.ws.values()].filter((w) => w.readyState === 1).length; }
  start() { if (this.on) return; this.on = true; RELAYS.forEach((u) => this.dial(u)); }
  stop() { this.on = false; this.timers.forEach((t) => clearTimeout(t)); this.timers.clear(); this.ws.forEach((w) => w.close()); this.ws.clear(); this.onStatus(0); }
  private dial(u: string) {
    if (!this.on) return; let w: WebSocket; try { w = new WebSocket(u); } catch { return; } this.ws.set(u, w);
    w.onopen = () => { this.wait.set(u, 2000); for (const [id, s] of this.subs) w.send(JSON.stringify(['REQ', id, s.f])); for (const e of this.queue) w.send(JSON.stringify(['EVENT', e])); this.onStatus(this.open); };
    w.onmessage = (m) => {
      try {
        if (typeof m.data !== 'string' || m.data.length > 200000) return; const d = JSON.parse(m.data); if (d[0] !== 'EVENT') return; const s = this.subs.get(d[1]), e = d[2] as Event;
        if (!s || !e || typeof e.id !== 'string' || this.seen.has(d[1] + e.id)) return; this.seen.add(d[1] + e.id); if (this.seen.size > 6000) this.seen = new Set([...this.seen].slice(3000)); s.cb(e);
      } catch { /* relay noise */ }
    };
    w.onclose = () => { if (this.ws.get(u) !== w) return; this.onStatus(this.open); if (!this.on) return; const t = this.wait.get(u) || 2000; this.wait.set(u, Math.min(60000, t * 2)); this.timers.set(u, window.setTimeout(() => this.dial(u), t)); };
    w.onerror = () => {};
  }
  sub(f: Filter, cb: (e: Event) => void) { const id = 's' + ++this.n; this.subs.set(id, { f, cb }); this.ws.forEach((w) => { if (w.readyState === 1) w.send(JSON.stringify(['REQ', id, f])); }); return () => { this.subs.delete(id); this.ws.forEach((w) => { if (w.readyState === 1) w.send(JSON.stringify(['CLOSE', id])); }); }; }
  publish(e: Event) { this.ws.forEach((w) => { if (w.readyState === 1) w.send(JSON.stringify(['EVENT', e])); }); this.queue.push(e); setTimeout(() => { this.queue = this.queue.filter((q) => q !== e); }, 6000); }
}

/** Public activity as weather. Post text is never kept or shown: it is unmoderated. */
export class Feed {
  live = false; strangers: string[] = []; private off: (() => void) | null = null; private lastLive = 0; private acc = { s: 4, h: 1, d: 25 }; private checked = 0; private recent: string[] = [];
  constructor(private pool: Pool, private out: (kind: number, pk: string) => void) {}
  start() {
    if (this.off) return;
    this.off = this.pool.sub({ kinds: [1, 5, 6, 7], since: Math.floor(Date.now() / 1000) - 5, limit: 20 }, (e) => {
      const now = Date.now(); if (![1, 5, 6, 7].includes(e.kind) || now - this.checked < 250) return; if (this.recent.includes(e.pubkey)) return; this.checked = now; // one busy bot must not be the whole sky; cap signature checks at 4 a second
      if (!verifyEvent(e)) return; this.lastLive = now; this.live = true; this.recent.push(e.pubkey); if (this.recent.length > 12) this.recent.shift(); if (e.kind === 1) { this.strangers.push(e.pubkey); if (this.strangers.length > 30) this.strangers.shift(); } this.out(e.kind, e.pubkey);
    });
  }
  stop() { this.off?.(); this.off = null; this.live = false; }
  /** Offline, a gentle stand-in keeps the same rules working. */
  step(dt: number) {
    if (this.live && Date.now() - this.lastLive > 15000) this.live = false; if (this.live) return;
    const a = this.acc; if ((a.s -= dt) <= 0) { a.s = 7 + Math.random() * 8; this.out(Math.random() < 0.15 ? 6 : 1, ''); } if ((a.h -= dt) <= 0) { a.h = 1 + Math.random() * 1.6; this.out(7, ''); } if ((a.d -= dt) <= 0) { a.d = 45 + Math.random() * 40; this.out(5, ''); }
  }
}
export { verifyEvent };
export const npubOf = (pk: string) => nip19.npubEncode(pk);
