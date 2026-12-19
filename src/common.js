import * as T from "three";
import * as C from "cannon-es";
// Distances in metres, time in seconds. The local nose points down -Z.
const V = T.Vector3,
  Q = T.Quaternion,
  CV = C.Vec3,
  PI = Math.PI,
  TAU = 2 * PI,
  dt = 1 / 60;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  mix = (a, b, k) => a + (b - a) * k;
const wrap = (s, l) => ((s % l) + l) % l,
  range = (a, b) => mix(a, b, Math.random());
const up = new V(0, 1, 0),
  forward = new V(0, 0, -1);
// The game's own viewport. On a phone held upright the page is turned 90° (style.css html.turned),
// so w/h are swapped and every layout and camera read here instead of innerWidth/innerHeight.
const view = { w: innerWidth, h: innerHeight, touch: false, turned: false };
function measure() {
  const root = document.documentElement,
    W = innerWidth,
    H = innerHeight,
    touch = matchMedia("(pointer: coarse)").matches || (navigator.maxTouchPoints > 0 && Math.min(W, H) < 600);
  view.touch = touch;
  view.turned = touch && H > W;
  view.w = view.turned ? H : W;
  view.h = view.turned ? W : H;
  root.style.setProperty("--vw", view.w / 100 + "px");
  root.style.setProperty("--vh", view.h / 100 + "px");
  const c = root.classList;
  c.toggle("touch", touch);
  c.toggle("turned", view.turned);
  c.toggle("portrait", view.w <= view.h);
  c.toggle("w1000", view.w <= 1000);
  c.toggle("w760", view.w <= 760);
  c.toggle("h560", view.h <= 560);
  c.toggle("h550", view.h <= 550);
  return view;
}
measure();
// Phones: go fullscreen and lock landscape on a tap (Android Chrome and most others; iPhone ignores it
// and falls back to the turned page above).
function landscapeLock() {
  if (!view.touch) return;
  const d = document,
    el = d.documentElement,
    lock = () => screen.orientation?.lock?.("landscape").catch(() => {});
  if (d.fullscreenElement || d.webkitFullscreenElement) return lock();
  const go = el.requestFullscreen
    ? el.requestFullscreen({ navigationUI: "hide" })
    : el.webkitRequestFullscreen?.();
  Promise.resolve(go).then(lock, () => {});
}
export { T, C, V, Q, CV, PI, TAU, dt, clamp, mix, wrap, range, up, forward, view, measure, landscapeLock };
