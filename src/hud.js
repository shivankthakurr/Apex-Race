import { T, C, V, Q, TAU, clamp, range, up, view } from "./common.js";
import { graphics, size } from "./render.js";
import { Cockpit } from "./car.js";
const clockTime = (t) => {
  const ms = Math.round(t * 1000);
  return ms ? Math.floor(ms / 60000) + ":" + ((ms % 60000) / 1000).toFixed(3).padStart(6, "0") : "–:––.–––";
};
const textAt = (id, x) => {
  if ($(id).textContent !== String(x)) $(id).textContent = x;
};
class HUD {
  constructor(g) {
    this.g = g;
    this.map = $("map").getContext("2d");
    this.fx = $("fx").getContext("2d");
    try {
      this.best = Number(localStorage.getItem("apex.ridge.best")) || 0;
    } catch {
      this.best = 0;
    }
    $("help").onclick = () => this.controls();
    $("start").onclick = () => g.begin(false);
    $("day").onclick = () => g.action("KeyT");
    $("soundBtn").onclick = () => g.action("KeyM");
    // Graphics quality is remembered; everyone starts on Auto, which holds 60 fps by itself.
    let savedQuality = null;
    try {
      savedQuality = localStorage.getItem("apex.quality2");
    } catch {}
    // Auto (index 3) holds 60 fps by itself; Low / Medium / High stay fixed.
    $("quality").selectedIndex = savedQuality !== null ? clamp(+savedQuality, 0, 3) : 3;
    $("quality").onchange = () => {
      size(g);
      g.dirty = true;
      $("quality").blur();
    };
    $("replaying").onclick = () => g.replay.toggle();
  }
  save(t) {
    if (this.best && this.best <= t) return;
    this.best = t;
    try {
      localStorage.setItem("apex.ridge.best", String(t));
    } catch {}
  }
  notice(msg, duration = 1.75) {
    this.noticeFor = duration;
    textAt("notice", msg);
  }
  update(real) {
    const g = this.g,
      p = g.player;
    if ((this.noticeFor -= real) < 0)
      textAt(
        "notice",
        p.damage === 100
          ? "Wrecked   /   R to recover"
          : p.lost !== -1
            ? "Wheel lost   /   R to recover"
            : p.bent >= 0
              ? "Suspension broken   /   R to repair"
              : p.flatTyre >= 0
                ? "Puncture   /   R to repair"
                : p.upY < 0.24
                  ? "Press R to reset"
                  : "",
      );
    textAt("count", g.state === "count" ? Math.ceil(g.count) : g.elapsed < 0.65 ? "GO!" : "");
    $("raceStats").hidden = $("timers").hidden = g.free;
    $("freeStats").hidden = !g.free;
    if (g.free) {
      textAt("distance", (g.district.distance / 1000).toFixed(2) + " km");
      textAt("driftPts", Math.floor(g.district.score));
    }
    textAt(
      "status",
      (g.manual ? "MT" : "AT") +
        (p.tc ? "   ·   TC" : "") +
        (p.absActive ? "   ·   ABS" : "") +
        (p.boost ? "   ·   BOOST" : ""),
    );
    textAt("pos", g.order().indexOf(p) + 1);
    textAt("lap", Math.min(3, 1 + p.laps.length));
    textAt("time", clockTime(g.elapsed - p.lapStart));
    textAt("best", clockTime(this.best));
    textAt("speed", Math.round(Math.abs(p.speed) * 3.6));
    textAt("gear", p.gear === -1 ? "R" : p.gear);
    textAt("wear", Math.round(p.damage) + "%");
    textAt("tank", Math.round(p.nitro * 100) + "%");
    for (const [k, v] of [
      ["rpm", p.rpm / 8050],
      ["nitro", p.nitro],
      ["damage", p.damage / 100],
    ])
      $(k).style.transform = "scaleX(" + v + ")";
    $("hit").style.opacity = g.red;
    this.minimap();
    this.streaks(Math.abs(p.speed), p.boost);
  }
  minimap() {
    const ctx = this.map,
      g = this.g;
    ctx.clearRect(0, 0, 380, 400);
    ctx.save();
    ctx.translate(85, 188);
    ctx.scale(0.89, 0.89);
    ctx.beginPath();
    for (const a of g.track.nodes) ctx.lineTo(a.p.x, a.p.z);
    ctx.closePath();
    ctx.strokeStyle = "#0b0e18b0";
    ctx.lineWidth = 24;
    ctx.stroke();
    ctx.strokeStyle = "#eeeeeebe";
    ctx.lineWidth = 9;
    ctx.stroke();
    if (g.free) g.district.map(ctx);
    ctx.fillStyle = "white";
    ctx.fillRect(-15, -3, 30, 6);
    for (let i = 4; i >= 0; i--) {
      const c = g.cars[i],
        p = c.b.position;
      ctx.save();
      ctx.translate(p.x, p.z);
      ctx.beginPath();
      if (i) ctx.arc(0, 0, 10, 0, TAU);
      else {
        ctx.rotate(-new T.Euler().setFromQuaternion(c.model.root.quaternion, "YXZ").y);
        ctx.moveTo(0, -20);
        ctx.lineTo(14, 15);
        ctx.lineTo(0, 10);
        ctx.lineTo(-14, 15);
        ctx.closePath();
      }
      ctx.strokeStyle = "#13131b";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.fillStyle = i ? "#" + c.color.toString(16).padStart(6, "0") : "#d4ff35";
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  streaks(v, boost) {
    const c = this.fx,
      w = view.w,
      h = view.h;
    c.clearRect(0, 0, w, h);
    // Speed lines only while nitro burns; the motion blur carries plain speed.
    const k = boost ? clamp((v - 20) / 40, 0, 0.8) : 0;
    if (!k) return;
    c.strokeStyle = "rgba(200,226,255," + k * 0.33 + ")";
    c.lineWidth = 1.5;
    c.beginPath();
    for (let i = 0; i < 52; i++) {
      const a = range(0, TAU),
        x = Math.sin(a) * w,
        y = Math.cos(a) * h,
        f = range(0.39, 0.68);
      c.moveTo(w / 2 + x * f, h / 2 + y * f);
      c.lineTo(w / 2 + x * (f + 0.17 * k), h / 2 + y * (f + 0.17 * k));
    }
    c.stroke();
  }
  dialog(label, title, body, actions) {
    $("overlay").hidden = false;
    $("card").innerHTML = '<div class="tag">' + label + "</div><h2>" + title + "</h2>" + body;
    $("card").classList.remove("wide");
    for (const [i, [name, fn]] of actions.entries()) {
      const b = document.createElement("button");
      b.className = i ? "link" : "action";
      b.innerHTML = name + (i ? "" : icon("go"));
      b.onclick = fn;
      $("card").appendChild(b);
    }
    $("card").scrollTop = 0;
  }
  controls() {
    const g = this.g;
    if (g.state !== "help") this.prev = g.state;
    g.state = "help";
    if (view.touch) {
      this.dialog("Touch controls", "Steering", g.touch.settingsHtml(), [["Back", () => this.back()]]);
      g.touch.bind(() => this.controls());
      return;
    }
    const rows = [
      ["Throttle", "W / ↑"],
      ["Brake · Hold to reverse", "S / ↓"],
      ["Steer", "A D / ← →"],
      ["Handbrake · Drift", "Space"],
      ["Nitro", "Shift"],
      ["Horn", "N"],
      ["Headlights", "L"],
      ["Reset & repair", "R"],
      ["Chase · Cockpit · Hood · Cinema", "V"],
      ["Weather", "F"],
      ["Auto / Manual", "G"],
      ["Shift down / up", "Q / E"],
      ["ABS & traction control", "H"],
      ["Sunset / Night", "T"],
      ["Replay major crash", "C"],
      ["Sound", "M"],
      ["Pause / Resume", "Esc"],
    ];
    this.dialog(
      "Pacific Ridge",
      "Controls",
      rows.map(([a, b]) => '<div class="entry">' + a + "<span>" + b + "</span></div>").join("") +
        "<p>Gamepad &nbsp; Left stick to steer, RT to accelerate, LT to brake, A to drift, B for nitro, X to reset, Y for camera, Start to pause.</p><p>Free Drive starts in Old Port. Use the two west exits to join the circuit. Drift to score points. R repairs your car.</p>",
      [["Back", () => this.back()]],
    );
  }
  back() {
    const g = this.g;
    g.state = this.prev;
    if (g.state === "pause") this.pause();
    else $("overlay").hidden = true;
  }
  // In-race Settings (the ⚙ button, Esc or the gamepad's Start): the race is frozen while it is open.
  pause() {
    const g = this.g,
      group = (id, items, cur) =>
        '<div class="opts" id="' +
        id +
        '">' +
        items.map((t, i) => '<button class="chip' + (i === cur ? " active" : "") + '" data-i="' + i + '">' + t + "</button>").join("") +
        "</div>",
      row = (label, html) => '<div class="setRow"><span>' + label + "</span>" + html + "</div>",
      steerModes = ["arrows", "wheel", "tilt"],
      touch = view.touch;
    const qIndex = [1, 2, 3, 0][g.qualityMode]; // menu order Auto, Low, Medium, High
    let body =
      '<div class="settings">' +
      row("Graphics", group("setQ", ["Auto", "Low", "Medium", "High"], qIndex)) +
      row(
        "Effects",
        '<div class="opts"><button class="chip' +
          (g.motion.on ? " active" : "") +
          '" id="setBlur">Motion blur</button><button class="chip' +
          (g.showFps ? " active" : "") +
          '" id="setFps">FPS</button><button class="chip' +
          (g.lightsOn() ? " active" : "") +
          '" id="setLights">Headlights</button></div>',
      ) +
      row("Camera", group("setCam", ["Chase", "Cockpit", "Hood", "Cinema"], g.cameraMode)) +
      row("Weather", group("setW", g.climate.names, g.climate.mode)) +
      row("Time", group("setT", ["Sunset", "Night"], g.night ? 1 : 0)) +
      row("Sound", group("setS", ["On", "Off"], g.audio.muted ? 1 : 0)) +
      row("FPS limit", group("setCap", ["Auto", "60", "Max"], g.pacing.mode));
    if (touch) {
      body += row("Steering", group("setSteer", ["Arrows", "Wheel", "Tilt"], steerModes.indexOf(g.touch.mode)));
      body +=
        '<label class="setRow"><span>Steer sensitivity <b id="senseVal">' +
        g.touch.sense +
        '</b></span><input type="range" min="1" max="10" step="1" id="sense" value="' +
        g.touch.sense +
        '"></label><p class="tip">1 = gentle, slow turn-in · 10 = sharp, instant</p>';
      const problem = g.touch.mode === "tilt" && g.touch.tiltProblem();
      if (problem) body += '<p class="tip">' + problem + "</p>";
    }
    body += "</div>";
    const where =
      g.beforePause === "count"
        ? "Starting grid"
        : (g.free ? "Free Drive" : "Lap " + Math.min(3, g.player.laps.length + 1) + " of 3") + " · " + clockTime(g.elapsed);
    const actions = [["Resume", () => g.pause()]];
    if (!touch) actions.push(["Keyboard controls", () => this.controls()]);
    actions.push([g.free ? "Restart drive" : "Restart race", () => g.begin(g.free)], ["Home screen", () => g.home()]);
    this.dialog("Paused · " + where, "Settings", body, actions);
    $("card").classList.add("wide");
    const pick = (id, fn) => {
      for (const b of $(id).querySelectorAll("[data-i]"))
        b.onclick = async () => {
          await fn(Number(b.dataset.i));
          g.dirty = true;
          this.pause();
        };
    };
    pick("setQ", (i) => {
      $("quality").selectedIndex = [3, 0, 1, 2][i];
      size(g);
    });
    pick("setCam", (i) => {
      g.cameraMode = i;
      g.snap = true;
    });
    pick("setW", (i) => {
      g.climate.mode = i;
      g.climate.snapWet = true;
      g.climate.label();
    });
    pick("setT", (i) => {
      if (i !== (g.night ? 1 : 0)) g.action("KeyT");
    });
    pick("setCap", (i) => {
      g.pacing.mode = i;
      g.pacing.save();
    });
    pick("setS", (i) => {
      if (i !== (g.audio.muted ? 1 : 0)) g.action("KeyM");
    });
    if (touch) {
      pick("setSteer", async (i) => {
        g.touch.mode = steerModes[i];
        await g.touch.permit();
        g.touch.save();
        g.touch.apply();
      });
      const sense = $("sense");
      if (sense)
        sense.oninput = () => {
          g.touch.sense = Number(sense.value);
          if ($("senseVal")) $("senseVal").textContent = sense.value;
          g.touch.save();
        };
    }
    const flip = (id, fn) =>
      ($(id).onclick = () => {
        fn();
        this.pause();
      });
    flip("setBlur", () => {
      g.motion.on = !g.motion.on;
      try {
        localStorage.setItem("apex.blur", g.motion.on ? "1" : "0");
      } catch {}
    });
    flip("setFps", () => {
      g.showFps = !g.showFps;
      try {
        localStorage.setItem("apex.fps", g.showFps ? "1" : "0");
      } catch {}
    });
    flip("setLights", () => {
      g.headlights = !g.lightsOn();
      const k = $("lightsKey");
      if (k) k.classList.toggle("lit", g.headlights);
      if (g.pads) g.pads.dirty = true;
    });
  }
  results() {
    const g = this.g,
      order = g.order(),
      i = order.indexOf(g.player);
    const body = order
      .map(
        (c, j) =>
          '<div class="entry" style="color:' +
          (c.id ? "white" : "var(--acid)") +
          '">' +
          (j + 1) +
          " &nbsp; " +
          c.name +
          "<span>" +
          (c.finished ? clockTime(c.finished) : "Racing · Lap " + (c.laps.length + 1)) +
          "</span></div>",
      )
      .join("");
    this.dialog(
      "Pacific Ridge   /   Race results",
      ["1st", "2nd", "3rd", "4th", "5th"][i] + " place",
      body +
        "<p>Best lap &nbsp; " +
        clockTime(Math.min(...g.player.laps)) +
        " &nbsp; · &nbsp; Record &nbsp; " +
        clockTime(this.best) +
        "</p>",
      [
        [g.free ? "Restart drive" : "Restart race", () => g.begin(g.free)],
        ["Main menu", () => g.home()],
      ],
    );
  }
}

export { HUD, textAt, clockTime };
