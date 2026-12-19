import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { T, C, V, Q, PI, TAU, clamp, mix, range, view } from "./common.js";
import { standard, flat, mesh, box, texture, surface, lettering } from "./scene.js";
// Bake rigid detail into material batches. Movable panels keep their own pivot.
function batch(o) {
  const sets = new Map();
  for (const m of [...o.children])
    if (m.isMesh) {
      m.updateMatrix();
      const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      geo.applyMatrix4(m.matrix);
      if (!geo.attributes.uv)
        geo.setAttribute("uv", new T.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (!sets.has(m.material)) sets.set(m.material, []);
      sets.get(m.material).push(geo);
      o.remove(m);
    }
  for (const [mat, list] of sets) {
    mesh(o, mergeGeometries(list), mat);
    list.forEach((x) => x.dispose());
  }
}
// Wheels and brake hubs of the whole field, drawn by instancing: one draw call per wheel part for all cars
// instead of one per part per wheel (about 36 draws a car before). Each car keeps its wheel and hub groups,
// which physics, steering and replays move as before; only their meshes are hidden, and every frame (right
// before shadows and the picture are drawn) each instance takes its group's world matrix. A hidden group,
// such as a wheel lost in a crash, gets a zero-size instance.
const zero = new T.Matrix4().makeScale(0, 0, 0),
  tmpMatrix = new T.Matrix4();
class Fleet {
  constructor(scene) {
    this.scene = scene;
    this.groups = [];
    this.sets = null;
    scene.onBeforeRender = () => this.update();
  }
  add(group) {
    this.groups.push(group);
    for (const m of group.children) if (m.isMesh) m.visible = false;
    this.sets = null;
  }
  // Groups sharing geometry and materials share a set; the garage gives the player's rims their own one.
  build() {
    for (const s of this.sets || []) for (const p of s.parts) (this.scene.remove(p.im), p.im.dispose());
    const sets = new Map();
    for (const g of this.groups) {
      const meshes = g.children.filter((m) => m.isMesh),
        key = meshes.map((m) => m.geometry.uuid + m.material.uuid).join();
      if (!sets.has(key)) sets.set(key, { meshes, list: [] });
      sets.get(key).list.push(g);
    }
    this.sets = [...sets.values()].map(({ meshes, list }) => ({
      list,
      parts: meshes.map((m) => {
        const im = new T.InstancedMesh(m.geometry, m.material, list.length);
        im.castShadow = im.receiveShadow = true;
        im.frustumCulled = false; // a few draws; per-instance bounds would cost more than they save
        this.scene.add(im);
        return { im, local: m.matrix.clone(), mat: m.material, child: meshes.indexOf(m) };
      }),
    }));
  }
  shown(o) {
    for (; o; o = o.parent) {
      if (!o.visible) return false;
      if (o === this.scene) return true;
    }
    return false;
  }
  update() {
    if (!this.sets) this.build();
    for (const s of this.sets)
      for (const p of s.parts)
        for (const g of s.list)
          if (g.children[p.child].material !== p.mat) {
            this.build(); // a material was swapped (garage rims): regroup once
            return this.update();
          }
    for (const s of this.sets)
      s.list.forEach((g, i) => {
        const on = this.shown(g);
        for (const p of s.parts) p.im.setMatrixAt(i, on ? tmpMatrix.multiplyMatrices(g.matrixWorld, p.local) : zero);
      });
    for (const s of this.sets) for (const p of s.parts) p.im.instanceMatrix.needsUpdate = true;
  }
}
function panel(parent, mat, pts) {
  const idx = [];
  for (let i = 2; i < pts.length; i++) idx.push(0, i - 1, i);
  mat.side = T.DoubleSide;
  return mesh(parent, surface(pts.flat(), idx), mat);
}
function bar(o, m, a, b, w, h = w) {
  const p = new V(...a),
    q = new V(...b),
    mid = p.clone().lerp(q, 0.5);
  const r = box(o, m, ...mid.toArray(), w, h, p.distanceTo(q));
  r.quaternion.setFromUnitVectors(new V(0, 0, 1), q.sub(p).normalize());
  return r;
}
const rubber = standard(0x101117, { roughness: 0.77 }),
  alloy = standard(0xaeb1b9, { metalness: 0.9, roughness: 0.23 }),
  carbon = standard(0x161821, { metalness: 0.47, roughness: 0.31 }),
  vent = standard(0x05060a, { roughness: 0.84 });
// Convert Cannon rotations before interpolating between physics steps.
const interpolator = new Q(),
  wheelTemplates = [];
function wheel(side) {
  if (wheelTemplates[+(side > 0)]) return wheelTemplates[+(side > 0)].clone();
  const o = new T.Group();
  function disc(r, d, x, m) {
    const c = mesh(o, new T.CylinderGeometry(r, r, d, 40), m, x * side, 0, 0);
    c.rotation.z = PI / 2;
  }
  disc(0.348, 0.279, 0, rubber);
  disc(0.29, 0.289, 0, carbon);
  disc(0.249, 0.012, 0.15, vent);
  disc(0.207, 0.012, 0.157, alloy);
  disc(0.186, 0.012, 0.164, carbon);
  for (const r of [0.27, 0.308, 0.336]) {
    const ring = mesh(
      o,
      new T.TorusGeometry(r, r === 0.27 ? 0.012 : 0.005, 5, 40),
      r === 0.27 ? alloy : rubber,
      0.145 * side,
    );
    ring.rotation.y = PI / 2;
  }
  for (let j = 0; j < 10; j++) {
    const a = (j * PI) / 5;
    for (const k of [-1, 1]) {
      const b = a + 0.1 * k;
      bar(
        o,
        alloy,
        [0.182 * side, 0.055 * Math.sin(a), 0.055 * Math.cos(a)],
        [0.152 * side, 0.26 * Math.sin(b), 0.26 * Math.cos(b)],
        0.025,
        0.018,
      );
    }
  }
  disc(0.078, 0.04, 0.173, carbon);
  disc(0.044, 0.012, 0.197, alloy);
  disc(0.025, 0.014, 0.201, vent);
  tread(o, side);
  batch(o);
  wheelTemplates[+(side > 0)] = o;
  return o.clone();
}
class Coupe {
  constructor(c) {
    const root = (this.root = new T.Group());
    c.g.scene.add(root);
    this.c = c;
    this.parts = [];
    this.panels = [];
    this.heads = [];
    this.wheels = [];
    const paint = (this.paint = new T.MeshPhysicalMaterial({
      color: c.color,
      metalness: 0.57,
      roughness: 0.215,
      clearcoat: 1,
      clearcoatRoughness: 0.09,
      side: T.DoubleSide,
    }));
    const glass = this.glass = new T.MeshPhysicalMaterial({
      color: 0x142339,
      transparent: true,
      opacity: 0.86,
      metalness: 0.44,
      roughness: 0.09,
      clearcoat: 1,
      side: T.DoubleSide,
    });
    this.brakeGlow = [];
    const glow = texture(64, 64, (ctx) => {
      const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, "#ffffffcc");
      grad.addColorStop(0.4, "#ffffff41");
      grad.addColorStop(1, "#ffffff00");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
    });
    for (const side of [-1, 1]) {
      const lamp = new T.Sprite(
        new T.SpriteMaterial({
          color: 0xff0012,
          map: glow,
          transparent: true,
          blending: T.AdditiveBlending,
          depthWrite: false,
        }),
      );
      lamp.position.set(side * 0.65, 0.12, 2.34);
      lamp.scale.set(0.91, 0.46, 1);
      root.add(lamp);
      this.brakeGlow.push(lamp);
    }
    const tail = (this.tail = flat(0xff0802, 3)),
      led = (this.led = flat(0xfff9ec, 3.5));
    const part = (name, x, y, z, w, h, d) => {
      const o = new T.Group();
      root.add(o);
      o.position.set(x, y, z);
      this.parts.push({ o, name, dims: [w, h, d] });
      return o;
    };
    const shell = new T.Group();
    root.add(shell);
    this.shell = shell;
    const body = new T.Group();
    shell.add(body);
    // Longitudinal sections. The lower shoulder traces a cutout at each wheel.
    const profile = [
      [-2.24, 0.83, 0.012],
      [-2.12, 0.963, 0.097],
      [-1.74, 1.024, 0.204],
      [-1.39, 1.045, 0.252],
      [-1.03, 1.001, 0.266],
      [-0.78, 0.966, 0.264],
      [0.26, 0.954, 0.269],
      [0.86, 1.017, 0.306],
      [1.4, 1.065, 0.35],
      [1.98, 1.038, 0.325],
      [2.18, 0.978, 0.282],
      [2.24, 0.908, 0.22],
    ];
    const verts = [],
      idx = [];
    for (let j = 0; j <= 104; j++) {
      let z = mix(-2.24, 2.24, j / 104),
        k = 1;
      while (k < profile.length - 1 && profile[k][0] < z) k++;
      const a = profile[k - 1],
        b = profile[k],
        f = (z - a[0]) / (b[0] - a[0]),
        w = mix(a[1], b[1], f),
        h = mix(a[2], b[2], f);
      const dz = Math.abs(Math.abs(z) - 1.39),
        arch = dz < 0.426 ? -0.195 + Math.sqrt(0.426 ** 2 - dz ** 2) : -0.37;
      const row = [
        [0, h - 0.005],
        [w * 0.55, h - 0.003],
        [w * 0.76, h + 0.023],
        [w * 0.89, h + 0.042],
        [w * 0.975, h + 0.006],
        [w, h - 0.054],
        [w * 1.002, Math.min(h - 0.058, mix(arch, h - 0.06, 0.58))],
        [w * 0.98, arch],
        [0.72, arch - 0.015],
        [0.705, -0.31],
        [0, -0.31],
      ];
      for (const [x, y] of row) verts.push(x, y, z);
      for (let i = row.length - 2; i > 0; i--) verts.push(-row[i][0], row[i][1], z);
      if (j)
        for (let i = 0; i < 20; i++) {
          let n = j * 20 + i,
            r = j * 20 + ((i + 1) % 20);
          idx.push(n - 20, n, r, r, r - 20, n - 20);
        }
    }
    const geo = surface(verts, idx);
    mesh(body, geo, paint);
    box(body, vent, 0, -0.03, 0, 1.52, 0.56, 4.43, 0.06);
    box(body, carbon, 0, -0.355, 0, 1.88, 0.079, 2.01, 0.03);
    // Glasshouse, frame and recessed cabin.
    const windows = (this.windows = new T.Group());
    root.add(windows);
    box(body, vent, 0, 0.31, 0.12, 1.47, 0.074, 1.74);
    box(body, paint, 0, 0.731, 0.21, 1.466, 0.092, 1.12, 0.046);
    box(body, carbon, 0, 0.775, 0.21, 1.294, 0.014, 1.05);
    panel(windows, glass, [
      [-0.885, 0.285, -1.115],
      [0.885, 0.285, -1.115],
      [0.703, 0.733, -0.338],
      [-0.703, 0.733, -0.338],
    ]);
    panel(windows, glass, [
      [-0.705, 0.74, 0.733],
      [0.705, 0.74, 0.733],
      [0.85, 0.34, 1.624],
      [-0.85, 0.34, 1.624],
    ]);
    const hood = part("hood", 0, 0.213, -1.61, 1.54, 0.072, 1.06);
    box(hood, paint, 0, 0, 0, 1.51, 0.059, 1.095, 0.028).rotation.x = -0.158;
    for (const side of [-1, 1]) {
      panel(windows, glass, [
        [0.897 * side, 0.281, -1.075],
        [0.716 * side, 0.728, -0.342],
        [0.719 * side, 0.727, 0.71],
        [0.913 * side, 0.335, 1.386],
      ]);
      bar(body, paint, [0.89 * side, 0.27, -1.11], [0.7 * side, 0.735, -0.334], 0.071, 0.065);
      bar(body, paint, [0.897 * side, 0.33, 1.58], [0.7 * side, 0.727, 0.71], 0.116, 0.087);
      panel(body, paint, [
        [0.716 * side, 0.733, 0.71],
        [0.907 * side, 0.318, 1.21],
        [0.942 * side, 0.318, 1.641],
        [0.836 * side, 0.341, 1.63],
      ]);
      bar(body, carbon, [0.897 * side, 0.302, 0.48], [0.712 * side, 0.735, 0.391], 0.046, 0.064);
      box(body, carbon, 0.4 * side, 0.46, 0.39, 0.472, 0.477, 0.252, 0.11).rotation.x = 0.18;
      for (let k = 0; k < 4; k++)
        box(hood, vent, side * 0.502, 0.045 + 0.015 * k, 0.012 + 0.094 * k, 0.269, 0.021, 0.046).rotation.x =
          -0.19;
      const door = part("door", side * 0.973, -0.022, -0.079, 0.078, 0.578, 1.591);
      box(door, paint, 0, 0, 0, 0.059, 0.543, 1.55, 0.029);
      box(door, carbon, 0.034 * side, 0.154, 0.529, 0.011, 0.031, 0.197);
      panel(door, carbon, [
        [0.042 * side, -0.233, -0.774],
        [0.042 * side, -0.171, 0.64],
        [0.042 * side, 0.138, 0.801],
        [0.042 * side, -0.24, 0.795],
      ]);
      box(body, carbon, side * 0.954, -0.348, 0, 0.18, 0.106, 1.949, 0.03);
      box(body, paint, side * 1.047, -0.336, 0.012, 0.012, 0.025, 1.884);
      for (let j = 0; j < 4; j++)
        box(body, vent, side * 1.028, 0.056 - j * 0.058, 0.883, 0.02, 0.032, 0.179).rotation.y = side * 0.18;
      const mirror = part("mirror", side * 1.046, 0.386, -0.715, 0.29, 0.132, 0.169);
      bar(mirror, carbon, [-side * 0.189, -0.083, 0.055], [0, 0, 0], 0.035);
      box(mirror, paint, 0, 0, 0, 0.254, 0.117, 0.155, 0.053);
      box(mirror, alloy, 0, 0, 0.078, 0.204, 0.078, 0.009);
      // Flush wheel arch lips, intake and shoulder highlights.
      for (const z of [-1.39, 1.39])
        for (let j = 0; j < 20; j++) {
          const point = (a) => [
            side * ((z > 0 ? 1.063 : 1.04) - 0.036 * Math.cos(a) ** 2),
            -0.192 + 0.42 * Math.sin(a),
            z + 0.42 * Math.cos(a),
          ];
          bar(body, paint, point((j * PI) / 20), point(((j + 1) * PI) / 20), 0.04, 0.042);
        }
    }
    const rear = part("rear bumper", 0, -0.206, 2.148, 2.03, 0.368, 0.311);
    box(rear, paint, 0, 0, 0, 2.014, 0.347, 0.29, 0.108);
    box(rear, vent, 0, -0.07, 0.119, 1.888, 0.229, 0.112, 0.042);
    box(rear, carbon, 0, -0.174, 0.055, 2.085, 0.059, 0.34, 0.02);
    for (let k = -3; k <= 3; k++)
      box(rear, carbon, k * 0.142, -0.144, 0.173, 0.021, 0.139, 0.174).rotation.x = -0.242;
    box(body, carbon, 0, 0.111, 2.218, 1.973, 0.268, 0.111, 0.054);
    box(body, vent, 0, 0.124, 2.269, 1.88, 0.196, 0.021);
    box(body, tail, 0, 0.161, 2.289, 1.809, 0.024, 0.015);
    const plate = standard(0xffffff, { map: lettering("APEX", "#101117", "#faf9ef", 440) });
    box(rear, plate, 0, 0.029, 0.186, 0.449, 0.144, 0.015);
    const front = part("front bumper", 0, -0.203, -2.151, 2, 0.333, 0.304);
    box(front, paint, 0, 0, 0, 1.969, 0.33, 0.292, 0.105);
    box(front, vent, 0, -0.01, -0.142, 1.77, 0.196, 0.061, 0.024);
    box(front, carbon, 0, -0.17, -0.055, 2.061, 0.063, 0.399);
    const wing = part("wing", 0, 0.546, 1.947, 2.17, 0.1, 0.3);
    box(wing, carbon, 0, 0.043, 0, 2.184, 0.052, 0.295, 0.024).rotation.x = -0.083;
    for (const side of [-1, 1]) {
      box(wing, carbon, side * 0.589, -0.083, 0, 0.042, 0.257, 0.128).rotation.x = 0.38;
      box(wing, carbon, side * 1.095, 0.054, 0, 0.035, 0.147, 0.369, 0.016).rotation.x = -0.15;
      box(wing, paint, side * 1.115, 0.059, 0, 0.007, 0.035, 0.291).rotation.x = -0.15;
      for (let k = 0; k < 3; k++)
        box(body, tail, side * (0.511 + k * 0.141), 0.103, 2.29, 0.066, 0.115, 0.025).rotation.z = -0.39;
      for (let k = 0; k < 2; k++) {
        const pipe = mesh(
          rear,
          new T.CylinderGeometry(0.082, 0.082, 0.133, 20),
          alloy,
          side * (0.648 + k * 0.174),
          -0.089,
          0.17,
        );
        pipe.rotation.x = PI / 2;
        const hole = mesh(
          rear,
          new T.CylinderGeometry(0.064, 0.064, 0.014, 20),
          vent,
          side * (0.648 + k * 0.174),
          -0.089,
          0.234,
        );
        hole.rotation.x = PI / 2;
      }
      box(body, carbon, side * 0.684, 0.048, -2.167, 0.555, 0.127, 0.184, 0.043).rotation.y = -0.21 * side;
      for (let k = 0; k < 2; k++)
        box(body, led, side * 0.683, 0.022 + k * 0.055, -2.259, 0.488, 0.021, 0.032).rotation.y = -0.21 * side;
      if (!c.id || side > 0) {
        const l = new T.SpotLight(0xebf6ff, 0, 65, 0.51, 0.62, 1.53);
        l.position.set(c.id ? 0 : side * 0.7, 0.14, -2.33);
        l.target.position.set(side * 0.91, -1.01, -16);
        root.add(l, l.target);
        this.heads.push(l);
      }
    }
    for (let i = 0; i < 4; i++) {
      const o = wheel(i % 2 ? 1 : -1);
      root.add(o);
      this.wheels.push(o);
    }
    trim(c, this, body, hood, rear, wing, paint);
    for (const o of [body, windows, ...this.parts.map((p) => p.o)]) batch(o);
    for (const o of [body, ...this.parts.map((p) => p.o)])
      for (const m of o.children) {
        const p = m.geometry.attributes.position;
        this.panels.push({
          m,
          p,
          base: p.array.slice(),
          normal: m.geometry.attributes.normal.array.slice(),
          offset: o.position,
        });
      }
    // While the car is undamaged, the shell, every panel and the glass draw as one mesh per material. A dent,
    // a lost panel or broken glass switches the car back to its separate parts (the ones damage works on),
    // and a repair switches it back. Same geometry and materials, so the look is identical.
    this.detailed = [body, windows, ...this.parts.map((p) => p.o)];
    this.whole = new T.Group();
    root.add(this.whole);
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert(),
      sets = new Map();
    for (const o of this.detailed)
      for (const m of o.children)
        if (m.isMesh) {
          const geo = m.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inv, m.matrixWorld));
          if (!sets.has(m.material)) sets.set(m.material, []);
          sets.get(m.material).push(geo);
        }
    // Thin trim (bolts, pinstripes, exhaust tips, carbon weave, small badges) casts no shadow: its shadow is
    // under a pixel wide in the shadow map, and each would be one more draw in the shadow pass.
    const main = [paint, glass, carbon, vent, tail, led, plate, this.logo];
    for (const [mat, list] of sets) {
      const m = mesh(this.whole, mergeGeometries(list), mat);
      list.forEach((x) => x.dispose());
      if (!main.includes(mat)) m.castShadow = false;
    }
    this.isWhole = false;
    this.showWhole(true);
    const fleet = (c.g.fleet ??= new Fleet(c.g.scene));
    for (const o of [...this.wheels, ...this.calipers]) fleet.add(o);
    // Soft contact shadow fills the space under the chassis even at low quality.
    const ao = texture(96, 160, (ctx, w, h) => {
      ctx.scale(w, h);
      let grad = ctx.createRadialGradient(0.5, 0.5, 0.22, 0.5, 0.5, 0.5);
      grad.addColorStop(0, "#05020ae0");
      grad.addColorStop(1, "#08041000");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1, 1);
    });
    this.shadow = mesh(
      c.g.scene,
      new T.PlaneGeometry(3.7, 6.9),
      new T.MeshBasicMaterial({ map: ao, transparent: true, depthWrite: false }),
    );
    this.shadow.castShadow = false;
  }
  // Undamaged: the merged meshes. Damaged: the separate parts. Only the parts' meshes are switched, never
  // the part groups, whose visibility is the damage state (a lost door is a hidden group).
  showWhole(on) {
    this.isWhole = on;
    this.whole.visible = on;
    for (const o of this.detailed) for (const m of o.children) m.visible = !on;
  }
  dent(point, normal, vel) {
    const radius = clamp(0.59 + vel * 0.043, 0.73, 2.6),
      amount = clamp((vel - 3) * 0.021, 0.045, 0.81);
    for (const { m, p, offset } of this.panels) {
      if (!m.parent.visible) continue;
      let changed = false;
      const v = new V();
      for (let j = 0; j < p.count; j++) {
        v.fromBufferAttribute(p, j).add(offset);
        const f = 1 - v.distanceTo(point) / radius;
        if (f <= 0) continue;
        const fold = Math.sin(v.x * 22 + v.z * 14) * Math.cos(v.y * 19 - v.z * 12),
          k = amount * f * f;
        v.addScaledVector(normal, -k * (0.93 + fold * 0.33));
        v.y += k * (0.31 + fold * 0.46);
        v.sub(offset);
        p.setXYZ(j, v.x, v.y, v.z);
        changed = true;
      }
      if (changed) {
        p.needsUpdate = true;
        this.dented = true;
        m.geometry.computeVertexNormals();
        m.geometry.computeBoundingSphere();
      }
    }
  }
  repair() {
    this.dented = false;
    for (const { m, p, base, normal } of this.panels) {
      p.array.set(base);
      p.needsUpdate = true;
      const n = m.geometry.attributes.normal;
      n.array.set(normal);
      n.needsUpdate = true;
    }
    for (const part of this.parts) part.o.visible = true;
    this.windows.visible = true;
    this.paint.color.set(this.c.color);
    this.paint.metalness = 0.54;
    this.paint.roughness = 0.194;
  }
  sync(alpha) {
    const c = this.c,
      b = c.b,
      r = this.root;
    r.position.copy(b.previousPosition).lerp(b.position, alpha);
    r.quaternion.copy(b.previousQuaternion).slerp(interpolator.copy(b.quaternion), alpha);
    let whole = !this.dented && this.windows.visible;
    for (const p of this.parts) whole &&= p.o.visible;
    if (whole !== this.isWhole) this.showWhole(whole);
    this.shadow.visible = r.visible && r.position.y < 1.48;
    this.shadow.position.set(r.position.x, 0.032, r.position.z);
    this.shadow.quaternion.copy(r.quaternion);
    this.shadow.rotation.set(-PI / 2, new T.Euler().setFromQuaternion(r.quaternion, "YXZ").y, 0, "YXZ");
    this.shadow.material.opacity = clamp(1.51 - r.position.y, 0, 1);
    this.tail.color.set(0xff0005).multiplyScalar(c.dead ? 0 : c.braking ? 6 : 1.56);
    this.brakeGlow.forEach((l) => (l.material.opacity = c.dead ? 0 : c.braking ? 1 : 0.47));
    this.led.color.set(0xeaf9ff).multiplyScalar(c.dead ? 0 : 3);
    this.heads.forEach((l) => (l.visible = !c.dead && r.visible && (c === c.g.player ? c.g.lightsOn() : c.g.night)));
    this.wheels.forEach((m, i) => {
      const w = c.rv.wheelInfos[i];
      m.visible = i !== c.lost;
      m.position.copy(w.chassisConnectionPointLocal);
      m.position.y -= w.suspensionLength;
      const h = this.calipers[i];
      h.position.copy(m.position);
      h.rotation.y = w.steering;
      h.visible = m.visible;
      m.scale.set(1, i === c.flatTyre ? 0.755 : 1, i === c.flatTyre ? 0.755 : 1);
      m.rotation.set(
        -w.rotation,
        w.steering,
        i === c.bent ? 0.22 * Math.sign(m.position.x) : i === 0 ? 0.0012 * c.damage * Math.sin(w.rotation) : 0,
        "YXZ",
      );
    });
  }
}

// GT trim, brake hardware, tire shoulder detail and the individual race numbers.
function trim(c, m, body, hood, rear, wing, paint) {
  const sides = [-1, 1];
  const weave = texture(64, 64, (ctx, w, h) => {
    for (let x = 0; x < 64; x += 4)
      for (let y = 0; y < 64; y += 4) {
        ctx.fillStyle = (x + y) % 8 ? "#20232a" : "#13151a";
        ctx.fillRect(x, y, 4, 4);
      }
  });
  const fibre = standard(0xffffff, { map: weave, metalness: 0.39, roughness: 0.32 });
  const white = standard(0xd4d9d6, { metalness: 0.35 });
  const racing = texture(1024, 384, (x, w, h) => {
    x.fillStyle = "#101217";
    x.fillRect(0, 0, w, h);
    x.fillStyle = "#d4ff35";
    x.fillRect(0, 0, 311, 384);
    x.fillStyle = "#111217";
    x.font = "italic 1000 225px Arial";
    x.fillText(["27", "18", "44", "05", "92"][c.id], 15, 270, 260);
    x.fillStyle = "#eee";
    x.font = "italic 1000 149px Arial";
    x.fillText("APEX", 345, 199);
    x.fillStyle = "#bfc2c8";
    x.font = "bold 53px Arial";
    x.fillText("R A C I N G    /    G T", 364, 295);
    x.fillStyle = "#d4ff35";
    for (let j = 0; j < 3; j++) {
      x.beginPath();
      x.moveTo(798 + 60 * j, 200);
      x.lineTo(844 + 60 * j, 92);
      x.lineTo(883 + 60 * j, 92);
      x.lineTo(837 + 60 * j, 200);
      x.fill();
    }
  });
  const logo = (m.logo = standard(0xffffff, { map: racing, roughness: 0.32 }));
  m.calipers = [];
  for (const s of sides) {
    const d = m.parts.find((a) => a.name === "door" && a.o.position.x * s > 0).o;
    mesh(d, new T.PlaneGeometry(0.755, 0.286), logo, s * 0.047, 0.039, -0.247).rotation.y = (s * PI) / 2;
    bar(body, white, [s * 0.911, 0.303, -0.95], [s * 0.95, 0.355, 1.217], 0.014);
    // Carbon splitters, bright pinstripes and bonnet channels.
    box(body, carbon, s * 0.971, -0.371, 0, 0.22, 0.052, 2.1, 0.018);

    box(hood, fibre, s * 0.162, 0.033, 0, 0.242, 0.007, 1.074).rotation.x = -0.158;
    box(hood, white, s * 0.31, 0.035, 0, 0.012, 0.008, 1.074).rotation.x = -0.158;
    for (let i = 0; i < 5; i++)
      box(body, carbon, s * 0.708, 0.385 + i * 0.052, 1.49 - i * 0.105, 0.112, 0.018, 0.089).rotation.x = 0.46;
    // Tail grille slats and fasteners.
    for (let j = 0; j < 6; j++) box(body, carbon, s * 0.243, 0.011 + j * 0.021, 2.283, 0.39, 0.009, 0.008);
    for (const z of [-1.39, 1.39])
      for (let j = 0; j < 9; j++) {
        const a = ((j + 0.5) * PI) / 9;
        mesh(
          body,
          new T.SphereGeometry(0.012, 6, 4),
          alloy,
          s * ((z > 0 ? 1.081 : 1.056) - 0.036 * Math.cos(a) ** 2),
          -0.191 + 0.42 * Math.sin(a),
          z + 0.42 * Math.cos(a),
        );
      }
    for (let j = 0; j < 4; j++) box(rear, alloy, s * (0.274 + j * 0.084), -0.118, 0.192, 0.006, 0.021, 0.006);
    for (const k of [-1, 1]) bar(wing, carbon, [s * 0.605, -0.154, 0], [s * 0.88, 0.02, k * 0.082], 0.023);
  }
  for (let i = 0; i < 4; i++) {
    const hub = caliper(i % 2 ? 1 : -1);
    m.root.add(hub);
    m.calipers.push(hub);
  }
  mesh(
    body,
    new T.PlaneGeometry(0.29, 0.045),
    standard(0xffffff, { map: lettering("GT / 6", "#16191f", "#eeeeeb", 600) }),
    0,
    0.08,
    2.295,
  );
  box(body, fibre, 0, 0.779, 0.212, 1.313, 0.009, 1.046);
  for (let i = -1; i <= 1; i++) box(body, paint, i * 0.17, 0.793, 0.616, 0.024, 0.026, 0.209, 0.011);
}
// Brake hub (caliper, disc, strut, spring), built once per side and shared by every car like the wheels,
// so the whole field's hubs draw as a few instanced meshes.
const caliperTemplates = [],
  gold = standard(0xff9b14, { metalness: 0.44 }),
  discMetal = standard(0x686b71, { metalness: 0.77, roughness: 0.43 });
function caliper(s) {
  if (caliperTemplates[+(s > 0)]) return caliperTemplates[+(s > 0)].clone();
  const hub = new T.Group();
  box(hub, gold, s * 0.158, 0.022, 0.18, 0.029, 0.169, 0.078, 0.011);
  const disc = mesh(hub, new T.CylinderGeometry(0.212, 0.212, 0.013, 32), discMetal, s * 0.144);
  disc.rotation.z = PI / 2;
  mesh(hub, new T.CylinderGeometry(0.043, 0.043, 0.33, 10), alloy, -s * 0.21, 0.14);
  for (let k = 0; k < 6; k++)
    mesh(hub, new T.TorusGeometry(0.057, 0.009, 4, 9), gold, -s * 0.21, 0.044 + k * 0.035).rotation.x = PI / 2;
  batch(hub);
  caliperTemplates[+(s > 0)] = hub;
  return hub.clone();
}
function tread(o, side) {
  const tire = texture(1024, 128, (ctx, w, h) => {
    ctx.fillStyle = "#1a1b1f";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#040509";
    ctx.lineWidth = 5;
    for (let i = 0; i < w; i += 24)
      for (const y of [0, h]) {
        ctx.beginPath();
        ctx.moveTo(i, y);
        ctx.lineTo(i + 14, h / 2);
        ctx.stroke();
      }
    for (const j of [27, 50, 78, 101]) {
      ctx.fillStyle = "#08090b";
      ctx.fillRect(0, j, w, 4);
    }
  });
  const band = mesh(
    o,
    new T.CylinderGeometry(0.349, 0.349, 0.258, 56, 1, true),
    standard(0xffffff, { map: tire, bumpMap: tire, bumpScale: 0.009 }),
  );
  band.rotation.z = PI / 2;
  const wall = texture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#101116";
    ctx.fillRect(0, 0, w, h);
    ctx.translate(256, 256);
    ctx.font = "bold 19px Arial";
    ctx.fillStyle = "#9e9c95";
    ctx.textAlign = "center";
    for (const word of ["APEX   •   SPORT", "305 / 30   R20"]) {
      for (let i = 0; i < word.length; i++) {
        ctx.save();
        ctx.rotate((i - word.length / 2) * 0.075);
        ctx.fillText(word[i], 0, -219);
        ctx.restore();
      }
      ctx.rotate(PI);
    }
  });
  const ring = new T.RingGeometry(0.283, 0.337, 56);
  const uv = ring.attributes.uv;
  for (let j = 0; j < uv.count; j++)
    uv.setXY(j, 0.5 + (uv.getX(j) - 0.5) / 0.342, 0.5 + (uv.getY(j) - 0.5) / 0.342);
  mesh(o, ring, standard(0xffffff, { map: wall }), side * 0.149).rotation.y = (side * PI) / 2;
  for (let j = 0; j < 32; j++) {
    const a = (j * TAU) / 32;
    mesh(
      o,
      new T.CircleGeometry(0.006, 5),
      vent,
      side * 0.166,
      0.196 * Math.cos(a),
      0.196 * Math.sin(a),
    ).rotation.y = (side * PI) / 2;
  }
  for (let j = 0; j < 5; j++) {
    const a = (j * TAU) / 5;
    mesh(
      o,
      new T.CylinderGeometry(0.01, 0.01, 0.018, 6),
      alloy,
      side * 0.194,
      0.056 * Math.cos(a),
      0.056 * Math.sin(a),
    ).rotation.z = PI / 2;
  }
}
// A second, short-range camera avoids near-plane clipping on steering and instruments.
class Cockpit {
  constructor(g) {
    this.g = g;
    const s = (this.scene = new T.Scene()),
      rim = standard(0x111316, { roughness: 0.74 }),
      dash = standard(0x1d2026, { roughness: 0.65 });
    this.cam = new T.PerspectiveCamera(66, 1, 0.01, 5);
    this.ambient = new T.HemisphereLight(0xe3edff, 0x776e67, 1.3);
    s.add(this.ambient);
    this.fill = new T.DirectionalLight(0xffcf94, 2.1);
    this.fill.position.set(-1, 3, 2);
    s.add(this.fill);
    const mark = flat(0xcaff21, 1.5);
    box(s, dash, 0, -0.451, -0.937, 3, 0.49, 0.41, 0.085);
    box(s, rim, 0, -0.264, -0.824, 0.623, 0.234, 0.198, 0.059);
    box(s, carbon, 0, -0.24, -0.841, 0.647, 0.226, 0.052, 0.025);
    for (const j of [-1, 1]) {
      bar(s, rim, [j * 0.858, -0.257, -0.812], [j * 1.15, 0.711, -0.823], 0.131, 0.125);
      bar(s, carbon, [j * 0.871, -0.257, -0.797], [j * 1.177, 0.71, -0.831], 0.039);
      box(s, alloy, j * 0.7, -0.295, -0.718, 0.73, 0.015, 0.012);
      box(s, mark, j * 0.7, -0.31, -0.718, 0.73, 0.003, 0.01);
      for (let n = 0; n < 6; n++) box(s, carbon, j * 0.515, -0.352 - n * 0.012, -0.715, 0.184, 0.005, 0.034);
      box(s, alloy, j * 0.195, -0.268, -0.548, 0.043, 0.161, 0.02, 0.01);
      mesh(s, new T.PlaneGeometry(0.037, 0.039), flat(0xeeeef4), j * 0.191, -0.219, -0.535).material =
        flat(0x101216);
      box(s, mark, j * 0.191, -0.219, -0.532, 0.021, 0.004, 0.003);
      if (j === 1) box(s, mark, j * 0.191, -0.219, -0.531, 0.004, 0.021, 0.003);
    }
    this.display = texture(768, 280, () => {});
    this.display.generateMipmaps = false;
    this.display.minFilter = T.LinearFilter;
    mesh(
      s,
      new T.PlaneGeometry(0.416, 0.152),
      new T.MeshBasicMaterial({ map: this.display, toneMapped: false }),
      0,
      -0.181,
      -0.712,
    );
    const hand = (this.steering = new T.Group());
    s.add(hand);
    hand.position.set(0, -0.304, -0.547);
    const grip = mesh(hand, new T.TorusGeometry(0.18, 0.024, 16, 80), rim);
    const attr = grip.geometry.attributes.position;
    for (let i = 0; i < attr.count; i++) attr.setY(i, Math.min(0.132, attr.getY(i)));
    grip.geometry.computeVertexNormals();
    box(hand, mark, 0, 0.133, 0, 0.017, 0.011, 0.047, 0.004);
    for (const side of [-1, 1]) {
      bar(hand, alloy, [side * 0.035, 0, 0], [side * 0.166, 0.031, 0], 0.042, 0.047);
      box(hand, rim, side * 0.092, -0.001, 0.021, 0.095, 0.084, 0.044, 0.016);
      for (const j of [-1, 1])
        for (const i of [-1, 1]) {
          const m = mesh(
            hand,
            new T.CylinderGeometry(0.011, 0.011, 0.01, 16),
            i * j === 1 ? mark : flat(0xfb4131),
            side * 0.093 + i * 0.017,
            0.017 * j,
            0.045,
          );
          m.rotation.x = PI / 2;
        }
    }
    box(hand, rim, 0, 0, 0.012, 0.138, 0.085, 0.074, 0.019);
    const symbol = standard(0xffffff, { map: lettering("APEX", "#161920", "#ffffff", 420) });
    mesh(hand, new T.PlaneGeometry(0.089, 0.032), symbol, 0, 0.006, 0.05);
    this.wipe = new T.Group();
    s.add(this.wipe);
    this.wipe.position.set(-0.35, -0.28, -1.1);
    bar(this.wipe, rim, [0, 0, 0], [0.83, 0.025, 0], 0.01);
    bar(this.wipe, rim, [0.276, 0.049, 0], [1.11, 0.073, 0], 0.021);
    for (let j = 0; j < 6; j++) box(s, carbon, 0.69, -0.367 - j * 0.014, -0.712, 0.137, 0.009, 0.021);
  }
  render() {
    const g = this.g,
      c = g.player,
      r = g.renderer,
      x = this.display.image.getContext("2d");
    this.cam.aspect = view.w / view.h;
    this.cam.fov = this.cam.aspect < 1 ? 87 : 66;
    this.cam.updateProjectionMatrix();
    this.steering.rotation.z = c.steer * 3.48;
    this.wipe.visible = g.climate.rain > 0.12 && !g.climate.tunnel && c.model.windows.visible;
    this.wipe.rotation.z = 0.94 + 0.93 * Math.sin(g.elapsed * 6.8);
    this.fill.intensity = g.night ? 0.46 : g.climate.tunnel ? 0.67 : 2.4;
    this.ambient.intensity = g.night ? 0.64 : 1.27;
    x.fillStyle = "#070a0e";
    x.fillRect(0, 0, 768, 280);
    for (let i = 0; i < 32; i++) {
      x.fillStyle = i > c.rpm / 250 ? "#242830" : i < 21 ? "#b8ff39" : i < 26 ? "#ffb324" : "#ff3832";
      x.fillRect(20 + 23 * i, 17, 18, 25);
    }
    const label = (str, px, py, fs, color = "#edeff1") => {
      x.fillStyle = color;
      x.font = "bold " + fs + "px Arial";
      x.textAlign = "center";
      x.fillText(str, px, py);
    };
    label(Math.round(Math.abs(c.speed) * 3.6), 220, 171, 140);
    label("KM/H", 220, 206, 26);
    label(c.gear === -1 ? "R" : c.gear, 519, 171, 137, "#cfff36");
    label(g.manual ? "MANUAL" : "AUTO", 519, 206, 23);
    label(
      Math.round(c.rpm) +
        " RPM      /      " +
        (g.free ? "FREE DRIVE" : "LAP " + Math.min(3, c.laps.length + 1)) +
        "      /      " +
        Math.round(c.nitro * 100) +
        "% N₂O",
      380,
      255,
      25,
      "#95afc2",
    );
    this.display.needsUpdate = true;
    const auto = r.autoClear;
    r.autoClear = false;
    r.clearDepth();
    r.render(this.scene, this.cam);
    r.autoClear = auto;
  }
}

export { Coupe, alloy, interpolator, Cockpit, bar };
