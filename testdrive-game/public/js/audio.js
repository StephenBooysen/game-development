// Tiny WebAudio synth: engine drone, siren, tyre squeal, crash, radar beeps and the gas pump.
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

    // gas pump: motor hum plus the rush of fuel down the hose
    this.pumpOsc = ctx.createOscillator(); this.pumpOsc.type = 'sawtooth'; this.pumpOsc.frequency.value = 96;
    const plp = ctx.createBiquadFilter(); plp.type = 'lowpass'; plp.frequency.value = 380;
    const flow = ctx.createBufferSource(); flow.buffer = this.noise; flow.loop = true;
    const fbp = ctx.createBiquadFilter(); fbp.type = 'bandpass'; fbp.frequency.value = 850; fbp.Q.value = 1.2;
    const fg = ctx.createGain(); fg.gain.value = 0.6;
    this.pumpGain = ctx.createGain(); this.pumpGain.gain.value = 0;
    this.pumpOsc.connect(plp); plp.connect(this.pumpGain);
    flow.connect(fbp); fbp.connect(fg); fg.connect(this.pumpGain);
    this.pumpGain.connect(this.master);
    this.pumpOsc.start(); flow.start();

    // rain drumming on the roof (a dull roar) and pattering on the glass (a fizz on top)
    const roar = ctx.createBufferSource(); roar.buffer = this.noise; roar.loop = true;
    const rlp = ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 900;
    const fizz = ctx.createBufferSource(); fizz.buffer = this.noise; fizz.loop = true;
    const fhp = ctx.createBiquadFilter(); fhp.type = 'highpass'; fhp.frequency.value = 3500;
    const fzg = ctx.createGain(); fzg.gain.value = 0.35;
    this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0;
    roar.connect(rlp); rlp.connect(this.rainGain);
    fizz.connect(fhp); fhp.connect(fzg); fzg.connect(this.rainGain);
    this.rainGain.connect(this.master);
    roar.start(0, 0.5); fizz.start(0, 1.3);
  }

  // how hard it is raining, 0..1
  rain(level) {
    if (!this.ctx) return;
    this.rainGain.gain.setTargetAtTime(level * 0.28, this.ctx.currentTime, 0.3);
  }

  // a thunderclap: a crack (when close) and a long low rumble
  thunder(loud = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (loud > 0.7) this.noiseBurst(0.35, 0.5 * loud, 2600, 0, 'bandpass');
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(380, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 3.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.1 * loud, t + 0.12);
    g.gain.setValueAtTime(0.8 * loud, t + 0.6); g.gain.exponentialRampToValueAtTime(0.0005, t + 4);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 3 + Math.random() * 3;
    const lg = ctx.createGain(); lg.gain.value = 0.35 * loud;
    lfo.connect(lg); lg.connect(g.gain);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + 4.1); lfo.start(t); lfo.stop(t + 4.1);
  }

  // wiper blade: a soft rubbery swish, and a thunk from the motor as it parks or turns
  wiper(kind) {
    if (!this.ctx) return;
    this.noiseBurst(0.18, 0.05, 1300, 0, 'bandpass');
    this.tone(kind === 'park' ? 85 : 110, 0.07, 0.12, 'sine', 0, 60);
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
    this.eGain.gain.setTargetAtTime(rpm > 50 ? 0.09 + 0.1 * load : 0, now, rpm > 50 ? 0.05 : 0.12); // rpm 0 = engine off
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

  // A police car ramming your bumper: a short crunch and a thud, much lighter than a crash.
  bump() {
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.55, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(now); src.stop(now + 0.3);
    const thud = ctx.createOscillator(); thud.frequency.setValueAtTime(120, now);
    thud.frequency.exponentialRampToValueAtTime(45, now + 0.2);
    const tg = ctx.createGain(); tg.gain.setValueAtTime(0.7, now); tg.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    thud.connect(tg); tg.connect(this.master); thud.start(now); thud.stop(now + 0.26);
  }

  // Pump motor running at `level` (0 = off, 1 = full flow).
  pump(level) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.pumpGain.gain.setTargetAtTime(level > 0.02 ? 0.05 + 0.1 * level : 0, now, 0.08);
    this.pumpOsc.frequency.setTargetAtTime(80 + 30 * level, now, 0.1);
  }

  // A short envelope-shaped tone; the building block of the clicks, chimes and bells below.
  tone(freq, dur, vol, type = 'sine', at = 0, slide = 0) {
    const ctx = this.ctx, t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }

  noiseBurst(dur, vol, freq, at = 0, type = 'lowpass') {
    const ctx = this.ctx, t = ctx.currentTime + at;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t, Math.random()); src.stop(t + dur + 0.02);
  }

  // mechanical counter clicking over one litre
  tick() { if (this.ctx) { this.tone(2400, 0.012, 0.05, 'square'); this.tone(1100, 0.02, 0.04, 'square', 0.004); } }

  // the nozzle's automatic shut-off tripping when the tank is full
  clunk() {
    if (!this.ctx) return;
    this.tone(150, 0.16, 0.5, 'sine', 0, 55);
    this.noiseBurst(0.06, 0.4, 2500);
  }

  // cash register: drawer rattle and a bell
  kaching() {
    if (!this.ctx) return;
    this.noiseBurst(0.12, 0.25, 1800, 0, 'bandpass');
    this.tone(1568, 0.9, 0.16, 'sine', 0.1);
    this.tone(2093, 0.8, 0.12, 'sine', 0.1);
    this.tone(3136, 0.4, 0.05, 'sine', 0.1);
  }

  // dashboard chime for low fuel
  chime() { if (this.ctx) { this.tone(988, 0.35, 0.12, 'sine'); this.tone(784, 0.5, 0.12, 'sine', 0.22); } }

  // starter motor cranking before the engine catches
  starter() {
    if (!this.ctx) return;
    for (let k = 0; k < 7; k++) {
      this.tone(70, 0.07, 0.22, 'sawtooth', k * 0.085, 45);
      this.noiseBurst(0.05, 0.12, 900, k * 0.085);
    }
  }

  // a mouthful: a crunchy little burst and a softer chew
  munch() {
    if (!this.ctx) return;
    this.noiseBurst(0.07, 0.22, 1400, 0, 'bandpass');
    this.noiseBurst(0.06, 0.14, 650, 0.1, 'bandpass');
  }

  // an empty stomach rumbling
  growl() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(48, t + 0.5);
    o.frequency.linearRampToValueAtTime(85, t + 0.9); o.frequency.linearRampToValueAtTime(40, t + 1.3);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.15);
    g.gain.setValueAtTime(0.3, t + 1.0); g.gain.exponentialRampToValueAtTime(0.0005, t + 1.4);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 11;
    const lg = ctx.createGain(); lg.gain.value = 0.15;
    lfo.connect(lg); lg.connect(g.gain);
    o.connect(lp); lp.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 1.45); lfo.start(t); lfo.stop(t + 1.45);
  }

  // the bell on the diner counter: order up
  bell() { if (this.ctx) { this.tone(2637, 0.6, 0.12, 'sine'); this.tone(3951, 0.3, 0.05, 'sine'); } }

  beep(freq = 1800, dur = 0.05) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.08, now); g.gain.setValueAtTime(0, now + dur);
    o.connect(g); g.connect(this.master); o.start(now); o.stop(now + dur + 0.01);
  }
}
