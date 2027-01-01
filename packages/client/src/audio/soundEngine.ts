// 절차적 Web Audio 신시사이저: 효과음 + 구역·시간대별 앰비언트 드론. 오디오 파일 0개.
type Sfx = 'swing' | 'hit' | 'crit' | 'hurt' | 'dodge' | 'step' | 'coin' | 'ui' | 'open' | 'talk' | 'success' | 'fail' | 'catastrophe' | 'cast'
  | 'awakening' | 'levelup' | 'craft' | 'gather' | 'whistle' | 'zone' | 'rumor' | 'heal' | 'boss';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode; private sfx!: GainNode; private amb!: GainNode;
  private noise!: AudioBuffer;
  private drone: { oscs: OscillatorNode[]; gain: GainNode; filter: BiquadFilterNode; wind: GainNode; windFilter: BiquadFilterNode } | null = null;
  private mood = '';
  private melodyTimer = 0;
  muted = false;

  /** 첫 사용자 입력에서 호출(자동재생 정책) */
  unlock(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC(); this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0.7;
    const comp = ctx.createDynamicsCompressor(); this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.gain.value = 0.5; this.amb.connect(this.master);
    const len = ctx.sampleRate * 2; this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.6 + last * 6; }
    this.startDrone();
  }
  setMuted(m: boolean): void { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.05); }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0, dest: AudioNode = this.sfx): void {
    const ctx = this.ctx!; const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  private burst(filter: BiquadFilterType, f0: number, f1: number, q: number, dur: number, vol: number, delay = 0): void {
    const ctx = this.ctx!; const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = filter; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  private chord(freqs: number[], dur: number, vol: number, type: OscillatorType = 'triangle', stagger = 0.06): void { freqs.forEach((f, i) => this.tone(type, f, f, dur, vol, i * stagger)); }

  play(name: Sfx, intensity = 1): void {
    if (!this.ctx || this.muted) return;
    const v = intensity;
    switch (name) {
      case 'swing': this.burst('bandpass', 900, 3200, 1.2, 0.16, 0.35 * v); break;
      case 'hit': this.burst('lowpass', 1800, 200, 0.7, 0.12, 0.7 * v); this.tone('square', 190, 60, 0.1, 0.25 * v); break;
      case 'crit': this.burst('lowpass', 3000, 150, 0.7, 0.2, 0.9); this.tone('sawtooth', 320, 50, 0.22, 0.3); this.tone('sine', 1760, 880, 0.3, 0.2, 0.02); break;
      case 'hurt': this.tone('sawtooth', 220, 70, 0.25, 0.35); this.burst('lowpass', 800, 100, 1, 0.2, 0.5); break;
      case 'dodge': this.burst('highpass', 600, 4000, 0.8, 0.22, 0.3); break;
      case 'step': this.burst('lowpass', 420 + Math.random() * 200, 90, 0.8, 0.07, 0.12 * v); break;
      case 'coin': this.tone('sine', 1568, 1568, 0.09, 0.18); this.tone('sine', 2093, 2093, 0.2, 0.18, 0.07); break;
      case 'ui': this.tone('sine', 660, 880, 0.07, 0.12); break;
      case 'open': this.tone('triangle', 392, 587, 0.12, 0.15); this.burst('highpass', 3000, 6000, 1, 0.1, 0.08); break;
      case 'talk': this.tone('triangle', 300 + Math.random() * 120, 240, 0.09, 0.14); this.tone('triangle', 360 + Math.random() * 120, 300, 0.09, 0.12, 0.09); break;
      case 'success': this.chord([523, 659, 784, 1046], 0.5, 0.16); break;
      case 'fail': this.tone('triangle', 330, 196, 0.35, 0.2); this.tone('triangle', 247, 147, 0.45, 0.18, 0.12); break;
      case 'catastrophe': this.tone('sawtooth', 110, 36, 1.1, 0.4); this.burst('lowpass', 500, 60, 1, 1.0, 0.6); this.tone('square', 466, 233, 0.6, 0.12, 0.05); break;
      case 'cast': this.tone('sine', 440, 1320, 0.35, 0.14); this.burst('bandpass', 2000, 6000, 3, 0.35, 0.1); break;
      case 'awakening': this.chord([196, 294, 392, 587, 784, 1175, 1568], 2.6, 0.16, 'sine', 0.14); this.burst('bandpass', 400, 5000, 2, 2.4, 0.18); this.tone('sine', 65, 65, 3, 0.4); break;
      case 'levelup': this.chord([392, 494, 587, 784, 988], 0.7, 0.16, 'triangle', 0.08); break;
      case 'craft': this.tone('square', 1900, 900, 0.05, 0.2); this.burst('highpass', 3000, 1500, 2, 0.08, 0.3); this.tone('sine', 620, 600, 0.25, 0.1, 0.02); break;
      case 'gather': this.burst('bandpass', 1200, 500, 1.5, 0.14, 0.3); this.tone('sine', 880, 1100, 0.1, 0.1, 0.08); break;
      case 'whistle': this.tone('sine', 2300, 2900, 0.18, 0.22); this.tone('sine', 2900, 2300, 0.3, 0.22, 0.18); break;
      case 'zone': this.chord([294, 440, 587], 1.4, 0.12, 'sine', 0.18); break;
      case 'rumor': this.burst('bandpass', 1500, 2500, 6, 0.3, 0.12); break;
      case 'heal': this.chord([659, 880, 1319], 0.6, 0.12, 'sine', 0.07); break;
      case 'boss': this.tone('sawtooth', 55, 41, 1.6, 0.45); this.burst('lowpass', 300, 50, 1, 1.4, 0.6); break;
    }
  }

  private startDrone(): void {
    const ctx = this.ctx!;
    const gain = ctx.createGain(); gain.gain.value = 0.0;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 600; filter.Q.value = 0.6;
    const oscs = [0, 1, 2].map((i) => { const o = ctx.createOscillator(); o.type = i === 2 ? 'sine' : 'sawtooth'; o.detune.value = (i - 1) * 7; o.frequency.value = 110; o.connect(filter); o.start(); return o; });
    filter.connect(gain); gain.connect(this.amb);
    const ws = ctx.createBufferSource(); ws.buffer = this.noise; ws.loop = true;
    const windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.6;
    const wind = ctx.createGain(); wind.gain.value = 0.0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09; const lfoG = ctx.createGain(); lfoG.gain.value = 220; lfo.connect(lfoG); lfoG.connect(windFilter.frequency); lfo.start();
    ws.connect(windFilter); windFilter.connect(wind); wind.connect(this.amb); ws.start();
    this.drone = { oscs, gain, filter, wind, windFilter };
  }
  /** 구역·밤낮·성식에 맞춰 드론의 음정과 음색을 바꾼다 */
  setMood(zoneId: string, night: boolean, eclipse: boolean): void {
    if (!this.ctx || !this.drone) return;
    const key = `${zoneId}|${night}|${eclipse}`; if (key === this.mood) return; this.mood = key;
    const M: Record<string, { root: number; fifth: number; cut: number; wind: number; vol: number }> = {
      astrolabe_plaza: { root: 146.8, fifth: 220, cut: 900, wind: 0.05, vol: 0.05 }, forge_ward: { root: 110, fifth: 164.8, cut: 520, wind: 0.04, vol: 0.07 },
      vanguard_grounds: { root: 130.8, fifth: 196, cut: 700, wind: 0.08, vol: 0.05 }, mistveil_alley: { root: 98, fifth: 138.6, cut: 380, wind: 0.07, vol: 0.08 },
      birchwood: { root: 164.8, fifth: 246.9, cut: 1100, wind: 0.16, vol: 0.035 }, sunken_ruins: { root: 82.4, fifth: 116.5, cut: 420, wind: 0.12, vol: 0.09 },
      frontier_wharf: { root: 123.5, fifth: 185, cut: 800, wind: 0.18, vol: 0.04 },
    };
    const m = M[zoneId] ?? M.astrolabe_plaza; const t = this.ctx.currentTime;
    const root = eclipse ? 61.7 : m.root * (night ? 0.5 : 1), fifth = eclipse ? 87.3 : m.fifth * (night ? 0.5 : 1);
    this.drone.oscs[0].frequency.setTargetAtTime(root, t, 1.5); this.drone.oscs[1].frequency.setTargetAtTime(fifth, t, 1.5); this.drone.oscs[2].frequency.setTargetAtTime(root * 2, t, 1.5);
    this.drone.filter.frequency.setTargetAtTime(eclipse ? 300 : m.cut * (night ? 0.7 : 1), t, 2);
    this.drone.gain.gain.setTargetAtTime((eclipse ? 0.13 : m.vol) * (night ? 1.3 : 1), t, 2);
    this.drone.wind.gain.setTargetAtTime(m.wind * (night ? 1.4 : 1), t, 2);
    window.clearInterval(this.melodyTimer);
    const scale = eclipse ? [1, 1.06, 1.26, 1.41] : night ? [1, 1.2, 1.5, 1.8, 2] : [1, 1.125, 1.25, 1.5, 1.667, 2];
    this.melodyTimer = window.setInterval(() => {
      if (!this.ctx || this.muted || document.hidden || Math.random() < 0.45) return;
      const f = m.root * 2 * scale[Math.floor(Math.random() * scale.length)];
      this.tone('sine', f, f, 2.4, 0.035, 0, this.amb); if (Math.random() < 0.4) this.tone('sine', f * 1.5, f * 1.5, 2.0, 0.02, 0.5, this.amb);
    }, 2600);
  }
}
export const sound = new SoundEngine();
