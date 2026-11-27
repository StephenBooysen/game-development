// Tiny WebAudio synth: flat-six engine drone, siren, tyre squeal, crash and radar beeps.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.voice = 1.5; }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.35;
    this.master.connect(ctx.destination);

    this.eFilter = ctx.createBiquadFilter();
    this.eFilter.type = 'lowpass'; this.eFilter.Q.value = 3;
    this.eGain = ctx.createGain(); this.eGain.gain.value = 0;
    this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator(); this.o2.type = 'square';
    const o2g = ctx.createGain(); o2g.gain.value = 0.45;
    this.o1.connect(this.eFilter); this.o2.connect(o2g); o2g.connect(this.eFilter);
    this.eFilter.connect(this.eGain); this.eGain.connect(this.master);
    this.o1.start(); this.o2.start();

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    const sq = ctx.createBufferSource(); sq.buffer = this.noise; sq.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 9;
    this.sqGain = ctx.createGain(); this.sqGain.gain.value = 0;
    sq.connect(bp); bp.connect(this.sqGain); this.sqGain.connect(this.master); sq.start();

    this.siren = ctx.createOscillator(); this.siren.type = 'triangle';
    this.sirenGain = ctx.createGain(); this.sirenGain.gain.value = 0;
    this.siren.connect(this.sirenGain); this.sirenGain.connect(this.master); this.siren.start();
  }

  setVoice(pulsesPerRev) { this.voice = pulsesPerRev; }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.35;
  }

  update(rpm, load, siren, squeal, time) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const f = (rpm / 60) * this.voice;
    this.o1.frequency.setTargetAtTime(f, now, 0.03);
    this.o2.frequency.setTargetAtTime(f / 2, now, 0.03);
    this.eFilter.frequency.setTargetAtTime(250 + rpm * 0.18 * (0.6 + load), now, 0.05);
    this.eGain.gain.setTargetAtTime(0.09 + 0.1 * load, now, 0.05);
    this.sirenGain.gain.setTargetAtTime(siren ? 0.1 : 0, now, 0.1);
    this.siren.frequency.setTargetAtTime(700 + 400 * Math.sin(time * Math.PI * 1.6), now, 0.02);
    this.sqGain.gain.setTargetAtTime(squeal * 0.18, now, 0.05);
  }

  crash() {
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, now); g.gain.exponentialRampToValueAtTime(0.001, now + 1.2);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(now); src.stop(now + 1.3);
    const thump = ctx.createOscillator(); thump.frequency.setValueAtTime(90, now);
    thump.frequency.exponentialRampToValueAtTime(30, now + 0.4);
    const tg = ctx.createGain(); tg.gain.setValueAtTime(0.8, now); tg.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    thump.connect(tg); tg.connect(this.master); thump.start(now); thump.stop(now + 0.5);
  }

  beep(freq = 1800, dur = 0.05) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.08, now); g.gain.setValueAtTime(0, now + dur);
    o.connect(g); g.connect(this.master); o.start(now); o.stop(now + dur + 0.01);
  }
}
