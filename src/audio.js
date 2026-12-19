import { clamp, range } from "./common.js";
class AudioEngine {
  constructor(samples) {
    this.samples = samples;
    this.muted = false;
    this.running = false;
  }
  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    const compressor = ctx.createDynamicsCompressor();
    this.master.connect(compressor);
    compressor.connect(ctx.destination);
    this.motor = ctx.createGain();
    this.motor.gain.value = 0;
    const eq = ctx.createBiquadFilter();
    eq.type = "lowpass";
    eq.frequency.value = 740;
    this.motor.connect(eq);
    eq.connect(this.master);
    this.osc = [1, 2.014, 3.01, 0.503].map((factor, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? "triangle" : "sawtooth";
      o.connect(this.motor);
      o.start();
      return { o, factor };
    });
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const a = this.noise.getChannelData(0);
    for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    this.skid = this.loop(1740, 9);
    this.air = this.loop(640, 0.85);
    audioRack(this);
  }
  loop(freq, q) {
    const ctx = this.ctx,
      n = ctx.createBufferSource(),
      b = ctx.createBiquadFilter(),
      gain = ctx.createGain();
    n.buffer = this.noise;
    n.loop = true;
    b.type = "bandpass";
    b.frequency.value = freq;
    b.Q.value = q;
    gain.gain.value = 0;
    n.connect(b);
    b.connect(gain);
    gain.connect(this.master);
    n.start();
    return gain;
  }
  active(on) {
    this.running = on;
    if (!on) this.update(null);
  }
  update(car) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime,
      on = this.running && car && !car.dead;
    mixTrack(this, car, on, t);
    if (on)
      for (const { o, factor } of this.osc) o.frequency.setTargetAtTime((car.rpm / 60 + 15) * factor, t, 0.048);
    this.motor.gain.setTargetAtTime(on ? 0.011 + car.rpm * 0.000001 : 0, t, 0.05);
    this.skid.gain.setTargetAtTime(on && car.drift ? 0.74 : 0, t, 0.062);
    this.air.gain.setTargetAtTime(on ? (car.boost ? 0.51 : Math.abs(car.speed) * 0.0017) : 0, t, 0.06);
  }
  mute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }
  // Car horn: two detuned buzzy tones (a major third apart), on while held.
  horn(on) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.hornGain) {
      this.hornGain = ctx.createGain();
      this.hornGain.gain.value = 0;
      const tone = ctx.createBiquadFilter();
      tone.type = "bandpass";
      tone.frequency.value = 1150;
      tone.Q.value = 0.7;
      const shape = ctx.createWaveShaper(),
        curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) curve[i] = Math.tanh(((i / 255) * 2 - 1) * 3);
      shape.curve = curve;
      shape.connect(tone);
      tone.connect(this.hornGain);
      this.hornGain.connect(this.master);
      for (const f of [415, 520, 523]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.value = 0.22;
        o.connect(g);
        g.connect(shape);
        o.start();
      }
    }
    if (on === this.hornOn) return;
    this.hornOn = on;
    this.hornGain.gain.setTargetAtTime(on ? 0.32 : 0, ctx.currentTime, on ? 0.008 : 0.03);
  }
  effect(k, vol = 1) {
    const ctx = this.ctx;
    if (!ctx || !this.running || vol < 0.025) return;
    const t = ctx.currentTime;
    const burst = (f, d, amp, delay = 0, tone = false, end = f) => {
      const s = t + delay,
        n = tone ? ctx.createOscillator() : ctx.createBufferSource(),
        b = ctx.createBiquadFilter(),
        env = ctx.createGain();
      if (!tone) {
        n.buffer = this.noise;
        b.type = "bandpass";
        b.Q.value = 0.83;
      } else {
        n.type = "sine";
        b.frequency.value = 15000;
      }
      const param = tone ? n.frequency : b.frequency;
      param.setValueAtTime(f, s);
      param.exponentialRampToValueAtTime(end, s + d);
      env.gain.setValueAtTime(0.0001, s);
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, vol * amp), s + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, s + d);
      n.connect(b);
      b.connect(env);
      env.connect(this.master);
      n.start(s);
      n.stop(s + d + 0.01);
    };
    if (k === "pop") {
      burst(132, 0.18, 0.43, 0, true, 46);
      burst(684, 0.13, 0.61);
    }
    if (k === "glass")
      for (let j = 0; j < 19; j++)
        burst(range(2700, 7800), range(0.12, 0.46), 0.14, range(0, 0.25), j % 3 === 0, 1400);
    if (k === "crash") {
      burst(138, 0.34, 0.96, 0, true, 31);
      burst(900, 0.54, 1.6, 0, false, 125);
      for (let i = 0; i < 10; i++) burst(range(340, 2200), 0.24, 0.54, range(0.01, 0.21), false, 125);
    }
    if (k === "boom") {
      burst(136, 1.5, 1.3, 0, true, 24);
      burst(700, 1.96, 3.4, 0, false, 48);
      burst(123, 1.78, 3, 0.09);
    }
    if (k === "pickup") {
      // rising two-note chime over a whoosh
      burst(880, 0.16, 0.5, 0, true, 1320);
      burst(1320, 0.26, 0.42, 0.07, true, 2640);
      burst(1800, 0.42, 0.9, 0, false, 7000);
    }
    if (k === "go" || k === "tick") burst(k === "go" ? 1050 : 555, k === "go" ? 0.65 : 0.29, 0.43, 0, true);
  }
}

// The three original recording excerpts are phase matched, looped and remixed.
function audioRack(a) {
  const ctx = a.ctx;
  a.beds = a.samples.map((data, i) => {
    const samples = new Int16Array(data);
    const buf = ctx.createBuffer(1, samples.length, 24000),
      pcm = buf.getChannelData(0);
    for (let j = 0; j < pcm.length; j++) pcm[j] = samples[j] / 32768;
    const node = ctx.createBufferSource(),
      gain = ctx.createGain();
    node.buffer = buf;
    node.loop = true;
    gain.gain.value = 0;
    node.connect(gain);
    gain.connect(a.master);
    node.start();
    return { node, gain, base: [1450, 3000, 4850][i] };
  });
  a.whine = ctx.createOscillator();
  a.turbo = ctx.createGain();
  a.turbo.gain.value = 0;
  a.whine.connect(a.turbo);
  a.turbo.connect(a.master);
  a.whine.start();
  a.rain = a.loop(3900, 0.53);
  a.road = a.loop(218, 0.91);
  a.airDump = a.loop(1850, 0.9);
  const echo = ctx.createDelay(1),
    regen = ctx.createGain(),
    filter = ctx.createBiquadFilter();
  a.send = ctx.createGain();
  a.send.gain.value = 0;
  regen.gain.value = 0.43;
  echo.delayTime.value = 0.119;
  filter.frequency.value = 2760;
  a.motor.connect(a.send);
  for (const { gain } of a.beds) gain.connect(a.send);
  a.skid.connect(a.send);
  a.send.connect(echo);
  echo.connect(filter);
  filter.connect(regen);
  regen.connect(echo);
  filter.connect(a.master);
  a.rivals = Array.from({ length: 4 }, () => {
    const node = ctx.createBufferSource(),
      gain = ctx.createGain(),
      pan = ctx.createStereoPanner();
    node.buffer = a.beds[1].node.buffer;
    node.loop = true;
    gain.gain.value = 0;
    node.connect(gain);
    gain.connect(pan);
    pan.connect(a.master);
    node.start(0, range(0, 0.9));
    return { node, gain, pan };
  });
}
function mixTrack(a, c, enabled, t) {
  const set = (node, v, k = 0.06) => node.setTargetAtTime(v, t, k);
  if (!enabled) {
    for (const item of [...a.beds, ...a.rivals]) set(item.gain.gain, 0);
    for (const gain of [a.turbo, a.send, a.road, a.rain, a.airDump]) set(gain.gain, 0);
    return;
  }
  const rpm = c.rpm,
    load = 0.56 + 0.38 * c.pedal + (c.boost ? 0.19 : 0),
    v = Math.abs(c.speed),
    g = c.g;
  const b = clamp((rpm - 1600) / 1350, 0, 1),
    h = clamp((rpm - 3200) / 1800, 0, 1);
  for (const [i, { node, gain, base }] of a.beds.entries()) {
    set(node.playbackRate, clamp(rpm / base, 0.46, 2.1), 0.036);
    set(gain.gain, load * Math.sqrt([1 - b, b - h, h][i]) * 0.88);
  }
  set(a.rain.gain, g.climate.rain * 0.145 * (g.climate.tunnel ? 0.18 : 1));
  set(a.send.gain, g.climate.tunnel ? 0.71 : 0, 0.13);
  set(a.road.gain, Math.min(1, v / 40) * (0.18 + g.climate.wet * 0.13));
  set(a.whine.frequency, 600 + rpm * 0.385, 0.12);
  set(a.turbo.gain, 0.01 * c.pedal * (rpm / 6500) + (c.boost ? 0.021 : 0));
  if ((a.lastGear !== c.gear && v > 6) || (a.power > 0.75 && c.pedal < 0.1 && rpm > 3250)) {
    a.effect("pop", 0.62);
    set(a.airDump.gain, 0.28, 0.02);
    a.airDump.gain.setTargetAtTime(0, t + 0.047, 0.062);
  }
  a.power = c.pedal;
  a.lastGear = c.gear;
  a.rivals.forEach(({ node, gain, pan }, i) => {
    const other = g.cars[i + 1],
      r = c.b.pointToLocalFrame(other.b.position),
      dist = r.length();
    set(node.playbackRate, clamp(other.rpm / 3050, 0.49, 2.3));
    set(gain.gain, other.dead ? 0 : 0.28 * clamp(6 / (dist + 2) - 0.059, 0, 1));
    set(pan.pan, clamp(r.x / 9, -1, 1));
  });
}

export { AudioEngine };
