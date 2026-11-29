/** WebAudio sound effects and vibration patterns, gated by the player's settings. */
const VIBES = { launch: 15, ping: 20, hit: [40, 30, 90], miss: 70, win: [60, 40, 60, 40, 180], lose: [200], place: 10, bump: [15, 30, 15], power: [20, 20, 20], pop: [50, 20, 30], near: 8 };

export function createJuice(getSettings) {
  let ctx = null;
  let master = null;
  let hum = null;

  function unlock() {
    if (!getSettings().sound) return null;
    try {
      if (!ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        ctx = new Ctx();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
    } catch { ctx = null; }
    return ctx;
  }

  function tone({ type = 'sine', from, to = from, dur = 0.15, gain = 0.3, delay = 0 }) {
    const c = unlock();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur = 0.25, gain = 0.35, cutoff = 1800) {
    const c = unlock();
    if (!c) return;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
    const src = c.createBufferSource();
    const filter = c.createBiquadFilter();
    const g = c.createGain();
    src.buffer = buf;
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(master);
    src.start();
  }

  function buzz(name) {
    if (!getSettings().vibration) return;
    try { navigator.vibrate?.(VIBES[name]); } catch { }
  }

  const sfx = {
    launch() { tone({ type: 'triangle', from: 220, to: 880, dur: 0.22, gain: 0.25 }); buzz('launch'); },
    ping() { tone({ type: 'sine', from: 1320, to: 1760, dur: 0.09, gain: 0.18 }); buzz('ping'); },
    hit() {
      noise(0.35, 0.5, 2400);
      tone({ type: 'square', from: 660, to: 110, dur: 0.3, gain: 0.18 });
      tone({ type: 'triangle', from: 990, to: 1320, dur: 0.12, gain: 0.15, delay: 0.08 });
      buzz('hit');
    },
    miss() { tone({ type: 'sawtooth', from: 420, to: 140, dur: 0.38, gain: 0.12 }); buzz('miss'); },
    gobble() { tone({ type: 'sine', from: 300, to: 60, dur: 0.35, gain: 0.3 }); tone({ type: 'square', from: 120, to: 80, dur: 0.12, gain: 0.08, delay: 0.25 }); buzz('miss'); },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'triangle', from: f, dur: 0.22, gain: 0.22, delay: i * 0.11 })); buzz('win'); },
    lose() { [392, 330, 262].forEach((f, i) => tone({ type: 'triangle', from: f, to: f * 0.95, dur: 0.3, gain: 0.2, delay: i * 0.18 })); buzz('lose'); },
    place() { tone({ type: 'sine', from: 520, to: 780, dur: 0.08, gain: 0.18 }); buzz('place'); },
    bump() { tone({ type: 'square', from: 160, to: 120, dur: 0.1, gain: 0.1 }); buzz('bump'); },
    power() { [660, 880, 1175].forEach((f, i) => tone({ type: 'triangle', from: f, dur: 0.1, gain: 0.16, delay: i * 0.06 })); buzz('power'); },
    pop() { noise(0.18, 0.35, 3200); tone({ type: 'sine', from: 900, to: 300, dur: 0.18, gain: 0.16 }); buzz('pop'); },
    near() { tone({ type: 'sine', from: 392, to: 330, dur: 0.14, gain: 0.07 }); buzz('near'); },
    click() { tone({ type: 'triangle', from: 700, to: 900, dur: 0.05, gain: 0.12 }); },
  };

  function humStart() {
    const c = unlock();
    if (!c || hum) return;
    const osc = c.createOscillator();
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    const g = c.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 110;
    lfo.frequency.value = 7;
    lfoGain.gain.value = 6;
    lfo.connect(lfoGain).connect(osc.frequency);
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.06, c.currentTime + 0.1);
    osc.connect(filter).connect(g).connect(master);
    osc.start();
    lfo.start();
    hum = { osc, lfo, g, filter };
  }

  function humSet(steer, excited) {
    if (!hum || !ctx) return;
    const t = ctx.currentTime;
    hum.osc.frequency.setTargetAtTime(110 + Math.abs(steer) * 70 + (excited ? 120 : 0), t, 0.05);
    hum.filter.frequency.setTargetAtTime(excited ? 1800 : 700 + Math.abs(steer) * 500, t, 0.05);
  }

  function humStop() {
    if (!hum || !ctx) { hum = null; return; }
    const { osc, lfo, g } = hum;
    hum = null;
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    osc.stop(t + 0.15);
    lfo.stop(t + 0.15);
  }

  function suspend() {
    humStop();
    try { ctx?.suspend(); } catch { }
  }

  return { unlock, sfx, humStart, humSet, humStop, suspend };
}
