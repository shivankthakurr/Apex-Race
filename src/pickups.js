import { T, PI, TAU, range, wrap } from "./common.js";
import { texture } from "./scene.js";

// Nitro cans: glowing energy-drink cans that float and spin above the circuit, in the left lane, the middle
// or the right lane at random places (new places every race, and again each time one comes back). Driving
// through one fills 40% of the nitro tank and fires a short automatic boost. Each can glows like the pickups
// in big mobile racers: a pulsing lime rim, a soft halo, a beam of light rising from the road, a ring on the
// road and sparkles spiralling up. Everything is instanced, so all twelve cans cost five draw calls.
const COUNT = 12,
  LANES = [-6.2, 0, 6.2], // left, middle, right (the road is about 21 m wide between the walls)
  REACH = 2.3, // metres from the car's centre: the car's half-length plus the can
  BACK = 14, // seconds before a taken can returns somewhere else
  GIVE = 0.4, // nitro tank fraction
  SURGE = 1.3, // seconds of automatic boost
  SPARKS = 10, // sparkles circling each can
  LIME = new T.Color(0xc6ff2e);

// Soft round glow drawn on a camera-facing square at each can (additive: it brightens what is behind it,
// so it glows on Low graphics too, where there is no bloom). Size follows the can's own scale.
const haloShader = {
  uniforms: { uColor: { value: LIME.clone() }, uSize: { value: 3.4 }, uPulse: { value: 1 } },
  vertexShader: `varying vec2 vUv; uniform float uSize;
    void main(){
      vUv = uv;
      vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      c.xy += position.xy * uSize * length(instanceMatrix[0].xyz);
      gl_Position = projectionMatrix * c;
    }`,
  fragmentShader: `varying vec2 vUv; uniform vec3 uColor; uniform float uPulse;
    void main(){
      float d = min(length(vUv - 0.5) * 2.0, 1.0);
      float glow = pow(max(0.0, 1.0 - d), 2.4) * 0.75 * uPulse;
      float core = pow(max(0.0, 1.0 - d), 9.0) * 0.5;
      gl_FragColor = vec4(uColor * glow + vec3(core), 1.0);
    }`,
};
// A beam of light rising from each can, brightest at the road and fading upward and at its edges, so cans
// are seen from far down the straight, like the pickups in big mobile racers.
const beamShader = {
  // A vertical strip that turns about its own upright axis to face the camera (how games draw light
  // pillars): soft at both side edges, brightest at the road, fading out upward.
  uniforms: { uColor: { value: LIME.clone() }, uPulse: { value: 1 }, uWidth: { value: 1.8 }, uHeight: { value: 7 } },
  vertexShader: `varying vec2 vUv; uniform float uWidth; uniform float uHeight;
    void main(){
      vUv = uv;
      float s = length(instanceMatrix[0].xyz);
      vec3 base = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      vec2 to = cameraPosition.xz - base.xz;
      to /= max(length(to), 1e-4);
      vec3 side = vec3(-to.y, 0.0, to.x);
      vec3 p = base + side * position.x * uWidth * s + vec3(0.0, (position.y + 0.5) * uHeight * s, 0.0);
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: `varying vec2 vUv; uniform vec3 uColor; uniform float uPulse;
    void main(){
      float across = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
      float a = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.2) * across * across * 0.45 * uPulse;
      gl_FragColor = vec4(uColor * a, 1.0);
    }`,
};
const glowMaterial = (shader) =>
  new T.ShaderMaterial({
    ...shader,
    uniforms: T.UniformsUtils.clone(shader.uniforms),
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    toneMapped: false,
  });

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
      emissiveIntensity: 0.7, // the label glows, so cans stand out at night and in tunnels
    });
    // Glowing lime edge (fresnel): the outline of the can lights up wherever it curves away from the
    // camera, and pulses with the halo.
    this.rim = { value: LIME.clone() };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uRim = this.rim;
      sh.fragmentShader = sh.fragmentShader
        .replace("void main() {", "uniform vec3 uRim;\nvoid main() {")
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\n  totalEmissiveRadiance += uRim * pow(saturate(1.0 - abs(dot(normal, normalize(vViewPosition)))), 2.2);",
        );
    };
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
    const square = new T.PlaneGeometry(1, 1);
    this.halos = new T.InstancedMesh(square, glowMaterial(haloShader), COUNT);
    this.beams = new T.InstancedMesh(square, glowMaterial(beamShader), COUNT);
    for (const m of [this.halos, this.beams]) {
      m.frustumCulled = false;
      m.renderOrder = 3;
    }
    // Sparkles spiralling up around each can.
    const spark = texture(64, 64, (x, w) => {
      const r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, "#ffffff");
      r.addColorStop(0.25, "#eaffb0");
      r.addColorStop(1, "#c6ff2e00");
      x.fillStyle = r;
      x.fillRect(0, 0, w, w);
    });
    this.sparkPos = new Float32Array(COUNT * SPARKS * 3);
    const pts = new T.BufferGeometry();
    pts.setAttribute("position", new T.BufferAttribute(this.sparkPos, 3).setUsage(T.DynamicDrawUsage));
    this.sparks = new T.Points(
      pts,
      new T.PointsMaterial({
        map: spark,
        color: 0xe4ff8a,
        size: 0.32,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        toneMapped: false,
      }),
    );
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 3;
    this.glows = [this.cans, this.rings, this.halos, this.beams, this.sparks];
    g.scene.add(...this.glows);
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
    for (const m of this.glows) m.visible = show;
    if (!show) return;
    this.time += real;
    const pulse = 0.85 + 0.3 * Math.sin(this.time * 4.2);
    this.halos.material.uniforms.uPulse.value = pulse;
    this.beams.material.uniforms.uPulse.value = 0.8 + 0.2 * Math.sin(this.time * 2.1);
    this.rim.value.copy(LIME).multiplyScalar(0.7 + 0.5 * pulse);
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
      this.halos.setMatrixAt(it.i, o.matrix);
      for (let j = 0; j < SPARKS; j++) {
        const f = (this.time * 0.45 + j / SPARKS + it.i * 0.13) % 1, // 0 at the road, 1 at the top
          a = this.time * 1.8 + (j * TAU) / SPARKS + phase,
          r = (0.55 + 0.35 * f) * k,
          n = (it.i * SPARKS + j) * 3;
        this.sparkPos[n] = it.p.x + Math.cos(a) * r;
        this.sparkPos[n + 1] = k > 0.01 ? 0.15 + f * 2.4 : -50;
        this.sparkPos[n + 2] = it.p.z + Math.sin(a) * r;
      }
      o.position.y = 0.045;
      o.rotation.set(0, 0, 0);
      o.scale.setScalar(k * (1 + 0.08 * Math.sin(this.time * 5 + phase)));
      o.updateMatrix();
      this.rings.setMatrixAt(it.i, o.matrix);
      o.position.y = 0;
      o.scale.setScalar(k);
      o.updateMatrix();
      this.beams.setMatrixAt(it.i, o.matrix);
    }
    for (const m of [this.cans, this.rings, this.halos, this.beams]) m.instanceMatrix.needsUpdate = true;
    this.sparks.geometry.attributes.position.needsUpdate = true;
  }
}
