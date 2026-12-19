import { view } from "./common.js";
const RATES = [30, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240];

// Frame pacing, the way console games lock 30/60: frames are shown on whole screen refreshes only.
// An uneven rate (say 95 fps on a 144 Hz monitor, or a 60 cap on 144 Hz) puts frames on 1, then 2,
// refreshes, and that uneven rhythm reads as stutter even when the fps counter looks high.
//   pace = number of screen refreshes each game frame stays up (1 = every refresh).
// Modes: 0 Auto (phones lock ~60 to stay cool; computers run at the refresh rate and drop to half
// only while the frame can't keep up), 1 "60" (the refresh divisor nearest 60), 2 Max (every refresh).
export class Pacing {
  constructor() {
    this.hz = 60;
    this.mode = 0;
    this.pace = 1;
    this.deltas = [];
    this.window = [];
    this.work = [];
    this.calm = 0;
    this.lastShown = 0;
    this.prevRaf = 0;
    this.tick = 0;
    try {
      const m = localStorage.getItem("apex.pace");
      this.mode = m === null ? 0 : Math.min(2, Math.max(0, +m || 0));
    } catch {}
  }
  save() {
    try {
      localStorage.setItem("apex.pace", String(this.mode));
    } catch {}
    this.pace = this.base();
  }
  // Pace that holds about 60 fps on this screen: 60/75/90 Hz -> 1, 120/144/165 Hz -> 2, 240 Hz -> 4.
  sixty() {
    return Math.max(1, Math.floor(this.hz / 58));
  }
  base() {
    if (this.mode === 2) return 1;
    if (this.mode === 1 || view.touch) return this.sixty();
    return 1;
  }
  // Called on every animation frame; false = skip this one (the previous frame stays on screen).
  // Frame gaps measure the refresh rate. 30 is there for phones in battery saver (an iPhone in Low Power
  // Mode gives a page 30 frames a second): the game must not mistake that cap for a slow frame and blur
  // the picture. Only an even rhythm counts (a struggling GPU gives ragged gaps). The rate may go down
  // only on menus, which run light; in a race heavy frames stretch the gaps, so there it may only go up
  // (battery saver switched off, or a phone that sped its screen up again).
  admit(t, measuring) {
    const d = t - this.prevRaf;
    this.prevRaf = t;
    if (d > 3 && d < 40) {
      this.deltas.push(d);
      if (this.deltas.length > 90) this.deltas.shift();
      if (this.deltas.length >= 30 && ++this.tick % 10 === 0) {
        const s = [...this.deltas].sort((a, b) => a - b),
          mid = s[s.length >> 1],
          hz = 1000 / mid,
          even = s[Math.floor(s.length * 0.9)] - s[Math.floor(s.length * 0.1)] < mid * 0.15;
        // 30 only on phones: there it is battery saver, while a computer's menu at an even 30 is a GPU
        // that misses every other refresh, which dynamic resolution should still fix.
        const snapped = (view.touch ? RATES : RATES.slice(1)).reduce((a, b) =>
          Math.abs(b - hz) < Math.abs(a - hz) ? b : a,
        );
        if (snapped !== this.hz && Math.abs(snapped - hz) < 4 && even && (measuring || snapped > this.hz)) {
          this.hz = snapped;
          this.pace = this.base();
        }
      }
    }
    if (this.pace <= 1) {
      this.lastShown = t;
      return true;
    }
    const interval = 1000 / this.hz;
    if (t - this.lastShown < (this.pace - 0.5) * interval) return false;
    this.lastShown = t;
    return true;
  }
  // Auto on a computer: watch race frames; too many late frames -> show each frame for one refresh
  // longer (144 -> 72 fps, steady); lots of spare time -> go back up.
  race(frameMs, workMs, gpuMs) {
    if (this.mode !== 0 || view.touch) return;
    const interval = 1000 / this.hz;
    this.window.push(frameMs);
    this.work.push(Math.max(workMs, gpuMs || 0));
    if (this.window.length < Math.max(60, this.hz * 2 / this.pace)) return;
    const late = this.window.filter((f) => f > (this.pace + 0.5) * interval).length / this.window.length;
    const w = [...this.work].sort((a, b) => a - b),
      p90 = w[Math.floor(w.length * 0.9)];
    this.window.length = this.work.length = 0;
    if (late > 0.1 && this.hz / (this.pace + 1) >= 50) {
      this.pace++;
      this.calm = 0;
    } else if (this.pace > 1 && p90 < interval * (this.pace - 1) * 0.6) {
      if (++this.calm >= 3) {
        this.pace--;
        this.calm = 0;
      }
    } else this.calm = 0;
  }
  get fps() {
    return Math.round(this.hz / this.pace);
  }
}
