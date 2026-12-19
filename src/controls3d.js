import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { T, PI, clamp, view } from "./common.js";
// Phone controls drawn as real 3D objects on their own transparent canvas: a steering wheel, hinged
// Gas and Brake pedals, a Nitro push button, a Drift handbrake lever and keycaps for R / V / Pause.
// The DOM buttons underneath stay as invisible touch areas; each 3D part sits exactly on its button.
// Every part moves on a spring-damper (press, overshoot, settle), and the canvas only redraws while
// something is still moving.
//
// Scene units are CSS pixels: a perspective camera is placed so that the plane z = 0 maps 1:1 onto the
// game's viewport, so a part built from its button's rectangle covers that rectangle, and parts near
// the screen edges show their inner sides like real objects seen from the middle of the screen.
const FOV = 24,
  INK = "#f4f6ef",
  ACID = 0xd4ff35,
  RED = 0xff4a2b,
  CYAN = 0x45e3ff;
// Virtual-viewport rectangle of an element (the page may be turned 90° on an upright phone).
function rectOf(el) {
  const r = el.getBoundingClientRect();
  if (!view.turned) return { x: r.left, y: r.top, w: r.width, h: r.height };
  return { x: r.top, y: view.h - r.right, w: r.height, h: r.width };
}
function labelTexture(text, px, color = INK, weight = 900, italic = true) {
  const c = document.createElement("canvas"),
    k = 4,
    x = c.getContext("2d");
  x.font = (italic ? "italic " : "") + weight + " " + px * k + "px Arial, Helvetica, sans-serif";
  c.width = Math.ceil(x.measureText(text).width + px * k * 0.6);
  c.height = Math.ceil(px * k * 1.5);
  x.font = (italic ? "italic " : "") + weight + " " + px * k + "px Arial, Helvetica, sans-serif";
  x.fillStyle = color;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(text, c.width / 2, c.height / 2 + px * k * 0.04);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, w: c.width / k, h: c.height / k };
}
// A flat text decal, sized in pixels, facing the camera.
function decal(text, px, color, weight, italic) {
  const l = labelTexture(text, px, color, weight, italic);
  const m = new T.Mesh(
    new T.PlaneGeometry(l.w, l.h),
    new T.MeshBasicMaterial({ map: l.tex, transparent: true, depthWrite: false, toneMapped: false }),
  );
  m.renderOrder = 2;
  return m;
}
const shadowTex = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d"),
    g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, "rgba(0,0,0,.28)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(c);
})();
function shadow(w, h) {
  const m = new T.Mesh(
    new T.PlaneGeometry(w, h),
    new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, toneMapped: false }),
  );
  m.renderOrder = -1;
  return m;
}
// Underdamped spring: x follows target with a little overshoot, like a real sprung button.
class Spring {
  constructor(k, zeta) {
    this.k = k;
    this.c = 2 * zeta * Math.sqrt(k);
    this.x = 0;
    this.v = 0;
  }
  step(target, dt) {
    const n = 4,
      h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (this.k * (target - this.x) - this.c * this.v) * h;
      this.x += this.v * h;
    }
    return Math.abs(target - this.x) > 5e-4 || Math.abs(this.v) > 5e-3;
  }
}
class Controls3D {
  constructor(g) {
    this.g = g;
    this.parts = [];
    this.needLayout = true;
    this.dirty = true;
    this.bound = new WeakSet();
  }
  // The second WebGL canvas is only made on a touch screen, the first time the race HUD shows.
  init() {
    this.tried = true;
    const canvas = document.createElement("canvas");
    canvas.id = "pads";
    $("touch").before(canvas);
    try {
      this.r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      canvas.remove();
      return; // no second context: the flat DOM buttons stay visible
    }
    const r = this.r;
    r.setClearColor(0x000000, 0);
    r.toneMapping = T.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.outputColorSpace = T.SRGBColorSpace;
    this.scene = new T.Scene();
    const pm = new T.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    this.scene.environmentIntensity = 0.85;
    pm.dispose();
    const key = new T.DirectionalLight(0xfff3e2, 2.2);
    key.position.set(-0.55, 0.9, 1.25);
    const rim = new T.DirectionalLight(0x9fdcff, 1.1);
    rim.position.set(0.8, -0.2, 0.4);
    this.scene.add(key, rim, new T.HemisphereLight(0xdfe8ff, 0x20242e, 0.55));
    this.camera = new T.PerspectiveCamera(FOV, 1, 1, 10000);
    this.mat = {
      body: new T.MeshPhysicalMaterial({
        color: 0x1d2231,
        metalness: 0.55,
        roughness: 0.34,
        clearcoat: 0.9,
        clearcoatRoughness: 0.22,
      }),
      socket: new T.MeshStandardMaterial({ color: 0x0b0d13, metalness: 0.3, roughness: 0.6 }),
      rubber: new T.MeshStandardMaterial({ color: 0x15171d, metalness: 0, roughness: 0.82 }),
      grip: new T.MeshPhysicalMaterial({ color: 0x191b22, metalness: 0, roughness: 0.62, sheen: 0.4 }),
      metal: new T.MeshStandardMaterial({ color: 0xc3cad6, metalness: 1, roughness: 0.24 }),
      spoke: new T.MeshStandardMaterial({ color: 0x2a303d, metalness: 0.85, roughness: 0.3 }),
    };
    this.glow = (hex) =>
      new T.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.7, roughness: 0.35, metalness: 0.1 });
    document.documentElement.classList.add("pads3d");
    this.ok = true;
  }
  visible() {
    return this.ok && view.touch && !$("hud").hidden && this.shown;
  }
  // Rebuild every part from the current button rectangles (on resize, mode change or a new race).
  layout() {
    this.needLayout = false;
    this.shown = getComputedStyle($("touch")).display !== "none";
    if (!this.shown) return;
    const w = view.w,
      h = view.h,
      r = this.r;
    r.setPixelRatio(Math.min(devicePixelRatio, 1.5)); // see-through controls stay sharp enough at 1.5x and cost far less
    r.setSize(w, h, false);
    const cam = this.camera;
    cam.aspect = w / h;
    cam.position.set(0, 0, h / 2 / Math.tan((FOV * PI) / 360));
    cam.near = 10;
    cam.far = cam.position.z * 2;
    cam.updateProjectionMatrix();
    for (const p of this.parts) {
      this.scene.remove(p.root);
      p.root.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && o.material.map && o.material.map !== shadowTex) o.material.map.dispose();
      });
    }
    this.parts = [];
    const add = (el, kind, extra) => {
      if (!el || !el.offsetParent) return;
      const rc = rectOf(el);
      if (rc.w < 4 || rc.h < 4) return;
      const part = this["make_" + kind](rc, extra);
      part.el = el;
      part.kind = kind;
      part.root.position.set(rc.x + rc.w / 2 - w / 2, h / 2 - (rc.y + rc.h / 2), 0);
      this.scene.add(part.root);
      this.parts.push(part);
      if (!this.bound.has(el)) {
        this.bound.add(el);
        el.addEventListener("pointerdown", () => (el._down = true));
        for (const ev of ["pointerup", "pointercancel", "pointerleave", "lostpointercapture"])
          el.addEventListener(ev, () => (el._down = false));
      }
    };
    for (const b of document.querySelectorAll("#touch [data-bind]")) {
      const k = b.dataset.bind;
      if (k === "KeyW") add(b, "pedal", { color: ACID, text: "GAS", ribs: 6 });
      else if (k === "KeyS") add(b, "pedal", { color: RED, text: "BRAKE", ribs: 4 });
      else if (k === "ShiftLeft") add(b, "nitro");
      else if (k === "Space") add(b, "lever");
      else if (k === "KeyN") {
        if (b.id === "hornKey") add(b, "key", { text: "HORN", small: true, accent: 0xffb13b });
      }
      else add(b, "key", { arrow: k === "KeyA" ? -1 : 1 });
    }
    for (const b of document.querySelectorAll("#touch [data-key]"))
      add(b, "key", { text: b.textContent.trim(), small: true, accent: b.id === "lightsKey" ? 0xfff0a8 : 0 });
    add($("recenter"), "key", { text: "CENTER", small: true, accent: ACID });
    add($("wheel"), "wheel", { size: 1 });
    add($("tiltDial"), "wheel", { size: 0.62, mini: true });
    this.dirty = true;
  }
  // Generic keycap in a socket; arrow keys carry an extruded chevron.
  make_key(rc, o) {
    const root = new T.Group(),
      cap = new T.Group(),
      s = Math.min(rc.w, rc.h),
      d = s * 0.2,
      cw = rc.w * 0.86,
      ch = rc.h * 0.86;
    const socket = new T.Mesh(
      new RoundedBoxGeometry(rc.w * 0.98, rc.h * 0.98, d * 0.5, 4, Math.min(s * 0.2, d * 0.24)),
      this.mat.socket,
    );
    socket.position.z = -d * 0.35;
    const body = new T.Mesh(new RoundedBoxGeometry(cw, ch, d, 5, Math.min(s * 0.17, d * 0.48)), this.mat.body);
    cap.add(body);
    const accent = new T.Mesh(
      new RoundedBoxGeometry(cw * 0.5, Math.max(2, ch * 0.05), 2, 2, 0.9),
      this.glow(o.accent || (o.arrow ? ACID : 0xffffff)),
    );
    accent.position.set(0, -ch * 0.36, d / 2 + 0.6);
    cap.add(accent);
    if (o.arrow) {
      const a = s * 0.2,
        shape = new T.Shape();
      shape.moveTo(-a * 0.55, a);
      shape.lineTo(a * 0.65, 0);
      shape.lineTo(-a * 0.55, -a);
      shape.lineTo(-a * 0.55, -a * 0.45);
      shape.lineTo(a * 0.05, 0);
      shape.lineTo(-a * 0.55, a * 0.45);
      const chevron = new T.Mesh(
        new T.ExtrudeGeometry(shape, {
          depth: s * 0.05,
          bevelEnabled: true,
          bevelThickness: s * 0.025,
          bevelSize: s * 0.022,
          bevelSegments: 3,
        }),
        this.glow(ACID),
      );
      chevron.geometry.center();
      chevron.scale.x = o.arrow;
      chevron.position.set(0, ch * 0.04, d / 2 + s * 0.04);
      cap.add(chevron);
    } else if (o.text) {
      // Upright letters for symbols (the pause bars would lean into "//" in italics).
      const sym = !/^[A-Z]{2,}$/.test(o.text),
        t = decal(o.text, Math.min(ch * 0.36, (cw * 0.9) / Math.max(1, o.text.length * 0.62)), INK, 900, !sym);
      t.position.set(0, ch * 0.05, d / 2 + 0.8);
      cap.add(t);
    }
    const sh = shadow(rc.w * 1.25, rc.h * 1.25);
    sh.position.set(s * 0.06, -s * 0.1, -d * 0.62);
    root.add(sh, socket, cap);
    return { root, cap, accent: accent.material, spring: new Spring(700, 0.32), depth: d };
  }
  // Pedal plate hinged at its foot; pressing swings the top away from the driver.
  make_pedal(rc, o) {
    const root = new T.Group(),
      hinge = new T.Group(),
      pw = rc.w * 0.84,
      ph = rc.h * 0.86,
      t = Math.min(pw * 0.11, 9);
    hinge.position.y = -ph / 2;
    const plate = new T.Mesh(new RoundedBoxGeometry(pw, ph, t, 5, Math.min(t * 0.48, pw * 0.14)), this.mat.body);
    plate.position.y = ph / 2;
    hinge.add(plate);
    const ribs = o.ribs,
      span = ph * 0.6;
    for (let i = 0; i < ribs; i++) {
      const rib = new T.Mesh(
        new RoundedBoxGeometry(pw * 0.74, Math.max(2.5, (span / ribs) * 0.42), t * 0.36, 2, 1.1),
        this.mat.rubber,
      );
      rib.position.set(0, ph * 0.3 + (i + 0.5) * (span / ribs), t / 2 + t * 0.12);
      hinge.add(rib);
    }
    const strip = new T.Mesh(new RoundedBoxGeometry(pw * 0.8, Math.max(3, ph * 0.045), t * 0.3, 2, 1.2), this.glow(o.color));
    strip.position.set(0, ph * 0.13, t / 2 + 0.6);
    hinge.add(strip);
    const label = decal(o.text, Math.min(pw * 0.22, ph * 0.1), INK);
    label.position.set(0, ph * 0.2, t / 2 + 1.2); // the word sits under the ribs
    hinge.add(label);
    const pin = new T.Mesh(new T.CylinderGeometry(t * 0.32, t * 0.32, pw * 0.7, 20), this.mat.metal);
    pin.rotation.z = PI / 2;
    pin.position.set(0, 0, -t * 0.1);
    const mount = new T.Mesh(new RoundedBoxGeometry(pw * 0.86, t * 1.3, t * 1.4, 3, t * 0.3), this.mat.socket);
    mount.position.set(0, -ph / 2 - t * 0.2, -t * 0.4);
    pin.position.y = -ph / 2;
    const sh = shadow(rc.w * 1.3, rc.h * 1.2);
    sh.position.set(rc.w * 0.06, -rc.h * 0.06, -t * 1.6);
    root.add(sh, mount, pin, hinge);
    return { root, hinge, accent: strip.material, spring: new Spring(520, 0.34), rest: -0.14, travel: 0.32 };
  }
  // Round push button with a glowing ring that shows how much nitro is left.
  make_nitro(rc) {
    const root = new T.Group(),
      cap = new T.Group(),
      rad = Math.min(rc.w, rc.h) * 0.42,
      d = rad * 0.38;
    const bezel = new T.Mesh(new T.CylinderGeometry(rad * 1.16, rad * 1.22, d * 0.5, 48), this.mat.socket);
    bezel.rotation.x = PI / 2;
    bezel.position.z = -d * 0.3;
    const ring = new T.Mesh(new T.TorusGeometry(rad * 1.06, rad * 0.06, 12, 64), this.glow(CYAN));
    ring.position.z = -d * 0.02;
    const body = new T.Mesh(new T.CylinderGeometry(rad, rad, d, 48), this.mat.body);
    body.rotation.x = PI / 2;
    const face = new T.Mesh(new T.CylinderGeometry(rad * 0.8, rad * 0.86, d * 0.16, 48), this.glow(CYAN));
    face.material.emissiveIntensity = 0.25;
    face.material.color.setHex(0x0f3a48);
    face.rotation.x = PI / 2;
    face.position.z = d / 2 + d * 0.06;
    const t = decal("NITRO", rad * 0.36, INK);
    t.position.z = d / 2 + d * 0.16;
    cap.add(body, face, t);
    const sh = shadow(rad * 3, rad * 3);
    sh.position.set(rad * 0.15, -rad * 0.22, -d * 0.6);
    root.add(sh, bezel, ring, cap);
    return { root, cap, accent: ring.material, face: face.material, spring: new Spring(760, 0.3), depth: d };
  }
  // Handbrake lever: pulled back while Drift is held.
  make_lever(rc) {
    const root = new T.Group(),
      arm = new T.Group(),
      bw = rc.w * 0.9,
      bh = rc.h * 0.22,
      aw = rc.w * 0.34,
      ah = rc.h * 0.62;
    const base = new T.Mesh(new RoundedBoxGeometry(bw, bh, aw * 0.9, 4, Math.min(bh, aw) * 0.3), this.mat.socket);
    base.position.y = -rc.h / 2 + bh / 2;
    const slot = new T.Mesh(new RoundedBoxGeometry(aw * 0.7, bh * 0.5, 2, 2, 0.8), this.mat.rubber);
    slot.position.set(0, base.position.y + bh * 0.12, aw * 0.45 + 0.5);
    arm.position.set(0, base.position.y + bh * 0.1, 0);
    const shaft = new T.Mesh(new RoundedBoxGeometry(aw * 0.62, ah, aw * 0.62, 4, aw * 0.25), this.mat.metal);
    shaft.position.y = ah / 2;
    const grip = new T.Mesh(new T.CapsuleGeometry(aw * 0.5, ah * 0.32, 6, 20), this.mat.grip);
    grip.position.y = ah * 0.86;
    const knob = new T.Mesh(new T.CylinderGeometry(aw * 0.3, aw * 0.3, aw * 0.3, 24), this.glow(ACID));
    knob.position.y = ah * 0.86 + ah * 0.16 + aw * 0.5;
    arm.add(shaft, grip, knob);
    const t = decal("DRIFT", Math.min(bw * 0.2, bh * 0.42), INK);
    t.position.set(0, base.position.y - bh * 0.05, aw * 0.45 + 1.5);
    const sh = shadow(rc.w * 1.4, rc.h * 1.15);
    sh.position.set(rc.w * 0.08, -rc.h * 0.05, -aw);
    root.add(sh, base, slot, arm, t);
    return { root, arm, accent: knob.material, spring: new Spring(420, 0.36), rest: 0.16, travel: -0.6 };
  }
  // Racing steering wheel tilted back on its column; it turns with the player's finger (or the tilt).
  make_wheel(rc, o) {
    const root = new T.Group(),
      tilt = new T.Group(),
      spin = new T.Group(),
      R = Math.min(rc.w, rc.h) * 0.4,
      tube = R * (o.mini ? 0.13 : 0.115);
    tilt.rotation.x = -0.18;
    const rim = new T.Mesh(new T.TorusGeometry(R, tube, 20, 96), this.mat.grip);
    const stitch = new T.Mesh(new T.TorusGeometry(R, tube * 1.02, 6, 96, PI * 0.5), this.mat.rubber);
    stitch.rotation.z = PI * 0.25;
    const mark = new T.Mesh(new RoundedBoxGeometry(tube * 1.1, tube * 2.4, tube * 2.3, 3, tube * 0.35), this.glow(ACID));
    mark.position.y = R;
    const spoke = (angle, len) => {
      const s = new T.Mesh(new RoundedBoxGeometry(len, tube * 1.8, tube * 0.95, 3, tube * 0.45), this.mat.spoke);
      s.position.set((Math.cos(angle) * len) / 2, (Math.sin(angle) * len) / 2, -tube * 0.2);
      s.rotation.z = angle;
      return s;
    };
    const hubR = R * 0.3;
    const hub = new T.Mesh(new T.CylinderGeometry(hubR, hubR * 1.08, tube * 2.4, 40), this.mat.body);
    hub.rotation.x = PI / 2;
    hub.position.z = tube * 0.2;
    // Hub cap = horn pad: it presses in while the horn sounds.
    const press = new T.Group();
    press.position.z = tube * 1.9;
    const cap = new T.Mesh(new T.CylinderGeometry(hubR * 0.8, hubR * 0.84, tube * 0.7, 40), this.mat.body);
    cap.rotation.x = PI / 2;
    press.add(cap);
    let hornGlow = null;
    if (!o.mini) {
      const ring = new T.Mesh(new T.TorusGeometry(hubR * 0.82, tube * 0.12, 8, 48), this.glow(0xffb13b));
      ring.position.z = tube * 0.36;
      hornGlow = ring.material;
      const logo = decal("HORN", hubR * 0.36, INK);
      logo.position.z = tube * 0.4;
      press.add(ring, logo);
    }
    spin.add(rim, stitch, mark, spoke(-0.12, R * 0.98), spoke(PI + 0.12, R * 0.98), spoke(-PI / 2, R * 0.98), hub, press);
    const column = new T.Mesh(new T.CylinderGeometry(R * 0.1, R * 0.14, R * 0.5, 24), this.mat.socket);
    column.rotation.x = PI / 2;
    column.position.z = -R * 0.32;
    tilt.add(column, spin);
    const sh = shadow(R * 2.8, R * 2.4);
    sh.position.set(R * 0.12, -R * 0.2, -R * 0.9);
    root.add(sh, tilt);
    return {
      root,
      spin,
      press,
      hornGlow,
      depth: tube,
      mini: o.mini,
      accent: mark.material,
      angle: 0,
      spring: new Spring(760, 0.32),
    };
  }
  update(real) {
    if (!this.tried && view.touch && !$("hud").hidden) this.init();
    if (!this.ok) return;
    if (this.needLayout && view.touch && !$("hud").hidden) this.layout();
    if (!this.visible()) return;
    const g = this.g,
      dt = clamp(real, 0, 1 / 30) || 1 / 60;
    let moving = this.dirty;
    for (const p of this.parts) {
      const el = p.el;
      if (p.kind === "wheel") {
        const a = p.mini ? -g.touch.tiltSmooth * 90 : g.touch.angle;
        if (Math.abs(a - p.angle) > 0.05) moving = true;
        p.angle = a;
        p.spin.rotation.z = (-a * PI) / 180;
        if (p.hornGlow) {
          const hub = $("hornHub"),
            down = hub.classList.contains("on");
          if (p.spring.step(down ? 1 : 0, dt)) moving = true;
          p.press.position.z = p.depth * (1.9 - 0.45 * p.spring.x);
          p.hornGlow.emissiveIntensity = 0.4 + 2 * clamp(p.spring.x, 0, 1.2);
        }
        continue;
      }
      const down = el.classList.contains("on") || el._down;
      if (p.spring.step(down ? 1 : 0, dt)) moving = true;
      const x = p.spring.x;
      if (p.kind === "key" || p.kind === "nitro") {
        p.cap.position.z = -p.depth * 0.42 * x;
        p.cap.scale.setScalar(1 - 0.03 * x);
      } else if (p.kind === "pedal") p.hinge.rotation.x = p.rest - p.travel * x;
      else if (p.kind === "lever") p.arm.rotation.x = p.rest + p.travel * x;
      p.accent.emissiveIntensity = 0.55 + 1.9 * clamp(x, 0, 1.2);
      if (el.id === "lightsKey") p.accent.emissiveIntensity = (g.lightsOn() ? 2.4 : 0.15) + 1.2 * clamp(x, 0, 1);
      if (p.kind === "nitro") {
        const tank = g.player.nitro,
          burn = g.player.boost ? 0.5 + 0.5 * Math.sin(g.elapsed * 22) : 0;
        p.accent.emissiveIntensity = 0.15 + 1.6 * tank + 1.4 * burn;
        p.face.emissiveIntensity = 0.2 + 0.9 * tank * (0.4 + burn);
        if (g.player.boost || Math.abs(tank - (p.tank ?? -1)) > 0.004) moving = true;
        p.tank = tank;
      }
    }
    if (!moving) return;
    this.dirty = false;
    this.r.render(this.scene, this.camera);
  }
}
export { Controls3D };
