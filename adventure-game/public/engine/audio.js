// PC-speaker style sound effects with WebAudio: short note sequences on
// square / triangle oscillators, plus a noise burst for doors.

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI note -> Hz

// [midiNote | 0 for rest, durationMs, wave?]
const SFX = {
  beep: [[84, 70]],
  pickup: [[72, 50], [76, 50], [79, 50], [84, 90]],
  score: [[79, 60], [84, 60], [88, 60], [91, 140]],
  door: 'noise',
  error: [[45, 120, 'sawtooth'], [41, 180, 'sawtooth']],
  success: [[72, 90], [76, 90], [79, 90], [84, 120], [0, 40], [79, 90], [84, 260]],
  alarm: [[88, 110], [81, 110], [88, 110], [81, 110], [88, 110], [81, 110]],
  death: [[67, 180, 'triangle'], [63, 180, 'triangle'], [60, 180, 'triangle'], [55, 500, 'triangle']],
  typing: [[96, 12], [0, 40], [93, 12], [0, 50], [96, 12], [0, 30], [91, 12]],
};

export function createAudio() {
  let ctx = null;
  let muted = localStorage.getItem('scenewright.muted') === '1';
  let master = null;

  function ensure() {
    if (ctx) return ctx;
    // Browsers refuse audio before the first click or key press, and warn on every
    // attempt. Sounds requested before then could not be heard anyway: skip them.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.08;
    master.connect(ctx.destination);
    return ctx;
  }

  function noise(dur = 0.25) {
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(120, ctx.currentTime + dur);
    src.connect(filter).connect(master);
    src.start();
  }

  function play(name) {
    if (muted) return;
    const seq = SFX[name];
    if (!seq || !ensure()) return;
    if (ctx.state === 'suspended') ctx.resume();
    if (seq === 'noise') { noise(); return; }
    let t = ctx.currentTime + 0.01;
    for (const [n, ms, wave] of seq) {
      const d = ms / 1000;
      if (n) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = wave || 'square';
        osc.frequency.setValueAtTime(NOTE(n), t);
        g.gain.setValueAtTime(1, t);
        g.gain.setValueAtTime(1, t + d * 0.8);
        g.gain.linearRampToValueAtTime(0, t + d);
        osc.connect(g).connect(master);
        osc.start(t);
        osc.stop(t + d + 0.02);
      }
      t += d;
    }
  }

  return {
    play,
    unlock: () => { if (!muted) ensure()?.resume?.(); },
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      localStorage.setItem('scenewright.muted', muted ? '1' : '0');
      return muted;
    },
  };
}
