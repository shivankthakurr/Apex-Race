import { Greenery, sceneryTextures } from "./landscape.js";
import { air, carFinish } from "./atmosphere.js";
import { V, Q, PI, dt, clamp, mix, range, up, forward, view, measure, landscapeLock } from "./common.js";
import { Car, Track, worldForRace } from "./physics.js";
import { landscape, setupSky, lighting } from "./scene.js";
import { Pacing } from "./pacing.js";
import { Pickups } from "./pickups.js";
import { graphics, size, warm, sunFollow, showcase } from "./render.js";
import { Coupe, Cockpit } from "./car.js";
import { loadDome, Climate, landmarks } from "./climate.js";
import { District, districtModels } from "./district.js";
import { Garage } from "./garage.js";
import { ParticleSystem, DamageSystem, CrashReplay } from "./damage.js";
import { AudioEngine } from "./audio.js";
import { HUD, textAt, clockTime } from "./hud.js";
import { TouchControls } from "./touch.js";
import { Controls3D } from "./controls3d.js";
class Game {
  constructor(lib, hdr, audio,maps) {this.maps=maps;
    this.world = worldForRace();
    this.cars = [];
    this.keys = new Set();
    this.pad = {};
    this.cameraMode = 0;
    this.assists = true;
    this.manual = false;
    this.free = false;
    graphics(this);
    this.track = new Track(this);
    landscape(this);
    setupSky(this);
    loadDome(this, hdr);air(this);
    landmarks(this);
    
    const names = ["You", "Nova", "Echo", "Blaze", "Ion"];
    [0xff3a05, 0x00afff, 0xf9bb05, 0x9541f5, 0x2be1aa].forEach((color, id) => {
      const c = new Car(this, id, color, names[id]);
      this.cars.push(c);
      c.model = new Coupe(c);
    });
    this.player = this.cars[0];
    this.district = new District(this, lib);
    this.greenery=new Greenery(this,lib);
    this.climate = new Climate(this);carFinish(this);
    this.cockpit = new Cockpit(this);
    this.garage = new Garage(this);
    this.particles = new ParticleSystem(this);
    this.damage = new DamageSystem(this);
    this.replay = new CrashReplay(this);
    this.audio = new AudioEngine(audio);
    this.hud = new HUD(this);
    this.pickups = new Pickups(this);
    this.touch = new TouchControls(this);
    this.touchSteer = 0;
    try {
      this.showFps = localStorage.getItem("apex.fps") === "1";
    } catch {}
    this.pacing = new Pacing();
    this.pads = new Controls3D(this);
    this.inputs();
    size(this);
    lighting(this, false);
    this.home();
    this.render(0);
    this.dirty = false;
    $("free").disabled = $("garage").disabled = $("start").disabled = false;
    textAt("startLabel", "Start Race");
    this.last = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }
  home() {
    this.free = false;
    this.state = "home";
    this.reset();
    this.audio.active(false);
    this.dirty = true;
    $("home").hidden = false;
    $("hud").hidden = $("overlay").hidden = true;
  }
  reset() {
    this.damage.clear();
    this.replay.clear();
    this.particles.pool.forEach((a) => (a.life = 0));
    this.impactTime = this.shake = this.red = this.slow = this.accumulator = this.tick = this.elapsed = 0;
    this.snap = true;
    this.hud.notice("", 0);
    this.hud.streaks(0, false);
    $("hit").style.opacity = 0;
    this.keys.clear();
    this.bulbs.forEach((m) => m.color.set(0x461617));
    for (const c of this.cars) {
      c.restart();
      c.model.root.visible = !c.id || this.state !== "home";
      c.model.sync(1);
    }
    this.district.reset(this.free);
    this.climate.skids.count = this.climate.index = 0;
    this.climate.snapWet = true;
    for (const { p, b } of this.track.cones) {
      b.wakeUp();
      b.position.copy(p);
      b.position.y = 0.32;
      b.quaternion.set(0, 0, 0, 1);
      b.velocity.setZero();
      b.angularVelocity.setZero();
      b.aabbNeedsUpdate = true;
    }
  }
  begin(free = false) {
    this.free = free;
    this.state = "count";
    this.reset();
    this.count = this.free ? 0.55 : 3;
    this.pickups.reset();
    this.touch.begin();
    this.pads.needLayout = true;
    this.cameraMode = 0;
    this.camera.clearViewOffset();
    this.camera.fov = 58;
    this.audio.active(true);
    this.audio.effect("tick");
    this.bulbs[0].color.setRGB(4, 0.02, 0.005);
    $("home").hidden = $("overlay").hidden = true;
    $("hud").hidden = false;
    document.activeElement.blur();
    this.last = performance.now();
  }
  pause() {
    if (this.state === "pause") {
      this.state = this.beforePause;
      this.audio.active(true);
      $("overlay").hidden = true;
      this.last = performance.now();
    } else if (["count", "race"].includes(this.state)) {
      this.beforePause = this.state;
      this.state = "pause";
      this.audio.active(false);
      this.keys.clear();
      this.hud.pause();
    }
  }
  action(code) {
    if (this.state === "garage") {
      if (code === "Escape") this.garage.close();
      return;
    }
    if (this.state === "help") {
      if (code === "Escape") this.hud.back();
      return;
    }
    if (this.state === "replay") {
      if (code === "KeyC" || code === "Escape") this.replay.toggle();
      return;
    }
    if (code === "KeyF") {
      this.climate.change();
      return;
    }
    if (code === "Escape") this.pause();
    if (code === "KeyM" || code === "KeyT") {
      if (code === "KeyM") {
        this.audio.mute();
        $("soundBtn").innerHTML = icon(this.audio.muted ? "mute" : "sound");
      } else {
        lighting(this, !this.night);
        $("day").innerHTML =
          icon(this.night ? "moon" : "sun") +
          '<span class="dayword">' +
          (this.night ? "Night" : "Sunset") +
          "</span>";
      }
      if (this.state === "pause") this.hud.pause();
      this.dirty = true;
    }
    if (code === "Enter" && ["home", "finish"].includes(this.state)) this.begin();
    if (!["count", "race"].includes(this.state)) return;
    if (code === "KeyG" || code === "KeyH") {
      if (code === "KeyG") {
        this.manual = !this.manual;
        this.hud.notice(this.manual ? "Manual   /   Q −   E +" : "Automatic");
      } else {
        this.assists = !this.assists;
        this.hud.notice("ABS + TC   /   " + (this.assists ? "On" : "Off"));
      }
      this.garage.apply();
    }
    if ((code === "KeyQ" || code === "KeyE") && this.manual)
      this.player.gear = clamp(this.player.gear + (code === "KeyE" ? 1 : -1), 1, 6);
    if (code === "KeyV") {
      this.cameraMode = (this.cameraMode + 1) % 4;
      this.snap = true;
      this.hud.notice(["Chase", "Cockpit", "Hood", "Cinematic"][this.cameraMode]);
    }
    if (code === "KeyC") this.replay.toggle();
    if (code === "KeyL") {
      this.headlights = !this.lightsOn();
      this.hud.notice("Headlights   /   " + (this.headlights ? "On" : "Off"));
      const k = $("lightsKey");
      if (k) k.classList.toggle("lit", this.headlights);
      if (this.pads) this.pads.dirty = true;
    }
    if (code === "KeyR" && this.state === "race") {
      this.player.recover();
      this.snap = true;
      this.impactTime = this.red = this.shake = this.slow = 0;
      this.hud.notice("Back on track");
    }
  }
  // Player headlights: on at night, in rain and in the tunnel, unless switched by hand (L).
  lightsOn() {
    if (this.headlights !== undefined) return this.headlights;
    const p = this.player;
    return this.night || this.climate.rain > 0.3 || (p.s > 655 && p.s < 820);
  }
  inputs() {
    const resized = () => {
      measure();
      this.pads.needLayout = true;
      size(this);
      this.dirty = true;
    };
    addEventListener("resize", resized);
    addEventListener("orientationchange", () => setTimeout(resized, 250));
    screen.orientation?.addEventListener?.("change", resized);
    // A tap on any menu or dialog button takes a phone fullscreen in landscape.
    addEventListener(
      "click",
      (e) => {
        if (e.target.closest?.("#home button, #overlay button, #tuneCar button, #touch [data-key]")) {
          landscapeLock();
          this.touch.permit();
        }
      },
      { capture: true },
    );
    addEventListener("pointerdown", () => this.audio.start(), { once: true });
    addEventListener(
      "click",
      () => {
        if (!this.audio.ctx) this.audio.start();
      },
      { once: true, capture: true },
    );
    addEventListener("keydown", (e) => {
      if (e.target.tagName === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.tagName === "BUTTON" && ["Enter", "Space"].includes(e.code)) return;
      if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
      this.keys.add(e.code);
      if (!e.repeat) this.action(e.code);
    });
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => {
      this.keys.clear();
      if (this.state === "race" || this.state === "count") this.pause();
    });
    for (const b of document.querySelectorAll("[data-bind]")) {
      const key = b.dataset.bind;
      b.onpointerdown = (e) => {
        e.preventDefault();
        try {
          b.setPointerCapture(e.pointerId);
        } catch {}
        this.keys.add(key);
        b.classList.add("on");
      };
      b.onlostpointercapture = b.onpointercancel = () => {
        this.keys.delete(key);
        b.classList.remove("on");
      };
    }
    for (const b of document.querySelectorAll("[data-key]")) b.onclick = () => this.action(b.dataset.key);
  }
  controller() {
    let p;
    try {
      p = navigator.getGamepads?.()[0];
    } catch {}
    this.pad = {};
    if (!p) return;
    const press = (i) => p.buttons[i]?.pressed;
    const x = p.axes[0] || 0;
    this.pad = {
      steer: Math.abs(x) > 0.12 ? -x : 0,
      gas: p.buttons[7]?.value || 0,
      brake: p.buttons[6]?.value || 0,
      hand: press(0),
      nitro: press(1),
    };
    for (const [i, key] of [
      [2, "KeyR"],
      [3, "KeyV"],
      [9, this.state === "home" || this.state === "finish" ? "Enter" : "Escape"],
      [4, "KeyT"],
      [5, "KeyC"],
      [12, "KeyE"],
      [13, "KeyQ"],
    ]) {
      if (press(i) && !this["held" + i]) this.action(key);
      this["held" + i] = press(i);
    }
  }
  controls() {
    const k = (a, b) => +(this.keys.has(a) || this.keys.has(b)),
      p = this.pad,
      surge = this.player.surge > 0; // a nitro can just picked up boosts the car by itself
    return {
      // Nitro is full throttle plus boost, so the Nitro button works on its own (a thumb can't hold Gas too).
      gas: k("KeyW", "ArrowUp") || k("ShiftLeft", "ShiftRight") || surge || p.gas || p.nitro || 0,
      brake: k("KeyS", "ArrowDown") || p.brake || 0,
      // On a phone with arrow buttons the eased value from touch.js steers; keyboards stay instant.
      steer: (view.touch && this.touch.mode === "arrows"
        ? this.touchSteer
        : k("KeyA", "ArrowLeft") - k("KeyD", "ArrowRight") || this.touchSteer) || p.steer || 0,
      hand: k("Space") || p.hand,
      nitro: k("ShiftLeft", "ShiftRight") || surge || p.nitro,
    };
  }
  order() {
    return [...this.cars].sort((a, b) =>
      a.finished && b.finished
        ? a.finished - b.finished
        : a.finished
          ? -1
          : b.finished
            ? 1
            : b.progress - a.progress,
    );
  }
  lap(c) {
    if (c.id) {
      if (c.finished && this.state === "finish") this.hud.results();
      return;
    }
    const lap = c.laps.at(-1);
    this.hud.save(lap);
    this.hud.notice("Lap " + c.laps.length + "   /   " + clockTime(lap), 3);
  }
  step() {
    this.elapsed += dt;
    this.tick++;
    const inputs = this.controls();
    if (this.free) this.district.step();
    for (const c of this.cars) c.drive(inputs);
    this.world.step(dt);
    for (const c of this.cars) c.advance();
    this.damage.step();
    this.particles.step();
    if (this.state === "race") this.replay.capture();
    if (this.replay.pending && !this.replay.left && !this.player.finished) this.replay.toggle();
    if (this.tick === 60) this.bulbs.forEach((m) => m.color.set(0x272935));
    if (this.player.finished && this.state === "race") {
      if (this.state === "replay") this.replay.toggle();
      this.state = "finish";
      this.audio.active(false);
      this.hud.results();
      $("hud").hidden = true;
      this.hud.streaks(0, false);
      $("hit").style.opacity = 0;
    }
  }
  follow(real) {
    const cam = this.camera,
      c = this.player,
      r = c.model.root,
      p = r.position,
      v = clamp(Math.abs(c.speed) / 65, 0, 1);
    const dir = forward.clone().applyQuaternion(r.quaternion);
    dir.y = 0;
    dir.normalize();
    const target = p.clone().addScaledVector(dir, 4.8),
      eye = p.clone();
    if (this.cameraMode === 1) {
      const right = dir.clone().cross(up);
      const vibration = 0.0017 * v * Math.sin(this.elapsed * 91);
      eye.add(new V(0, 0.624 + vibration, -0.217).applyQuaternion(r.quaternion));
      target
        .copy(eye)
        .addScaledVector(dir, 16)
        .addScaledVector(right, -0.7 * c.steer);
      target.y -= 1.14;
    } else if (this.cameraMode === 2) {
      eye.add(new V(0, 0.927, -0.74).applyQuaternion(r.quaternion));
      target.copy(eye).addScaledVector(dir, 17);
      target.y -= 0.78;
    } else if (this.cameraMode === 3) {
      eye
        .addScaledVector(dir, -5.9)
        .addScaledVector(dir.clone().cross(up), 4.4 * Math.sin(this.elapsed * 0.59));
      eye.y += 1.55;
      target.copy(p).addScaledVector(dir, 1.8);
    } else {
      eye.addScaledVector(dir, -6.65 - v * 0.65);
      eye.y += 2.82 + 0.49 * v;
      target.y += 0.11;
    }
    // Briefly frame the point of impact from the side after a heavy collision.
    if (!this.cameraMode && this.impactTime > 0) {
      const k = Math.sin((PI * this.impactTime) / 1.65);
      eye.addScaledVector(dir.clone().cross(up), c.pull * 4.5 * k).addScaledVector(dir, 2 * k);
      eye.y += k;
      target.lerp(p, 0.9 * k);
    }
    const rate = this.snap || this.cameraMode === 1 || this.cameraMode === 2 ? 1 : 1 - Math.exp(-real * 12);
    if (this.snap) {
      this.eye = eye.clone();
      this.look = target.clone();
      this.past = p.clone();
    }
    const travel = p.clone().sub(this.past);
    this.past.copy(p);
    travel.y *= 0.5;
    this.eye.add(travel);
    this.look.add(travel);
    this.eye.lerp(eye, rate);
    this.look.lerp(target, rate);
    cam.position.copy(this.eye);
    const k = this.shake * 0.21;
    cam.position.add(new V(range(-k, k), range(-k, k), range(-k, k)));
    cam.position.y = Math.max(0.42, cam.position.y);
    cam.lookAt(this.look);
    cam.fov = mix(
      cam.fov,
      (this.cameraMode === 1 ? 74 : this.cameraMode === 2 ? 68 : 57) +
        v * 16 +
        (c.boost ? 6 : 0) +
        (view.w < view.h ? 19 : 0),
      this.snap ? 1 : 1 - Math.exp(-real * 4),
    );
    if (view.w < view.h && this.cameraMode !== 1 && this.cameraMode !== 2)
      cam.setViewOffset(view.w, view.h, 0, view.h * 0.103, view.w, view.h);
    else cam.clearViewOffset();
    this.snap = false;
    sunFollow(this, p);
  }
  render(real) {
    // A camera cut (new race, reset, camera change, menu) starts a fresh shot with no motion blur.
    const cut = this.snap || this.state !== this.shotState;
    this.shotState = this.state;
    if (this.state === "replay") this.replay.draw(real);
    else {
      for (const c of this.cars) c.model.sync(this.accumulator / dt);
      for (const a of this.track.cones) {
        a.o.position.copy(a.b.position);
        a.o.quaternion.copy(a.b.quaternion);
      }
      this.damage.sync(this.accumulator / dt);
      if (this.state === "home" || (this.state === "help" && this.hud.prev === "home")) showcase(this);
      else if (this.state === "garage") this.garage.frame();
      else this.follow(real);
      this.particles.draw();
      if (this.state === "race" || this.state === "count") this.hud.update(real);
    }
    this.climate.update(real);
    this.pickups.update(real);
    this.greenery.update();this.reflectionProbe();
    const cockpit = this.cameraMode === 1 && ["race", "count", "pause"].includes(this.state);
    const hidden = [];
    if (cockpit)
      for (const child of this.player.model.root.children) {
        if (child.visible && (child.isMesh || child.isGroup || child.isSprite)) {
          child.visible = false;
          hidden.push(child);
        }
      }
    this.motion.update(real, ["race", "count", "replay"].includes(this.state) && !cut);
    // Extra radial rush only while nitro burns; everything else is the real motion blur.
    this.rush = mix(this.rush || 0, this.state === "race" && this.player.boost ? 1 : 0, 1 - Math.exp(-real * 6));
    this.grade.uniforms.speed.value = this.rush * clamp((Math.abs(this.player.speed) - 15) / 30, 0, 1);
    this.grade.uniforms.night.value=Number(this.night);
    this.auto.begin();
    this.composer.render(real);
    this.auto.end();
    if (cockpit) {
      for (const o of hidden) o.visible = true;
      this.cockpit.render();
    }
  }
  loop(t) {
    requestAnimationFrame((time) => this.loop(time));
    // Frames only on whole screen refreshes (see pacing.js); menus measure the refresh rate.
    const racing = ["race", "replay", "count"].includes(this.state);
    if (!this.pacing.admit(t, !racing)) return;
    const work0 = performance.now();
    const real = clamp((t - this.last) * 0.001, 0, 0.15);
    this.last = t;
    this.controller();
    this.touchSteer = this.touch.update(real);
    // Continue classifying trailing drivers while the results stay on screen.
    if (this.state === "finish" && this.cars.some((c) => !c.finished)) {
      this.accumulator += real * 4;
      for (let i = 0; i < 8 && this.accumulator >= dt; i++) {
        this.accumulator -= dt;
        this.step();
      }
      this.accumulator = Math.min(this.accumulator, dt);
    }
    if (!["race", "replay", "count"].includes(this.state)) {
      if (this.dirty) {
        this.render(0);
        this.dirty = false;
      }
      this.meter(real);
      // Compile every light set's shaders while the menu is on screen.
      if (!this.warmed && (this.warmWait = (this.warmWait || 0) + 1) > 20) warm(this);
      return;
    }
    if (this.state === "count") {
      const before = Math.ceil(this.count);
      this.count -= real;
      if (this.count <= 0) {
        this.state = "race";
        this.audio.effect("go");
        this.bulbs.forEach((m) => m.color.setRGB(0.14, 4, 0.08));
      } else if (Math.ceil(this.count) !== before) {
        this.audio.effect("tick");
        this.bulbs[3 - Math.ceil(this.count)].color.setRGB(4, 0.02, 0.005);
      }
    } else if (this.state === "race") {
      this.accumulator = Math.min(this.accumulator + real * (this.slow > 0 ? 0.23 : 1), dt * 4);
      this.slow = Math.max(0, this.slow - real);
      this.impactTime = Math.max(0, this.impactTime - real);
      this.shake *= Math.exp(-real * 3.75);
      this.red = Math.max(0, this.red - real * 1.84);
      while (this.accumulator >= dt && this.state === "race") {
        this.accumulator -= dt;
        this.step();
      }
    }
    this.audio.update(this.player);
    this.audio.horn(this.keys.has("KeyN") && ["count", "race"].includes(this.state));
    this.render(real);
    this.pads.update(real);
    this.auto.update(real);
    if (this.state === "race") this.pacing.race(real * 1000, performance.now() - work0, this.auto.lastGpu);
    this.meter(real);
    if (!this.warmed && (this.warmWait = (this.warmWait || 0) + 1) > 20) warm(this);
  }
  // FPS meter (Pause → FPS): frames per second, current graphics and render scale.
  meter(real) {
    const el = $("fpsMeter");
    if (!this.showFps || !$("overlay").hidden) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    this.fpsFrames = (this.fpsFrames || 0) + 1;
    this.fpsTime = (this.fpsTime || 0) + real;
    if (this.fpsTime < 0.5) return;
    const fps = Math.round(this.fpsFrames / this.fpsTime);
    this.fpsFrames = this.fpsTime = 0;
    const tier = ["Low", "Medium", "High"][this.quality],
      mode = this.qualityMode === 3 ? "Auto " + tier : tier;
    el.textContent =
      fps + " FPS · " + mode + " · " + Math.round(this.renderScale * 100) + "% · " + this.pacing.hz + " Hz";
    el.className = fps >= 55 ? "ok" : fps >= 40 ? "mid" : "low";
  }
}
async function start() {
  const file = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw Error(url);
    return res.arrayBuffer();
  };
  const [models, hdr, samples,maps] = await Promise.all([
    districtModels(),
    file("/lighting/cedar-bridge.hdr"),
    Promise.all([0, 1, 2].map((i) => file("/audio/engine-" + i + ".pcm"))),
    sceneryTextures(),
  ]);
  const game = new Game(models, hdr, samples,maps);
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("inspect")) window.trackTest = game;
}
start().catch((error) => {
  console.error(error);
  loadFailed();
});
