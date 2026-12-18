import type { Identity, Pool } from './nostr';
import { verifyEvent } from './nostr';

const KIND = 27420; // ephemeral range: relays pass these on without storing them
const ICE: RTCConfiguration = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const makeCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ABC[b % ABC.length]).join('');
export const OPEN = 'OPENWORLD';
type Msg = { t: string; s: string; to?: string; sdp?: string };
interface Peer { sid: string; pk: string; id: string; pc: RTCPeerConnection; ch: RTCDataChannel | null; up: boolean }

/** Nostr relays introduce the browsers; after that all traffic is a direct WebRTC channel. */
export class Net {
  role: 'solo' | 'host' | 'client' = 'solo'; code = ''; isOpen = false; peers = new Map<string, Peer>(); private offs: (() => void)[] = []; private sid = makeCode() + makeCode(); private timer = 0; private chosen = '';
  onJoin = (_id: string, _pk: string) => {}; onLeave = (_id: string) => {}; onMsg = (_id: string, _m: any) => {}; onUp = () => {}; onLost = () => {}; onFail = (_why: string) => {};
  constructor(private id: Identity, private pool: Pool) {}
  get self() { return this.id.pk + this.sid.slice(0, 4); }
  get count() { return [...this.peers.values()].filter((p) => p.up).length; }
  private say(topic: string, m: Msg, to?: string) { const body = JSON.stringify(m); this.pool.publish(this.id.sign(KIND, to ? this.id.seal(to, body) : body, [['t', 'nostrplanet-' + topic], ...(to ? [['p', to]] : [])])); }
  private listen(topic: string, cb: (m: Msg, pk: string) => void) {
    this.offs.push(this.pool.sub({ kinds: [KIND], '#t': ['nostrplanet-' + topic], since: Math.floor(Date.now() / 1000) - 10 }, (e) => {
      if (e.kind !== KIND || e.content.length > 60000 || !verifyEvent(e)) return; const sealed = e.tags.find((t) => t[0] === 'p')?.[1]; if (sealed && sealed !== this.id.pk) return;
      let m: Msg; try { m = JSON.parse(sealed ? this.id.open(e.pubkey, e.content) : e.content); } catch { return; }
      if (!m || typeof m.s !== 'string' || m.s.length > 24 || m.s === this.sid || (m.to && m.to !== this.sid)) return; if (m.t !== 'hello' && !sealed) return; cb(m, e.pubkey);
    }));
  }
  private async gathered(pc: RTCPeerConnection) { if (pc.iceGatheringState !== 'complete') await new Promise<void>((ok) => { const t = setTimeout(ok, 2500); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }); }); return pc.localDescription!.sdp; }

  host(open: boolean) {
    this.close(); this.role = 'host'; this.code = makeCode(); this.isOpen = open; this.pool.start();
    const on = (topic: string) => (m: Msg, pk: string) => void this.greet(topic, m, pk).catch(() => {}); this.listen(this.code, on(this.code)); if (open) this.listen(OPEN, on(OPEN));
  }
  private async greet(topic: string, m: Msg, pk: string) {
    if (m.t === 'answer' && m.sdp) { const p = this.peers.get(m.s); if (p && p.pk === pk && p.pc.signalingState === 'have-local-offer') await p.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }); return; }
    if (m.t !== 'hello' || this.peers.has(m.s) || this.peers.size >= 3) return;
    const pc = new RTCPeerConnection(ICE), ch = pc.createDataChannel('g'), p: Peer = { sid: m.s, pk, id: pk + m.s.slice(0, 4), pc, ch, up: false }; this.peers.set(m.s, p); this.wire(p);
    setTimeout(() => { if (!p.up) this.drop(p); }, 25000); await pc.setLocalDescription(await pc.createOffer()); this.say(topic, { t: 'offer', s: this.sid, to: m.s, sdp: await this.gathered(pc) }, pk);
  }
  join(code: string) {
    this.close(); this.role = 'client'; this.code = code; this.chosen = ''; this.pool.start(); let tries = 0;
    this.listen(code, (m, pk) => void this.accept(code, m, pk).catch(() => {}));
    const knock = () => { if (this.count || this.role !== 'client') return clearInterval(this.timer); if (++tries > 9) { const relays = this.pool.open; this.close(); this.onFail(!relays ? 'No Nostr relay is reachable right now.' : code === OPEN ? 'No open planet answered. Host one and leave the door open.' : 'Nobody answered. Check the code, or your networks may block direct connections.'); return; } if (!this.chosen || tries % 4 === 0) { this.chosen = ''; this.say(code, { t: 'hello', s: this.sid }); } };
    knock(); this.timer = window.setInterval(knock, 3000);
  }
  private async accept(code: string, m: Msg, pk: string) {
    if (m.t !== 'offer' || !m.sdp || this.chosen) return; this.chosen = m.s; this.peers.forEach((p) => p.pc.close()); this.peers.clear();
    const pc = new RTCPeerConnection(ICE), p: Peer = { sid: m.s, pk, id: pk + m.s.slice(0, 4), pc, ch: null, up: false }; this.peers.set(m.s, p); pc.ondatachannel = (e) => { p.ch = e.channel; this.wire(p); };
    await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); await pc.setLocalDescription(await pc.createAnswer()); this.say(code, { t: 'answer', s: this.sid, to: m.s, sdp: await this.gathered(pc) }, pk);
  }
  private wire(p: Peer) {
    const ch = p.ch!; const up = () => { if (p.up) return; p.up = true; if (this.role === 'host') this.onJoin(p.id, p.pk); else { clearInterval(this.timer); this.onUp(); } }; ch.onopen = up; if (ch.readyState === 'open') up();
    ch.onmessage = (e) => { if (typeof e.data !== 'string' || (this.role === 'host' && e.data.length > 2000)) return; try { this.onMsg(p.id, JSON.parse(e.data)); } catch (x) { console.warn('bad peer message', x); } };
    ch.onclose = () => this.drop(p); p.pc.onconnectionstatechange = () => { if (p.pc.connectionState === 'failed' || p.pc.connectionState === 'closed') this.drop(p); };
  }
  private drop(p: Peer) { if (this.peers.get(p.sid) !== p) return; this.peers.delete(p.sid); const was = p.up; p.up = false; p.pc.close(); if (this.role === 'host') { if (was) this.onLeave(p.id); } else if (was) { this.close(); this.onLost(); } }
  send(m: unknown, id?: string) { const s = JSON.stringify(m); for (const p of this.peers.values()) if (p.up && (!id || p.id === id) && p.ch?.readyState === 'open' && p.ch.bufferedAmount < 400000) p.ch.send(s); }
  close() { clearInterval(this.timer); this.offs.forEach((f) => f()); this.offs = []; const ps = [...this.peers.values()]; this.peers.clear(); ps.forEach((p) => { p.up = false; p.pc.close(); }); this.role = 'solo'; this.code = ''; this.isOpen = false; }
}
