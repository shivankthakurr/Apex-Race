import { PI, clamp, mix, view } from "./common.js";
// Phone steering for the left thumb, in three styles the player picks in Controls:
//   arrows : two big ◀ ▶ buttons (digital, they press the same keys as A / D),
//   wheel  : an on-screen steering wheel turned with one finger, springing back when let go,
//   tilt   : turn the phone itself like a steering wheel (device orientation, needs an HTTPS page).
// Wheel and tilt give an analog value in -1..1 (positive = left, like the keyboard).
const MODES = ["arrows", "wheel", "tilt"],
  NAMES = { arrows: "Arrows", wheel: "Steering wheel", tilt: "Tilt (gyro)" },
  LOCK = 140; // wheel degrees at full lock
const wheelSvg = (cls) =>
  '<svg class="' +
  cls +
  '" viewBox="0 0 100 100" fill="none" stroke-linecap="round">' +
  '<circle cx="50" cy="50" r="42" stroke="#0a0c15b0" stroke-width="15"/>' +
  '<circle cx="50" cy="50" r="42" stroke="#ffffffd0" stroke-width="7"/>' +
  '<path d="M8 50h22M70 50h22M50 70v22" stroke="#ffffffd0" stroke-width="7"/>' +
  '<circle cx="50" cy="50" r="13" fill="#0a0c15d8" stroke="#ffffffd0" stroke-width="4"/>' +
  '<path d="M50 4v12" stroke="#d4ff35" stroke-width="8"/></svg>';
class TouchControls {
  constructor(g) {
    this.g = g;
    this.steer = 0;
    this.angle = 0; // wheel rotation in degrees, positive = clockwise = right
    this.spin = 0; // its angular speed
    this.finger = 0; // where the finger has turned it to
    this.held = null;
    this.tiltRaw = null;
    this.tiltSmooth = 0;
    this.center = 0;
    this.arrow = 0; // arrow steering, eased in while held
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem("apex.touch")) || {};
    } catch {}
    this.mode = MODES.includes(saved.mode) ? saved.mode : "arrows";
    this.sense = clamp(Number(saved.sense) || 5, 1, 10);
    const pad = $("padL");
    pad.innerHTML =
      '<div class="arrows"><button data-bind="KeyA">◀</button><button data-bind="KeyD">▶</button></div>' +
      '<div id="wheel">' +
      wheelSvg("big") +
      '<button id="hornHub" data-bind="KeyN" aria-label="Horn"></button></div>' +
      '<div id="tiltBox"><div id="tiltDial">' +
      wheelSvg("small") +
      '</div><button class="util" id="recenter">Center</button></div>' +
      '<div class="extras"><button class="util" id="lightsKey" data-key="KeyL">LIGHTS</button>' +
      '<button class="util" id="hornKey" data-bind="KeyN">HORN</button></div>';
    // The horn in the wheel's hub must not also grab the wheel.
    $("hornHub").addEventListener("pointerdown", (e) => e.stopPropagation());
    this.wheel = $("wheel");
    this.dial = $("wheel").firstChild;
    this.small = $("tiltDial").firstChild;
    this.grip();
    $("recenter").onclick = () => this.recenter(true);
    addEventListener("deviceorientation", (e) => {
      if (e.beta === null || e.beta === undefined) return;
      // sin(beta) is the height of the phone's long axis above the horizon: it stays smooth however the
      // phone is held (upright like a wheel or tipped back), and is the same on Android and iPhone.
      this.tiltRaw = Math.sin((e.beta * PI) / 180);
    });
    this.apply();
  }
  save() {
    try {
      localStorage.setItem("apex.touch", JSON.stringify({ mode: this.mode, sense: this.sense }));
    } catch {}
  }
  apply() {
    const t = $("touch");
    for (const m of MODES) t.classList.toggle("m-" + m, m === this.mode);
    document.documentElement.dataset.steer = this.mode;
    this.steer = this.angle = this.spin = this.finger = 0;
    if (this.g.pads) this.g.pads.needLayout = true;
    this.g.keys.delete("KeyA");
    this.g.keys.delete("KeyD");
  }
  // One finger on the wheel turns it by the angle swept around its centre. Angles between two touch
  // points are the same on the turned page, so this also works with the phone held upright.
  grip() {
    const w = this.wheel,
      at = (e) => {
        const r = w.getBoundingClientRect();
        return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / PI;
      };
    w.onpointerdown = (e) => {
      e.preventDefault();
      w.setPointerCapture(e.pointerId);
      this.held = { id: e.pointerId, last: at(e) };
      this.finger = this.angle;
      w.classList.add("on");
    };
    w.onpointermove = (e) => {
      if (!this.held || this.held.id !== e.pointerId) return;
      const a = at(e);
      let d = a - this.held.last;
      d -= 360 * Math.round(d / 360);
      this.held.last = a;
      this.finger = clamp(this.finger + d, -LOCK, LOCK);
    };
    w.onlostpointercapture = w.onpointercancel = () => {
      this.held = null;
      w.classList.remove("on");
    };
  }
  // Which way the long axis tips for a right turn depends on which side the phone's top is on.
  side() {
    if (view.turned) return -1; // the turned page is read with the phone's top on the left
    let a = screen.orientation?.angle;
    if (a === undefined) a = window.orientation ?? 90;
    a = ((a % 360) + 360) % 360;
    return a === 270 ? 1 : -1;
  }
  // Arrows: holding ◀ or ▶ turns the wheel in gradually instead of snapping to full lock, like mobile racing
  // games. The 1-10 sensitivity sets both how far it turns and how fast: 1 = gentle (40% lock, slow),
  // 5 = the car's normal feel, 10 = sharp (full lock almost at once). Letting go returns it quickly.
  arrowSteer(dt) {
    const keys = this.g.keys,
      want = +(keys.has("KeyA") || keys.has("ArrowLeft")) - +(keys.has("KeyD") || keys.has("ArrowRight")),
      goal = want * (0.33 + this.sense * 0.067),
      rate = 0.7 + this.sense * 0.45,
      back = goal === 0 || Math.sign(goal) !== Math.sign(this.arrow),
      step = (back ? rate * 2.5 : rate) * dt;
    this.arrow += clamp(goal - this.arrow, -step, step);
    return this.arrow;
  }
  tiltLimit() {
    return Math.sin(((44 - this.sense * 3.2) * PI) / 180); // sensitivity 1 → 41°, 10 → 12° for full lock
  }
  recenter(say) {
    if (this.tiltRaw === null) {
      if (say) this.g.hud.notice(this.tiltProblem() || "Tilt the phone once, then tap Center");
      return;
    }
    this.center = this.side() * this.tiltRaw;
    if (say) this.g.hud.notice("Steering centred");
  }
  tiltProblem() {
    if (!window.isSecureContext) return "Tilt needs the https:// link of the game";
    if (!("DeviceOrientationEvent" in window)) return "This phone has no tilt sensor";
    return "";
  }
  // iPhone asks once, and only from a tap.
  async permit() {
    const D = window.DeviceOrientationEvent;
    if (this.mode !== "tilt" || !D || typeof D.requestPermission !== "function" || this.granted) return;
    try {
      this.granted = (await D.requestPermission()) === "granted";
    } catch {}
  }
  begin() {
    this.angle = this.spin = this.finger = this.steer = this.tiltSmooth = this.arrow = 0;
    if (this.mode === "tilt") this.recenter(false);
  }
  update(real) {
    if (!view.touch) return 0;
    let target = 0;
    if (this.mode === "arrows") target = this.arrowSteer(Math.min(real, 1 / 20));
    else if (this.mode === "wheel") {
      // The wheel is a mass on a spring: stiff behind the finger, and when let go it self-centres with a
      // small overshoot, like a real car's wheel.
      const k = this.held ? 1100 : 190,
        c = 2 * (this.held ? 0.9 : 0.55) * Math.sqrt(k),
        goal = this.held ? this.finger : 0,
        n = 4,
        h = Math.min(real, 1 / 30) / n;
      for (let i = 0; i < n; i++) {
        this.spin += (k * (goal - this.angle) - c * this.spin) * h;
        this.angle += this.spin * h;
      }
      if (!this.held && Math.abs(this.angle) < 0.05 && Math.abs(this.spin) < 0.5) this.angle = this.spin = 0;
      const limit = 150 - this.sense * 9; // sensitivity 1 → 141°, 10 → 60° of turn for full lock
      target = clamp(-this.angle / limit, -1, 1);
      this.dial.style.transform = "rotate(" + this.angle.toFixed(1) + "deg)";
    } else if (this.mode === "tilt" && this.tiltRaw !== null) {
      let k = (this.side() * this.tiltRaw - this.center) / this.tiltLimit();
      k = Math.sign(k) * Math.max(0, Math.abs(k) - 0.05) / 0.95; // small dead zone around the middle
      this.tiltSmooth = mix(this.tiltSmooth, clamp(k, -1, 1), 1 - Math.exp(-real * 18));
      target = this.tiltSmooth; // right end down → negative → right turn
      this.small.style.transform = "rotate(" + (-this.tiltSmooth * 90).toFixed(1) + "deg)";
    }
    this.steer = target;
    return target;
  }
  // Settings card, opened from Controls on a phone.
  settingsHtml() {
    const tip =
      this.mode === "tilt"
        ? this.tiltProblem() ||
          "Hold the phone like a steering wheel and tip it left or right. Tap Center on the race screen if the car pulls to one side."
        : this.mode === "wheel"
          ? "Put your left thumb on the wheel and turn it. Let go and it returns to the middle."
          : "Hold ◀ or ▶ with your left thumb: the longer you hold, the more the car turns.";
    return (
      '<div class="steerPick">' +
      MODES.map(
        (m) =>
          '<button class="chip' +
          (m === this.mode ? " active" : "") +
          '" data-mode="' +
          m +
          '">' +
          NAMES[m] +
          "</button>",
      ).join("") +
      "</div>" +
      '<label class="entry">Steering sensitivity <b id="senseVal">' +
      this.sense +
      '</b><input type="range" min="1" max="10" step="1" id="sense" value="' +
      this.sense +
      '"></label>' +
      '<p class="tip">1 = gentle, slow turn-in · 10 = sharp, instant</p>' +
      '<p class="tip">' +
      tip +
      "</p>" +
      '<div class="entry">Gas · Brake · Nitro · Drift<span>Right thumb</span></div>'
    );
  }
  bind(refresh) {
    for (const b of document.querySelectorAll(".steerPick [data-mode]"))
      b.onclick = async () => {
        this.mode = b.dataset.mode;
        await this.permit();
        this.save();
        this.apply();
        refresh();
      };
    const s = $("sense");
    if (s)
      s.oninput = () => {
        this.sense = Number(s.value);
        if ($("senseVal")) $("senseVal").textContent = s.value;
        this.save();
      };
  }
}
export { TouchControls };
