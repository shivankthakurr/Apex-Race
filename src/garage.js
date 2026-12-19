import { T, PI, clamp, view } from "./common.js";
import { Track } from "./physics.js";
import { sunFollow } from "./render.js";
import { alloy } from "./car.js";
const swatches = [
  ["Ember", 0xff3906],
  ["Ice", 0xc6e6f1],
  ["Ultraviolet", 0x8042ed],
  ["Lime", 0xb6f622],
  ["Ocean", 0x0095ff],
  ["Graphite", 0x353b46],
  ["Gold", 0xffaf00],
];
const setups = [
  ["Road", "Balanced steering and grip"],
  ["Track", "Quicker steering and higher cornering grip"],
  ["Drift", "More steering lock and less rear grip"],
];
export class Garage {
  constructor(g) {
    this.g = g;
    this.color = 0;
    this.setup = 0;
    this.angle = 0.79;
    this.rims = 0;
    try {
      const saved = JSON.parse(localStorage.getItem("apex.setup.v2"));
      if (saved) {
        this.color = clamp(saved.color | 0, 0, swatches.length - 1);
        this.setup = clamp(saved.setup | 0, 0, 2);
        this.rims = clamp(saved.rims | 0, 0, 2);
        g.assists = saved.assists !== false;
        g.manual = !!saved.manual;
      }
    } catch {}
    const rim = (this.rim = alloy.clone());
    for (const w of g.player.model.wheels)
      for (const child of w.children) if (child.material === alloy) child.material = rim;
    $("garage").onclick = () => this.open();
    $("exitGarage").onclick = () => this.close();
    $("free").onclick = () => g.begin(true);
    $("weather").onclick = () => g.action("KeyF");
    $("swatches").innerHTML = swatches
      .map(
        ([name, color]) =>
          '<button aria-label="' +
          name +
          '" title="' +
          name +
          '" style="background:#' +
          color.toString(16).padStart(6, "0") +
          '"></button>',
      )
      .join("");
    [...$("swatches").children].forEach(
      (o, i) =>
        (o.onclick = () => {
          this.color = i;
          this.apply();
        }),
    );
    $("setup").onclick = () => {
      this.setup = (this.setup + 1) % 3;
      this.apply();
    };
    $("gears").onclick = () => {
      g.manual = !g.manual;
      this.apply();
    };
    $("aids").onclick = () => {
      g.assists = !g.assists;
      this.apply();
    };
    $("rims").onclick = () => {
      this.rims = (this.rims + 1) % 3;
      this.apply();
    };
    $("angle").oninput = () => {
      this.angle = (Number($("angle").value) * PI) / 180;
      g.dirty = true;
    };
    this.apply();
  }
  apply() {
    const g = this.g,
      c = g.player;
    c.color = swatches[this.color][1];
    if (!c.dead) c.model.paint.color.set(c.color);
    this.rim.color.set([0xb6bbc1, 0x282833, 0xd99a3c][this.rims]);
    [...$("swatches").children].forEach((o, i) => o.classList.toggle("active", i === this.color));
    $("paintLabel").textContent = swatches[this.color][0];
    $("gearPad").hidden = !g.manual;
    $("rims").textContent = ["Silver", "Graphite", "Bronze"][this.rims] + "  ›";
    $("setup").textContent = setups[this.setup][0] + "  ›";
    $("setupNote").textContent = setups[this.setup][1];
    $("gears").textContent = g.manual ? "Manual  ›" : "Automatic  ›";
    $("aids").textContent = g.assists ? "On  ›" : "Off  ›";
    try {
      localStorage.setItem(
        "apex.setup.v2",
        JSON.stringify({
          color: this.color,
          setup: this.setup,
          rims: this.rims,
          manual: g.manual,
          assists: g.assists,
        }),
      );
    } catch {}
    g.dirty = true;
  }
  open() {
    this.g.state = "garage";
    $("home").hidden = true;
    $("tuneCar").hidden = false;
    this.g.dirty = true;
  }
  close() {
    this.g.state = "home";
    $("home").hidden = false;
    $("tuneCar").hidden = true;
    this.g.dirty = true;
  }
  frame() {
    const g = this.g,
      cam = g.camera,
      p = g.player.model.root.position,
      w = view.w,
      h = view.h,
      port = w < h;
    cam.position.set(6.45 * Math.sin(this.angle), 1.28, 6.45 * Math.cos(this.angle)).add(p);
    cam.lookAt(p);
    cam.fov = T.MathUtils.radToDeg(2 * Math.atan(((port ? 2.96 : 4.59) * h) / w / 6.45));
    cam.setViewOffset(w, h, port ? 0 : -w * 0.157, port ? h * 0.25 : 0, w, h);
    sunFollow(g, p);
  }
}
