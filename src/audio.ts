/** Every sound is synthesised here: no samples, no licences, nothing to download. */
export class Sound {
  ctx: AudioContext | null = null; private out!: GainNode; private sfx!: GainNode; private mus!: GainNode; private noise!: AudioBuffer; private last: Record<string, number> = {};
  volume = 0.8; music = 0.6; muted = false; hostMuted = false; night = false; danger = 0; root = 220; private next = 0; private beat = 0; private playing = false;
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      const c = this.ctx = new AudioContext(), comp = c.createDynamicsCompressor(); this.out = c.createGain(); this.sfx = c.createGain(); this.mus = c.createGain(); this.sfx.connect(this.out); this.mus.connect(this.out); this.out.connect(comp); comp.connect(c.destination);
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.next = c.currentTime + 0.2; this.level(); setInterval(() => this.tick(), 60);
    } catch { this.ctx = null; }
  }
  level() { if (!this.ctx) return; this.out.gain.setTargetAtTime(this.muted || this.hostMuted ? 0 : this.volume, this.ctx.currentTime, 0.03); this.mus.gain.setTargetAtTime(this.music * 0.55, this.ctx.currentTime, 0.1); }
  play(on: boolean) { this.playing = on; }
  private tone(f: number, t: number, len: number, g: number, type: OscillatorType = 'triangle', to = f, bus = this.sfx, cut = 0) {
    const c = this.ctx!, o = c.createOscillator(), a = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to !== f) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
    a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(g, t + Math.min(0.012, len / 4)); a.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(a);
    if (cut) { const l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = cut; a.connect(l); l.connect(bus); } else a.connect(bus); o.start(t); o.stop(t + len + 0.02);
  }
  private hiss(t: number, len: number, g: number, f: number, to = f, type: BiquadFilterType = 'bandpass', bus = this.sfx) {
    const c = this.ctx!, s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain(); s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.setValueAtTime(f, t); b.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + len); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(b); b.connect(a); a.connect(bus); s.start(t, Math.random()); s.stop(t + len);
  }
  fx(n: string, near = 1, v = 0) {
    const c = this.ctx; if (!c || c.state !== 'running' || near < 0.05) return; const t = c.currentTime; if (t - (this.last[n] || 0) < (n === 'hit' || n === 'shot2' ? 0.045 : 0.03)) return; this.last[n] = t; const j = 0.94 + Math.random() * 0.12, g = near;
    switch (n) {
      case 'shot': this.tone(880 * j, t, 0.11, 0.13 * g, 'square', 240, this.sfx, 2600); break;
      case 'shot2': this.tone(520 * j, t, 0.09, 0.07 * g, 'square', 180, this.sfx, 1800); break;
      case 'spit': this.tone(260 * j, t, 0.2, 0.09 * g, 'sawtooth', 90, this.sfx, 900); break;
      case 'hit': this.hiss(t, 0.07, 0.16 * g, 1900 * j, 500); break;
      case 'die': this.hiss(t, 0.22, 0.2 * g, 2400, 180); this.tone(300 * j, t, 0.2, 0.1 * g, 'sawtooth', 50, this.sfx, 1400); break;
      case 'chop': v === 0 ? (this.hiss(t, 0.05, 0.28, 900 * j), this.tone(190 * j, t, 0.08, 0.2, 'triangle', 110)) : v === 1 ? (this.hiss(t, 0.06, 0.3, 2600 * j), this.tone(420 * j, t, 0.06, 0.12, 'square', 300)) : this.tone(1500 * j, t, 0.28, 0.1, 'sine'); break;
      case 'gain': [0, 4, 7].forEach((s, i) => this.tone(this.root * 2 * 2 ** ((s + v * 2) / 12), t + i * 0.045, 0.14, 0.09, 'triangle')); break;
      case 'build': this.tone(140, t, 0.14, 0.35, 'sine', 70); this.hiss(t, 0.09, 0.22, 700); this.tone(520, t + 0.09, 0.1, 0.1, 'square', 780, this.sfx, 2000); break;
      case 'up': [0, 5, 9, 12].forEach((s, i) => this.tone(this.root * 2 * 2 ** (s / 12), t + i * 0.06, 0.22, 0.11, 'triangle')); break;
      case 'no': this.tone(170, t, 0.12, 0.14, 'square', 130, this.sfx, 900); break;
      case 'boom': this.hiss(t, 0.45, 0.5 * g, 900, 60, 'lowpass'); this.tone(110, t, 0.38, 0.4 * g, 'sine', 35); break;
      case 'lob': this.tone(170, t, 0.16, 0.28 * g, 'sine', 70); break;
      case 'zap': this.hiss(t, 0.1, 0.14 * g, 5200, 1500); this.tone(1400 * j, t, 0.08, 0.04 * g, 'sawtooth', 300); break;
      case 'hurt': this.tone(230, t, 0.2, 0.28, 'sawtooth', 90, this.sfx, 1100); break;
      case 'down': this.tone(400, t, 0.9, 0.25, 'sawtooth', 55, this.sfx, 1200); break;
      case 'star': [0, 7, 12, 16, 19].forEach((s, i) => this.tone(this.root * 4 * 2 ** (s / 12), t + i * 0.05, 0.4, 0.06, 'sine')); break;
      case 'fall': this.tone(2400, t, 1.3, 0.05, 'sine', 500); break;
      case 'night': [0, 6, 12].forEach((s) => this.tone(this.root / 2 * 2 ** (s / 12), t, 1.9, 0.16, 'sawtooth', this.root / 2 * 2 ** ((s - 1) / 12), this.sfx, 700)); break;
      case 'dawn': [0, 4, 7, 11, 14].forEach((s, i) => this.tone(this.root * 2 ** (s / 12), t + i * 0.09, 1.6, 0.09, 'triangle')); break;
      case 'lit': [0, 7, 12, 16, 19, 24].forEach((s, i) => this.tone(this.root * 2 ** (s / 12), t + i * 0.08, 1.2, 0.12, 'triangle')); this.hiss(t, 1.2, 0.12, 400, 5000); break;
      case 'alarm': this.tone(740, t, 0.13, 0.12, 'square', 740, this.sfx, 1600); this.tone(560, t + 0.15, 0.13, 0.12, 'square', 560, this.sfx, 1600); break;
      case 'dark': this.tone(300, t, 1.6, 0.35, 'sawtooth', 30, this.sfx, 900); this.hiss(t, 1.2, 0.35, 1200, 60, 'lowpass'); break;
      case 'dash': this.hiss(t, 0.18, 0.2, 700, 2600); break;
      case 'ping': this.tone(1200, t, 0.4, 0.12, 'sine', 1180); break;
      case 'ui': this.tone(660, t, 0.06, 0.08, 'triangle'); break;
    }
  }
  private tick() {
    const c = this.ctx!; if (c.state !== 'running') return; if (this.next < c.currentTime) this.next = c.currentTime + 0.05;
    while (this.next < c.currentTime + 0.18) { if (this.playing) this.bar(this.next, this.beat); this.beat++; this.next += this.night ? 0.134 : 0.17; }
  }
  private bar(t: number, b: number) {
    const s = b & 15, phrase = (b >> 5) & 3, chord = (this.night ? [0, 0, -4, -2] : [0, -3, 5, -5])[phrase], r = this.root / 2 * 2 ** (chord / 12), note = (x: number) => r * 2 ** (x / 12);
    if (this.night) {
      if (s % 4 === 0) { this.tone(115, t, 0.13, 0.42, 'sine', 42, this.mus); } if (s % 4 === 2) this.hiss(t, 0.04, 0.1, 8000, 7000, 'highpass', this.mus); if (s === 4 || s === 12) this.hiss(t, 0.12, 0.16, 1800, 900, 'bandpass', this.mus);
      const bass = [0, -1, 0, 12, -1, 0, 10, -1, 0, -1, 0, 7, -1, 0, 3, 5][s]; if (bass >= 0) this.tone(note(bass) / 2, t, 0.17, 0.26, 'sawtooth', note(bass) / 2, this.mus, 420 + 500 * this.danger);
      if ((b * 7) % 16 < 5) this.tone(note([24, 27, 31, 34, 36][(b * 5) % 5]), t, 0.2, 0.045, 'square', note([24, 27, 31, 34, 36][(b * 5) % 5]), this.mus, 1500);
    } else {
      if (s === 0) for (const x of [0, 7, 16, 23]) this.tone(note(x), t, 2.6, 0.055, 'triangle', note(x), this.mus, 900);
      const mel = [0, 4, 7, 11, 14, 16, 19, 23]; if (((b * 5 + (b >> 4) * 3) % 8) < 3 || s === 0) this.tone(note(12 + mel[(b * 3 + (b >> 3)) % 8]), t, 0.55, 0.075, 'triangle', note(12 + mel[(b * 3 + (b >> 3)) % 8]), this.mus);
      if (s === 0 || s === 10) this.tone(note(0) / 2, t, 0.5, 0.16, 'sine', note(0) / 2, this.mus);
    }
  }
}
