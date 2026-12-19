import {roadSurface} from "./landscape.js";
import { Sky } from "three/addons/objects/Sky.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { T, V, PI, TAU, mix, range, up } from "./common.js";
// Procedural material and mesh helpers.
const standard = (color, props = {}) => new T.MeshStandardMaterial({ color, ...props });
const flat = (color, intensity = 1) =>
  new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(intensity) });
const cube = new T.BoxGeometry(),
  unitCylinder = new T.CylinderGeometry(1, 1, 1, 10);
function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const o = new T.Mesh(geometry, material);
  o.position.set(x, y, z);
  parent.add(o);
  o.castShadow = o.receiveShadow = true;
  return o;
}
function box(parent, m, x, y, z, w, h, d, bevel = 0) {
  const o = mesh(parent, bevel ? new RoundedBoxGeometry(w, h, d, 2, bevel) : cube, m, x, y, z);
  if (!bevel) o.scale.set(w, h, d);
  return o;
}
function texture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}
function surface(vertices, indices, uv) {
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  if (uv) geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}
function scatter(scene, geo, mat, items, shadow = true) {
  const inst = new T.InstancedMesh(geo, mat, items.length),
    tmp = new T.Object3D();
  items.forEach(([x, y, z, w, h, d, yaw = 0, rx = 0, rz = 0, color], i) => {
    tmp.position.set(x, y, z);
    tmp.scale.set(w, h, d);
    tmp.rotation.set(rx, yaw, rz, "YXZ");
    tmp.updateMatrix();
    inst.setMatrixAt(i, tmp.matrix);
    if (color) inst.setColorAt(i, new T.Color(color));
  });
  inst.castShadow = shadow;
  inst.receiveShadow = true;
  scene.add(inst);
  return inst;
}
function noiseMap(grass = false) {
  return texture(1024, 1024, (c, w, h) => {
    const data = c.createImageData(w, h);
    for (let i = 0; i < data.data.length; i += 4) {
      let a = range(37, 94) + (Math.random() < 0.04 ? range(0, 90) : 0);
      data.data.set(grass ? [a * 0.78, a * 1.16, a * 0.49, 255] : [a * 0.89, a * 0.92, a, 255], i);
    }
    c.putImageData(data, 0, 0);
    for (let i = 0; i < 2000; i++) {
      c.fillStyle = "rgba(15,14,21," + range(0.01, 0.09) + ")";
      c.fillRect(range(0, w), range(0, h), range(1, 9), range(10, 190));
    }
    if (grass) return;
    for (let x of [240, 352, 675, 787]) {
      const grad = c.createLinearGradient(x - 33, 0, x + 33, 0);
      grad.addColorStop(0, "#0a0a1000");
      grad.addColorStop(0.5, "#0a0a1045");
      grad.addColorStop(1, "#0a0a1000");
      c.fillStyle = grad;
      c.fillRect(x - 33, 0, 66, h);
    }
    for (let i = 0; i < 13; i++) {
      let x = range(0, w),
        y = range(0, h);
      c.beginPath();
      c.moveTo(x, y);
      for (let j = 0; j < 23; j++) c.lineTo((x += range(-14, 11)), (y += range(-6, 16)));
      c.strokeStyle = "#0c0b1044";
      c.lineWidth = range(0.4, 2);
      c.stroke();
    }
  });
}
function lettering(text, bg, fg, wide = 1024) {
  return texture(wide, 154, (c, w, h) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.fillStyle = fg;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "italic 1000 117px Arial";
    c.fillText(text, w / 2, h * 0.54, w * 0.92);
  });
}
function landscape(g) {
  const scene = g.scene,
    t = g.track,
    metal = standard(0x67717c, { metalness: 0.62, roughness: 0.43 }),
    black = standard(0x171a21);
  function strip(x1, x2, y, mat, reps) {
    let verts = [],
      idx = [],
      uv = [];
    for (let i = 0; i <= t.n; i++) {
      const a = t.nodes[i % t.n];
      for (const x of [x1, x2]) {
        const p = a.p.clone().addScaledVector(a.right, x);
        verts.push(p.x, y, p.z);
        uv.push(x === x1 ? 0 : 1, (i / t.n) * reps);
      }
      const k = i * 2;
      if (i) idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
    const o = mesh(scene, surface(verts, idx, uv), mat);
    o.castShadow = false;
    return o;
  }
 const grass=g.maps.grass;grass.repeat.set(350,350);
  const ground = mesh(scene, new T.PlaneGeometry(1600, 1600), standard(0x9aac80, { map: grass }), 0, -0.02, 0);
  ground.rotation.x = -PI / 2;
  ground.castShadow = false;
  g.asphalt = strip(
    -10.7,
    10.7,
    0,
    roadSurface(g),
    68,
  );
  const curb = texture(128, 512, (c, w, h) => {
    c.fillStyle = "#f5f2e9";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#e73119";
    c.fillRect(0, 0, w, h / 2);
    for (let j = 0; j < 16; j++) {
      c.fillStyle = "#20192166";
      c.fillRect(0, j * 32, 128, 4);
    }
  });
  const line=texture(256,512,(ctx,w,h)=>{
    ctx.fillStyle='#e2dfce';ctx.fillRect(0,0,w,h);
    for(let j=0;j<18000;j++){ctx.fillStyle=j%4?'#42393259':'#302820b3';ctx.fillRect(Math.random()*w,Math.random()*h,Math.random()*6+.5,Math.random()*2+.35)}
  });
  const white=standard(0xf7f5f1,{map:line,roughness:.73});
  for (const sign of [-1, 1]) {
    strip(sign * 7.92 - 0.085, sign * 7.92 + 0.085, 0.012, white, 144);
    strip(sign * 8.51 - 0.48, sign * 8.51 + 0.48, 0.025, standard(0xffffff, { map: curb }), 188);
  }
  const dash = texture(16, 256, (c) => {
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 16, 108);
  });
  strip(-0.054, 0.054, 0.012, standard(0xebeadc, { map: dash, alphaTest: 0.5 }), 105);
  const grid = [],
    poles = [],
    rails = [],
    bases = [],
    lit = [],
    tyres = [],
    beacons = [],
    arrows = [],
    chevs = [],
    lamps = [];
  for (let i = 0; i < 10; i++) {
    const a = t.at([-22, -17, -12, -7, -2.8][i % 5] - (i >= 5 ? 24 : 0)),
      x = i % 2 ? 2.15 : -2.15;
    const p = a.p.clone().addScaledVector(a.right, x).addScaledVector(a.dir, 2.55);
    grid.push([p.x, 0.017, p.z, 2.94, 0.01, 0.105, a.yaw]);
    for (const side of [-1, 1]) {
      const q = p
        .clone()
        .addScaledVector(a.right, side * 1.42)
        .addScaledVector(a.dir, -0.57);
      grid.push([q.x, 0.017, q.z, 0.105, 0.01, 1.2, a.yaw]);
    }
  }
  scatter(scene, cube, white, grid, false);
  const flag = texture(512, 128, (c, w, h) => {
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 4; j++) {
        c.fillStyle = (i + j) % 2 ? "#faf9ea" : "#15151c";
        c.fillRect(i * 32, j * 32, 32, 32);
      }
  });
  flag.repeat.x = 2;
  box(scene, standard(0xffffff, { map: flag }), 0, 0.01, 0, 16, 0.022, 2);
  for (const { mid: p, yaw, length: l, side, i, gate, wall } of t.walls) {
    const a = t.at(i * t.step),
      inward = a.right.multiplyScalar(-side),
      q = p.clone().addScaledVector(inward, 0.18);
    if (gate) {
      const o = box(scene, metal, p.x, 0.54, p.z, 0.48, 1.08, l);
      o.rotation.y = yaw;
      t.gates.push({ o, b: wall });
      continue;
    }
    bases.push([p.x, 0.23, p.z, 0.51, 0.46, l, yaw]);
    for (const y of [0.59, 0.9]) rails.push([q.x, y, q.z, 0.15, 0.255, l, yaw]);
    for (const j of [0, 0.49])
      poles.push([p.x + Math.sin(yaw) * l * j, 0.61, p.z + Math.cos(yaw) * l * j, 0.16, 1.22, 0.14, yaw]);
    const r = q.clone().addScaledVector(inward, 0.1);
    beacons.push([r.x, 0.94, r.z, 0.035, 0.1, 0.4, yaw]);
    if (i % 12 === 0) {
      const p = a.p.clone().addScaledVector(inward, -11.6),
        m = p.clone().addScaledVector(inward, 1.42);
      poles.push([p.x, 4.2, p.z, 0.12, 8.4, 0.12, yaw], [m.x, 8.38, m.z, 2.94, 0.12, 0.12, yaw]);
      const h = p.clone().addScaledVector(inward, 2.96);
      rails.push([h.x, 8.37, h.z, 1.25, 0.18, 0.51, yaw]);
      lit.push([h.x, 8.26, h.z, 1.18, 0.07, 0.44, yaw]);
      lamps.push(h);
    }
    const bend = a.dir.clone().cross(t.at(i * t.step + 13).dir).y;
    if (Math.abs(bend) > 0.17 && bend * side > 0) {
      arrows.push([p.x, 1.97, p.z, 0.12, 1.35, 2.6, yaw]);
      poles.push([p.x, 1.52, p.z, 0.12, 1.6, 0.12, yaw]);
      for (const z of [-0.49, 0.49])
        for (const v of [-1, 1]) {
          const h = p.clone().addScaledVector(inward, 0.09).addScaledVector(a.dir, z);
          chevs.push([h.x, 1.97 + 0.226 * v, h.z, 0.045, 0.195, 0.76, yaw, -v * 0.76]);
        }
      if (i % 6 === 0)
        for (let j = 0; j < 3; j++)
          for (let y = 0; y < 4; y++) {
            const h = p
              .clone()
              .addScaledVector(inward, -0.73)
              .addScaledVector(a.dir, j * 0.77);
            tyres.push([h.x, 0.14 + y * 0.281, h.z, 0.4, 0.267, 0.4, 0, 0, 0, j === 1 ? 0xad3025 : 0x1b1b22]);
          }
    }
  }
  scatter(scene, cube, standard(0x747579), bases);
  scatter(scene, cube, metal, rails);
  scatter(scene, cube, black, poles);
  scatter(scene, cube, flat(0xff5421, 1.8), beacons, false);
  scatter(scene, cube, black, arrows);
  scatter(scene, cube, flat(0xffcb37, 2.4), chevs, false);
  scatter(scene, unitCylinder, standard(0xffffff), tyres, false);
  scatter(scene, cube, flat(0xffdfbf, 4), lit, false);
  g.lampSites = lamps;
  g.lights = Array.from({ length: 6 }, () => {
    const l = new T.PointLight(0xffbb79, 0, 27, 1.65);
    scene.add(l);
    return l;
  });
  const boost = texture(256, 512, (c, w, h) => {
    c.fillStyle = "#171924";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#fcad28";
    c.lineWidth = 14;
    c.strokeRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(36, 130 + i * 105);
      c.lineTo(128, 61 + i * 105);
      c.lineTo(220, 130 + i * 105);
      c.stroke();
    }
  });
  for (const { p, yaw, angle, len, h, ramp } of t.ramps) {
    const r = box(
      scene,
      standard(0xffffff, { map: boost, emissiveMap: boost, emissive: 0x775511 }),
      p.x,
      ramp.position.y,
      p.z,
      4.3,
      h,
      len,
    );
    r.quaternion.copy(ramp.quaternion);
  }
  const orange = standard(0xf74207);
  for (const a of t.cones) {
    const o = (a.o = new T.Group());
    scene.add(o);
    box(o, black, 0, -0.284, 0, 0.45, 0.072, 0.45);
    mesh(o, new T.CylinderGeometry(0.04, 0.19, 0.58, 10), orange);
    mesh(o, new T.CylinderGeometry(0.092, 0.118, 0.1, 10), white, 0, 0.05, 0);
  }
  // Start gantry, grandstand banners and trackside pylons.
  for (const side of [-1, 1]) {
    box(scene, black, side * 10, 3.4, 0, 0.52, 6.8, 0.66);
    box(scene, flat(0xd5ff38, 1.8), side * 10, 3.4, 0.34, 0.14, 6.8, 0.03);
  }
  box(scene, black, 0, 6.35, 0, 20.8, 1.83, 0.62);
  box(
    scene,
    standard(0xffffff, { map: lettering("A P E X   / /   R U S H", "#12151a", "#eff2ed") }),
    0,
    6.39,
    0.32,
    11,
    0.99,
    0.05,
  );
  for (const s of [-1, 1])
    for (let k = 0; k < 4; k++)
      box(scene, flat(0xd0ff22), s * (6.33 + k * 0.87), 6.35, 0.34, 0.52, 1.36, 0.04).rotation.z = -0.35;
  g.bulbs = [];
  for (let k = -1; k <= 1; k++) {
    const m = flat(0x461617);
    g.bulbs.push(m);
    box(scene, m, k * 1.17, 5.12, 0, 1, 0.45, 0.36);
  }
  const banner = standard(0xffffff, { map: lettering("///   APEX  RUSH", "#141622", "#f3f3e7", 768) });
  const banners = [];
  for (let i = 0; i < t.n; i += 9)
    for (const side of [-1, 1]) {
      const a = t.nodes[i],
        p = a.p.clone().addScaledVector(a.right, side * 11.9);
      if (i % 3 === 0 && i % 2 && i < t.n - 12 && !(side === 1 && p.x < 20 && Math.abs(p.z + 44) < 15))
        banners.push([p.x, 1.89, p.z, 7.2, 1.42, 0.12, a.yaw + (side * PI) / 2]);
    }
  scatter(scene, cube, banner, banners);
  vegetation(g);
}
function vegetation(g) {
  const t = g.track,
    scene = g.scene,
    trees = [],
    trunks = [],
    crowns = [],
    palms = [],
    build = [],
    roofs = [],
    windows = [];
  let seed = 576;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    rand = (a, b) => mix(a, b, rnd());
  // Curving serrated palm fronds from a tapered ribbon.
  const vv = [],
    ii = [];
  for (let j = 0; j < 13; j++) {
    const a = (TAU * j) / 13,
      dy = rand(1.8, 5.8),
      len = rand(2.1, 4.2);
    for (let k = 0; k < 21; k++) {
      const f = k / 20,
        x = len * f,
        y = dy * f - 4 * f * f,
        w = (k % 2 ? 0.29 : 0.49) * Math.sin(f * PI) ** 0.65;
      for (const z of [-w, 0, w])
        vv.push(x * Math.cos(a) - z * Math.sin(a), y - Math.abs(z) * 0.6, x * Math.sin(a) + z * Math.cos(a));
      let n = vv.length / 3 - 3;
      if (k) for (let b = n; b < n + 2; b++) ii.push(b, b + 1, b - 3, b - 3, b + 1, b - 2);
    }
  }
  for (let i = 0; i < 365; i++) {
    const a = t.at(rand(0, t.len)),
      p = a.p.clone().addScaledVector(a.right, (rnd() > 0.5 ? 1 : -1) * rand(14, 45));
    if (Math.abs(t.nearest(p).offset) < 13 || (p.x > 5 && p.x < 137 && p.z > -106 && p.z < 123)) continue;
    const h = rand(5, 13),
      v = rand(0.7, 1.25);
    if (i % 3 === 0 || (p.z < 100 && p.x < 0)) {
      const lean = rand(-0.16, 0.16);
      trunks.push([p.x, h / 2, p.z, 0.17, h * 1.03, 0.17, 0, 0, lean]);
      palms.push([p.x - (lean * h) / 2, h, p.z, v, v, v, rand(0, TAU)]);
    }
  }
  scatter(scene, new T.CylinderGeometry(0.67, 1, 1, 7), standard(0x533c34), trunks);
  const citySeed=seed;
  scatter(scene, surface(vv, ii), standard(0x344c2d, { side: T.DoubleSide }), palms);
  // Low ground cover and trackside catch fencing.
 const fence=[],supports=[];
  for(let j=0;j<t.n;j+=2){
   const a=t.nodes[j];
   for(const sign of [-1,1]){
      if (sign > 0 && a.p.x < 12 && (Math.abs(a.p.z - 60) < 16 || Math.abs(a.p.z + 44) < 16)) continue;
      if (j > t.n - 24 || j % 68 > 36 || j < 4) continue;
      const p = a.p.clone().addScaledVector(a.right, sign * 11.23);
      fence.push([p.x, 1.89, p.z, 6.17, 2.33, 1, a.yaw + PI / 2]);
      supports.push([p.x, 1.56, p.z, 0.068, 3.12, 0.068], [p.x, 3.04, p.z, 0.047, 0.042, 6.25, a.yaw]);
    }
  }

  const net = texture(128, 128, (ctx, w, h) => {
    ctx.strokeStyle = "#08090e";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = -128; i <= 256; i += 16) {
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 128, 128);
      ctx.moveTo(i, 0);
      ctx.lineTo(i - 128, 128);
    }
    ctx.stroke();
  });
  net.repeat.set(5, 2);
  scatter(
    scene,
    new T.PlaneGeometry(),
    new T.MeshBasicMaterial({
      map: net,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      opacity: 0.62,
    }),
    fence,
    false,
  );
  scatter(scene, cube, standard(0x33313b), supports, false);
  seed = citySeed;
  for (let i = 0; i < 155; i++) {
    const a = rand(0, TAU),
      r = rand(226, 348),
      x = 102 + Math.cos(a) * r,
      z = Math.sin(a) * r,
      w = rand(9, 26),
      h = rand(14, 74),
      d = rand(9, 26);
    if (Math.abs(t.nearest(new V(x, 0, z)).offset) < 38) continue;
    build.push([x, h * 0.5, z, w, h, d, 0, 0, 0, [0x8d878d, 0xcfc7c2, 0x848c98, 0x697385][i % 4]]);
    roofs.push([x, h + 0.87, z, w * 0.78, 1.8, d * 0.76]);
    if(i%3===0)build.push([x,h+3.6,z,w*.62,7.25,d*.68,0,0,0,0x9297a4]);
    if(i%4===1)roofs.push([x+w*.4,h+1.64,z+d*.14,w*.11,3.3,d*.26]);
    if (i % 4 === 0) roofs.push([x, h + 4, z, 0.32, 10, 0.32]);
  }
  const city = texture(512,1024,(c,w,h)=>{
    c.fillStyle="#20242d";c.fillRect(0,0,w,h);
    for(let y=0;y<h;y+=32)for(let x=0;x<w;x+=32){
     const l=rnd(),tint=l<.085?"#ffd499":l<.15?"#a7bbcc":l<.5?"#495566":"#303d4d";
     c.fillStyle=tint;c.fillRect(x+2,y+2,29,24);
     c.fillStyle="#ffffff29";c.fillRect(x+3,y+3,26,rnd()*12);
     c.fillStyle="#1e222c9c";c.fillRect(x+15,y+2,1.8,26);
     if(l<.15)c.fillRect(x+2,y+14,27,3);
     c.fillStyle=y%256===0?"#757a84":"#141922";c.fillRect(x,y+28,32,4);
     if(x%128===0){c.fillStyle="#737883";c.fillRect(x,y,4,32)}
    }
  });
  g.cityMat = standard(0xffffff, { map: city, emissiveMap: city, metalness: 0.32, roughness:.33 });
  scatter(scene, cube, g.cityMat, build, false);
  scatter(scene, cube, standard(0x3e4048), roofs, false);
  for (let j = 0; j < 2; j++) {
    const verts = [],
      idx = [];
    let h = 35;
    for (let k = 0; k <= 320; k++) {
      const a = (TAU * k) / 320,
        r = 425 + j * 95;
      h = h * 0.8 + rand(0, 17);
      verts.push(
        90 + r * Math.cos(a),
        -4,
        r * Math.sin(a),
        90 + r * Math.cos(a),
        h + 22 * Math.sin(5 * a + j) + j * 24,
        r * Math.sin(a),
      );
      if (k) {
        let n = k * 2;
        idx.push(n - 2, n - 1, n, n, n - 1, n + 1);
      }
    }
    const m = standard(j ? 0x65506c : 0x4e485c, { side: T.DoubleSide });
    mesh(scene, surface(verts, idx), m).castShadow = false;
  }
}
function setupSky(g) {
  const sky = (g.sky = new Sky());
  sky.scale.setScalar(3400);
  g.scene.add(sky);
  // Keep the atmospheric scattering from Sky, art-direct the horizon, solar disc and upper sky.
  const m = sky.material;
  m.uniforms.dusk = { value: 1 };
  m.fragmentShader =
    "uniform float dusk;\n" +
    m.fragmentShader.replace(
      "gl_FragColor = vec4( retColor, 1.0 );",
      `
 float h=max(direction.y,0.);
 float d=distance(direction,vSunDirection);
 vec3 warm=mix(vec3(2.6,.52,.135),vec3(.43,.18,.36),smoothstep(.015,.28,h));
 warm=mix(warm,vec3(.04,.095,.28),smoothstep(.19,.65,h));
 warm+=min(retColor,vec3(4.))*.18+vec3(1.,.45,.12)*(.035/(.012+d*d));
 vec3 dark=mix(vec3(.076,.087,.22),vec3(.003,.008,.035),smoothstep(0.,.45,h));
 float star=fract(sin(dot(floor(direction.xy*900.),vec2(12.9898,78.233)))*43758.5453);
 dark+=smoothstep(.998,1.,star)*smoothstep(.12,.46,h)*.85;
 vec3 col=mix(dark,warm,dusk)+mix(vec3(1.,1.4,2.),vec3(16.,10.,4.),dusk)*(1.-smoothstep(.034,.035,d));
 col*=mix(.035,1.,smoothstep(-.14,.018,direction.y));gl_FragColor=vec4(col,1.);`,
    );
  const u = m.uniforms;
  u.turbidity.value = 4;
  u.rayleigh.value = 1.6;
  u.mieCoefficient.value = 0.006;
  u.mieDirectionalG.value = 0.89;
  g.sun = new T.DirectionalLight();
  g.scene.add(g.sun, g.sun.target);
  g.sun.castShadow = true;
  const sh = g.sun.shadow;
  Object.assign(sh.camera, { near: 1, far: 175, left: -34, right: 34, top: 34, bottom: -34 });
  sh.camera.updateProjectionMatrix();
  sh.bias = -0.00035;
  sh.normalBias = 0.025;
  g.hemi = new T.HemisphereLight();
  g.scene.add(g.hemi);
  g.pmrem = new T.PMREMGenerator(g.renderer);
  g.environments = [];
}
function lighting(g, night) {
  g.night = night;
  const u = g.sky.material.uniforms;
  g.sunDir = new V(-0.53, night ? 0.32 : 0.162, -0.81).normalize();
  u.sunPosition.value.copy(g.sunDir);
  u.dusk.value = night ? 0 : 1;
  g.scene.fog = new T.FogExp2(night ? 0x151936 : 0xfb8662, night ? 0.005 : 0.00355);
  g.hemi.color.set(night ? 0x839dfa : 0xfff4f3);
  g.hemi.groundColor.set(night ? 0x514978 : 0x8a86a5);
  g.hemi.intensity = night ? 0.72 : 1.26;
  g.sun.color.set(night ? 0x7899ff : 0xffc680);
  g.sun.intensity = night ? 1.18 : 4.4;
  g.cityMat.emissive.set(night ? 0xffbf89 : 0x36303a);
  g.renderer.toneMappingExposure = night ? 1.17 : 1;
  if (!g.environments[+night]) {
    const env = new T.Scene();
    env.add(g.sky.clone());
    g.environments[+night] = g.pmrem.fromScene(env, 0.025, 0.1, 5000);
  }
  g.scene.environment = g.environments[+night].texture;
  g.scene.environmentIntensity = night ? 0.72 : 0.68;
  for (const c of g.cars) {
    c.model.paint.envMap = night ? g.scene.environment : g.hdrEnv.texture;
    c.model.paint.envMapIntensity = night ? 1.1 : 1.05;
    c.model.paint.needsUpdate = true;
  }
  g.lights.forEach((l) => {
    l.intensity = night ? 103 : 0;
    l.visible = night;
  });
  for (const c of g.cars) c.model.heads.forEach((l) => (l.intensity = c.id ? 72 : 111));
}

export {
  standard,
  flat,
  cube,
  unitCylinder,
  mesh,
  box,
  texture,
  surface,
  scatter,
  noiseMap,
  lettering,
  landscape,
  setupSky,
  lighting,
};
