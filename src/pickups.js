import { T, PI, TAU, range, wrap } from "./common.js";
import { texture } from "./scene.js";

// Nitro cans: glowing energy-drink cans that float and spin above the circuit, in the left lane, the middle
// or the right lane at random places (new places every race, and again each time one comes back). Driving
// through one fills 40% of the nitro tank and fires a short automatic boost. All cans draw as two instanced
// meshes (the cans and their glowing rings on the road), so a dozen of them cost two draw calls.
const COUNT = 12,
  LANES = [-6.2, 0, 6.2], // left, middle, right (the road is about 21 m wide between the walls)
  REACH = 2.3, // metres from the car's centre: the car's half-length plus the can
  BACK = 14, // seconds before a taken can returns somewhere else
  GIVE = 0.4, // nitro tank fraction
  SURGE = 1.3; // seconds of automatic boost

export class Pickups {
  constructor(g) {
    this.g = g;
    this.time = 0;
    // A real can's outline (domed base, straight wall, tapered neck, rolled lid), turned on a lathe and
    // scaled up to about 1.25 m so it reads from the driver's seat at speed.
    const outline = [
      [0, 0.02],
      [0.2, 0],
      [0.29, 0.025],
      [0.34, 0.09],
      [0.34, 1.04],
      [0.3, 1.13],
      [0.265, 1.19],
      [0.272, 1.215],
      [0.255, 1.235],
      [0, 1.225],
    ].map(([x, y]) => new T.Vector2(x, y));
    const can = new T.LatheGeometry(outline, 48);
    can.translate(0, -0.62, 0);
    const label = texture(1024, 512, (x, w, h) => {
      // Brushed silver at both ends, a dark body with a lime lightning bolt and NITRO, twice around.
      const metal = x.createLinearGradient(0, 0, 0, h);
      metal.addColorStop(0, "#d9dde4");
      metal.addColorStop(0.5, "#8b919b");
      metal.addColorStop(1, "#e3e6ec");
      x.fillStyle = metal;
      x.fillRect(0, 0, w, h);
      const top = h * 0.12,
        bottom = h * 0.93;
      const body = x.createLinearGradient(0, top, 0, bottom);
      body.addColorStop(0, "#151a2e");
      body.addColorStop(0.5, "#0a0d19");
      body.addColorStop(1, "#151a2e");
      x.fillStyle = body;
      x.fillRect(0, top, w, bottom - top);
      x.fillStyle = "#d4ff35";
      x.fillRect(0, top + 10, w, 10);
      x.fillRect(0, bottom - 20, w, 10);
      for (const u of [0, 0.5]) {
        const ox = u * w;
        // lightning bolt
        x.beginPath();
        x.moveTo(ox + 120, top + 40);
        x.lineTo(ox + 70, h * 0.55);
        x.lineTo(ox + 112, h * 0.55);
        x.lineTo(ox + 84, bottom - 40);
        x.lineTo(ox + 168, h * 0.44);
        x.lineTo(ox + 124, h * 0.44);
        x.lineTo(ox + 156, top + 40);
        x.closePath();
        x.fill();
        x.save();
        x.translate(ox + 200, h * 0.62);
        x.font = "italic 900 150px Arial";
        x.fillText("NITRO", 0, 0);
        x.font = "bold 40px Arial";
        x.fillStyle = "#eef2f6";
        x.fillText("ENERGY  •  +40%", 6, 66);
        x.restore();
        x.fillStyle = "#d4ff35";
      }
    });
    label.anisotropy = 4;
    const mat = new T.MeshStandardMaterial({
      map: label,
      metalness: 0.65,
      roughness: 0.28,
      emissive: 0xffffff,
      emissiveMap: label,
      emissiveIntensity: 0.55, // the label glows a little, so cans stand out at night and in tunnels
    });
    this.cans = new T.InstancedMesh(can, mat, COUNT);
    this.cans.castShadow = true;
    this.cans.frustumCulled = false;
    const ring = new T.RingGeometry(0.62, 1.05, 48);
    ring.rotateX(-PI / 2);
    this.rings = new T.InstancedMesh(
      ring,
      new T.MeshBasicMaterial({
        color: 0xb8ff1f,
        transparent: true,
        opacity: 0.55,
        blending: T.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
      COUNT,
    );
    this.rings.frustumCulled = false;
    this.rings.renderOrder = 2;
    g.scene.add(this.cans, this.rings);
    this.items = Array.from({ length: COUNT }, (_, i) => ({ i, p: new T.Vector3(), taken: false, wait: 0, grow: 1 }));
    this.tmp = new T.Object3D();
    this.reset();
  }
  // A random place in one of the three lanes inside slot i of the lap, kept off the start grid and the ramps.
  place(it) {
    const t = this.g.track,
      span = (t.len - 110) / COUNT;
    for (let tries = 0; tries < 8; tries++) {
      const s = 70 + it.i * span + range(0.15, 0.85) * span,
        lane = LANES[Math.floor(Math.random() * 3)];
      const onRamp = t.ramps.some((r) => {
        const ds = Math.abs(wrap(s - r.s + t.len / 2, t.len) - t.len / 2);
        return ds < 16 && Math.abs(lane - r.side * 5.84) < 4;
      });
      if (onRamp) continue;
      const a = t.at(s);
      it.p.copy(a.p).addScaledVector(a.right, lane);
      return;
    }
    const a = t.at(70 + it.i * span);
    it.p.copy(a.p);
  }
  reset() {
    for (const it of this.items) {
      this.place(it);
      it.taken = false;
      it.wait = 0;
      it.grow = 1;
    }
    if (this.g.player) this.g.player.surge = 0;
  }
  take(it) {
    const g = this.g,
      p = g.player;
    it.taken = true;
    it.wait = BACK;
    p.nitro = Math.min(1, p.nitro + GIVE);
    p.surge = SURGE;
    g.audio.effect("pickup");
    g.particles.emit("boost", it.p.clone().setY(1), 46, p.b.velocity);
    g.hud.notice("NITRO +" + Math.round(GIVE * 100) + "%", 1.1);
  }
  update(real) {
    const g = this.g,
      racing = g.state === "race",
      show = !["home", "garage", "help"].includes(g.state);
    this.cans.visible = this.rings.visible = show;
    if (!show) return;
    this.time += real;
    const p = g.player;
    if (racing) p.surge = Math.max(0, (p.surge || 0) - real);
    const at = p.b.position,
      o = this.tmp;
    for (const it of this.items) {
      if (it.taken && racing && (it.wait -= real) <= 0) {
        this.place(it);
        it.taken = false;
        it.grow = 0;
      }
      if (!it.taken && racing && (at.x - it.p.x) ** 2 + (at.z - it.p.z) ** 2 < REACH * REACH && at.y < 3)
        this.take(it);
      it.grow = Math.min(1, it.grow + real * 2.5);
      const k = it.taken ? 0 : 1 - (1 - it.grow) ** 3, // springs in when it comes back
        phase = it.i * 1.7;
      o.position.set(it.p.x, 1.05 + 0.13 * Math.sin(this.time * 2.4 + phase), it.p.z);
      o.rotation.set(0.22, (this.time * 2.1 + phase) % TAU, 0);
      o.scale.setScalar(k);
      o.updateMatrix();
      this.cans.setMatrixAt(it.i, o.matrix);
      o.position.y = 0.045;
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(k * (1 + 0.08 * Math.sin(this.time * 5 + phase)));
      o.updateMatrix();
      this.rings.setMatrixAt(it.i, o.matrix);
    }
    this.cans.instanceMatrix.needsUpdate = this.rings.instanceMatrix.needsUpdate = true;
  }
}
