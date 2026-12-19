import {roadSurface} from "./landscape.js";
import { T, C, V, PI, TAU, dt, wrap } from "./common.js";
import { rigid } from "./physics.js";
import { standard, flat, cube, unitCylinder, mesh, box, texture, scatter, lettering } from "./scene.js";
// Old Port is inside the circuit. Only free drive opens the two service gates.
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
const blocks = [34, 79, 124],
  avenues = [-96, -44, 8, 60, 112];
const roads = [
  ...blocks.map((x) => [x, -96, x, 112]),
  ...avenues.map((z) => [z === 60 || z === -44 ? 2 : 34, z, 124, z]),
];
const names = [
  "EzAspenMedium","EzOakLarge","EzBush","EzPineLarge",
  "FuelCanopy",
  "FuelDispenser",
  "TelegraphPole",
  "PoliceSUV",
  "Sedan1950s",
  "Bank",
  "Hospital",
  "House",
  "Shop",
  "Flat",
  "Flat2",
  "grass_medium_02",
];
export async function districtModels() {
  const loader = new GLTFLoader();
  const list = await Promise.all(
    names.map(async (name) => {
      const { scene } = await loader.loadAsync("/models/" + name + ".glb");
      scene.updateMatrixWorld(true);
      const bounds = new T.Box3().setFromObject(scene),
        size = bounds.getSize(new V()),
        center = bounds.getCenter(new V());
      const mats = new Map();
      scene.traverse((m) => {
        if (!m.isMesh) return;
        let geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
        geo.translate(-center.x, -bounds.min.y, -center.z);
        if (!geo.index) geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, j) => j));
        const key = m.material.uuid + Object.keys(geo.attributes).sort().join();
        if (!mats.has(key)) mats.set(key, { mat: m.material, geos: [] });
        mats.get(key).geos.push(geo);
      });
      const parts = [...mats.values()].map(({ mat, geos }) => ({
        mat,
        geo: geos.length === 1 ? geos[0] : mergeGeometries(geos),
      }));
      
      return [name, { size, parts }];
    }),
  );
  return Object.fromEntries(list);
}
export class District {
  constructor(g, library) {
    this.g = g;
    this.distance = 0;
    this.score = 0;
    this.library = library;this.pavement=[];
   for(const [name,model] of Object.entries(library))for(const part of model.parts)facade(name,part,model.size,g);
    this.traffic = [];
    const batches = {},
      scene = g.scene,
      asphalt = this.road=roadSurface(g,true),
      paint = standard(0xefe2c4),
      kerb = standard(0x787578);
    const stripes = [],
      islands = [],
      lights = [],
      posts = [];
    const asset = (name, x, z, w, yaw = 0, collision = false) => {
      const item = library[name],
        scale = w / item.size.x;
      (batches[name] ??= []).push([x, 0.052, z, scale, scale, scale, yaw]);
      if (collision) {
        const h = scale * item.size.y;
        rigid(g, 0, x, h / 2, z, w * 0.91, h, item.size.z * scale * 0.95, yaw);
      }
    };
    const pave = (x, z, w, d, y, mat) => {
      const floor = mesh(scene, new T.PlaneGeometry(w, d), mat, x, y, z);
      floor.rotation.x = -PI / 2;
      floor.castShadow = false;this.pavement.push(floor);
      const uv = floor.geometry.attributes.uv;
      for (let j = 0; j < uv.count; j++) uv.setXY(j, (uv.getX(j) * w) / 15, (uv.getY(j) * d) / 15);
    };
    for (const [x1, z1, x2, z2] of roads) {
      const vertical = x1 === x2,
        dx = x2 - x1,
        dz = z2 - z1;
      pave(x1 + dx / 2, z1 + dz / 2, dx + 14, dz + 14, vertical ? 0.021 : 0.018, asphalt);
      for (let d = 0; d < dx + dz; d += 5) {
        const x = x1 + (vertical ? 0 : d),
          z = z1 + (vertical ? d : 0);
        if ((vertical ? avenues : blocks).some((v) => Math.abs(v - (vertical ? z : x)) < 8)) continue;
        stripes.push([x, 0.03, z, 0.12, 0.006, 2.7, vertical ? 0 : PI / 2]);
        for (const s of [-1, 1])
          stripes.push([
            x + (vertical ? 6.4 * s : 0),
            0.031,
            z + (vertical ? 0 : 6.4 * s),
            0.105,
            0.006,
            5.02,
            vertical ? 0 : PI / 2,
          ]);
      }
    }
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 4; j++) {
        const x = blocks[i] + 22.5,
          z = avenues[j] + 26;
        islands.push([x, 0.015, z, 30, 0.078, 37, 0]);
        for (const side of [-1, 1]) {
          asset("TelegraphPole", x + 14 * side, z + 17 * side, 0.66);
          // Poles are solid: a wooden telegraph pole and a steel lamp post (thin, full height).
          rigid(g, 0, x + 14 * side, 4, z + 17 * side, 0.34, 8, 0.34);
          rigid(g, 0, x + side * 14, 5.1, z - side * 16, 0.3, 10.2, 0.3);
          posts.push(
            [x + side * 14, 0.98, z - side * 16, 0.15, 1.9, 0.15],
            [x + side * 14, 5.1, z - side * 16, 0.13, 10.2, 0.13],
          );
          lights.push([x + side * 14, 10.2, z - side * 16, 1.28, 0.12, 0.86]);
          g.lampSites.push(new V(x + side * 14, 9, z - side * 16));
        }
        if (!i && j === 2) {
          asset("FuelCanopy", x, z + 5, 18, 0);
          for (const d of [-6, 0, 6]) asset("FuelDispenser", x + d, z + 5, 1.41, 0, true);
          asset("Shop", x, z - 11, 14, 0, true);
          asset("PoliceSUV", x + 10, z + 10, 4.95, PI * 0.39, true);
          const sign = standard(0xffffff, { map: lettering("RIDGE   /   FUEL", "#152021", "#e7ff6c") });
          box(scene, sign, x, 6.08, z + 5, 17.8, 1.29, 2.2);
        } else {
          const types = ["Shop", "Flat2", "Hospital", "Bank", "House", "Flat"];
          for (const k of [-1, 1]) {
            const name = types[(i * 3 + j * 2 + (k + 1) / 2) % types.length];
            const w = Math.min(20, (15.7 * library[name].size.x) / library[name].size.z);
            asset(name, x, z + k * 8.6, w, k === 1 ? 0 : PI, true);
          }
        }
      }
    for (let i = 0; i < 15; i++) {
      const a = g.track.at(173 + i * 13);
      for (let k = 0; k < 2; k++) {
        const p = a.p.clone().addScaledVector(a.right, -(12.7 + 1.6 * k));
        asset("grass_medium_02", p.x, p.z, 1.58, 1.53 * i);
      }
    }
    for (const [name, items] of Object.entries(batches)) {
      for (const { mat, geo } of library[name].parts) {
        const set = scatter(scene, geo, mat, items, name !== "grass_medium_02");
        set.name = name;
      }
    }
    const signMat = standard(0xffffff, {
      map: lettering("←  CIRCUIT", "#124747", "#efefea", 820),
      emissive: 0x272727,
    });
    for (const z of [-44, 60]) {
      box(scene, signMat, 24, 3.25, z + 8.8, 6.2, 1.43, 0.22);
      box(scene, kerb, 24, 1.32, z + 8.8, 0.13, 2.78, 0.13);
    }
    scatter(scene, cube, kerb, islands, false);
    scatter(scene, cube, paint, stripes, false);
    scatter(scene, cube, standard(0x20242a), posts);
    scatter(scene, cube, flat(0xffd0a1, 3.4), lights, false);
    // Road traffic follows a rounded rectangular route, using kinematic collision boxes.
    const path = [
      [34, 94],
      [34, -78],
      [35, -90],
      [43, -96],
      [114, -96],
      [123, -90],
      [124, -76],
      [124, 94],
      [121, 108],
      [113, 112],
      [46, 112],
      [36, 108],
    ];
    this.path = new T.CatmullRomCurve3(
      path.map(([x, z]) => new V(x, 0, z)),
      true,
      "catmullrom",
      0.05,
    );
    this.path.arcLengthDivisions = 1500;
    this.length = this.path.getLength();
    for (let i = 0; i < 3; i++) {
      const car = new T.Group(),
        name = i === 2 ? "PoliceSUV" : "Sedan1950s",
        item = library[name];
      for (const { mat, geo } of item.parts) mesh(car, geo, mat).castShadow = false;
      car.scale.setScalar(4.85 / item.size.x);
      scene.add(car);
      const b = rigid(g, 0, 0, 0, 0, 4.72, 1.32, 1.85);
      b.type = C.Body.KINEMATIC;
      b.updateMassProperties();
      this.traffic.push({ b, car, start: 0.18 + i / 3 });
    }
  }
  reset(open) {
    this.distance = this.score = 0;
    this.gatesOpen = open;
    for (const { o, b } of this.g.track.gates) {
      o.visible = !open;
      b.collisionFilterMask = open ? 0 : -1;
      b.collisionResponse = !open;
    }
    if (open) this.spawn();
    this.moveTraffic();
  }
  spawn() {
    const p = this.g.player;
    p.place(0, 0);
    p.b.position.set(36.7, 0.565, 56);
    p.b.previousPosition.copy(p.b.position);
    p.b.quaternion.set(0, 0, 0, 1);
    p.b.previousQuaternion.copy(p.b.quaternion);
    p.b.aabbNeedsUpdate = true;
    p.model.sync(1);
  }
  moveTraffic() {
    for (const { car, b, start } of this.traffic) {
      car.visible = this.gatesOpen;
      b.collisionResponse = car.visible;
      b.collisionFilterMask = car.visible ? -1 : 0;
      if (!car.visible) {
        b.position.set(0, -40, 0);
        b.velocity.setZero();
        b.aabbNeedsUpdate = true;
        continue;
      }
      const t = wrap(start + (this.g.elapsed * 9.8) / this.length, 1),
        pt = this.path.getPointAt(t),
        d = this.path.getTangentAt(t);
      const x = pt.x - d.z * 2.6,
        z = pt.z + d.x * 2.6;
      b.position.set(x, 0.71, z);
      b.velocity.set(d.x * 9.8, 0, d.z * 9.8);
      b.quaternion.setFromEuler(0, Math.atan2(-d.z, d.x), 0);
      b.aabbNeedsUpdate = true;
      car.position.set(x, 0.049, z);
      car.quaternion.copy(b.quaternion);
    }
  }
  step() {
    const c = this.g.player;
    this.moveTraffic();
    this.distance += Math.abs(c.speed) * dt;
    if (c.drift && c.upY > 0.8) this.score += Math.abs(c.speed) * dt * 3.8;
  }
  onStreet(p) {
    return roads.some(([x, z, u, v]) => p.x > x - 7 && p.x < u + 7 && p.z > z - 7 && p.z < v + 7);
  }
  map(ctx) {
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#d8e0ea";
    for (const [x, z, u, v] of roads) {
      ctx.beginPath();
      ctx.moveTo(x, z);
      ctx.lineTo(u, v);
      ctx.stroke();
    }
    ctx.fillStyle = "#ffbf64";
    ctx.fillRect(49, 32, 13, 13);
    for (const t of this.traffic) {
      ctx.fillStyle = "#32dafa";
      ctx.beginPath();
      ctx.arc(t.car.position.x, t.car.position.z, 4.7, 0, TAU);
      ctx.fill();
    }
  }
}

// The six FBX conversions have geometry but no image data. Generate per-face
// projected coordinates on the runtime copy so all four sides share a scale.
function facade(name, part, size,g) {
  const buildings = ["Bank", "Hospital", "Flat", "Flat2", "House", "Shop"];
  const i = buildings.indexOf(name);
  if (i === -1) return;
  const colors = ["#b6b3a5", "#96a8ad", "#b78263", "#858e97", "#ceab82", "#908277"];
  const rows = [3, 4, 5, 5, 3, 2][i],
    cols = [6, 6, 5, 5, 4, 4][i];
  const map = texture(1024, 1024, (x, w, h) => {
    const dx = w / cols,
      dy = h / rows;
    x.fillStyle = colors[i];
    x.fillRect(0,0,w,h);
   x.globalAlpha=[.26,.12,.79,.52,.43,.72][i];x.globalCompositeOperation="multiply";
   for(let j=0;j<4;j++)for(let k=0;k<4;k++)x.drawImage(g.maps.brick.image,j*w/4,k*h/4,w/4,h/4);
   x.globalAlpha=1;x.globalCompositeOperation="source-over";
   x.fillStyle = "#0002";
    for (let y = 0; y < h; y += 6) x.fillRect(0, y, w, 1);
    for (let j = 0; j < rows; j++) {
      const y = j * dy;
      x.fillStyle = "#313438";
      x.fillRect(0, y, w, 4);
      x.fillStyle = "#e3dfce";
      x.fillRect(0, y + 4, w, 2);
      for (let k = 0; k < cols; k++) {
        const a = (k + 0.17) * dx,
          b = y + 0.22 * dy,
          ww = dx * 0.66,
          hh = dy * 0.52;
        x.fillStyle = "#282629";
        x.fillStyle="#14151b88";x.fillRect(a-7,b-4,ww+19,hh+19);
        x.fillStyle="#c7bba6";x.fillRect(a-8,b-8,ww+16,hh+16);
        x.fillStyle="#23252e";x.fillRect(a-5,b-5,ww+10,hh+10);
        const grad = x.createLinearGradient(a, b, a, b + hh);
        grad.addColorStop(0, "#496478");
        grad.addColorStop(1, "#1a2430");
        x.fillStyle = (k * 3 + j + 2 * i) % 7 === 0 ? "#eab272" : grad;
        x.fillRect(a, b, ww, hh);
        x.fillStyle="#121e2f61";x.fillRect(a,b,ww,hh*.15);
        for(let n=0;n<5;n++)x.fillRect(a,b+n*hh*.066,ww,1.8);
        x.fillStyle="#b4c9dc38";x.fillRect(a+4,b,ww*.13,hh);
        x.fillStyle = "#252932";
        x.fillRect(a + ww * 0.48, b, 2, hh);
        x.fillRect(a, b + hh * 0.3, ww, 2);
        x.fillStyle = "#e7e1ce";
        x.fillRect(a - 5, b + hh + 3, ww + 10, 4);
      }
    }
    x.fillStyle = "#202531";
    x.fillRect(0, 0, w, 15);
    x.fillRect(0, h - 15, w, 15);
    for (let n = 0; n < 18000; n++) {
      x.fillStyle = n % 2 ? "#ffffff0c" : "#00000013";
      x.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  });
  const geo = part.geo.index ? part.geo.toNonIndexed() : part.geo;
  const pos = geo.attributes.position,
    normal = geo.attributes.normal;
  const uv = [],
    color = [];
  for (let j = 0; j < pos.count; j++) {
    const side = Math.abs(normal.getX(j)) > Math.abs(normal.getZ(j)),
      y = pos.getY(j) / size.y;
    const a = side ? pos.getZ(j) / size.z : pos.getX(j) / size.x;
    const roof = Math.abs(normal.getY(j)) > 0.48;
    uv.push(a + 0.5, roof ? 0.99 : y);
    color.push(roof ? 0.68 : 1, roof ? 0.69 : 1, roof ? 0.71 : 1);
  }
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new T.Float32BufferAttribute(color, 3));
  part.geo = geo;
  const mask=texture(512,512,(c,w,h)=>{
    const dx=w/cols,dy=h/rows;
    c.fillStyle="#000";c.fillRect(0,0,w,h);
    for(let j=0;j<rows;j++)for(let k=0;k<cols;k++){
     if((k*3+j+2*i)%7!==0)continue;
     c.fillStyle="#ffc078";c.fillRect((k+.17)*dx,(j+.22)*dy,dx*.66,dy*.52);
     c.fillStyle="#030407";c.fillRect((k+.49)*dx,(j+.22)*dy,2,dy*.52);c.fillRect((k+.17)*dx,(j+.4)*dy,dx*.66,3);
    }
  });
  part.mat = standard(0xffffff, {
    map, normalMap:g.maps.brickNormal, normalScale:new T.Vector2(.29,.29),
    vertexColors: true,
    roughness: 0.74,
    metalness: 0.12,
    emissiveMap: mask,emissive:0xffddaa,emissiveIntensity:.42,
  });
 (g.windows??=[]).push(part.mat);
  part.mat.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace("#include <normal_fragment_maps>", `
      vec2 cell=fract(vMapUv*vec2(${cols}.,${rows}.));
      float pane=step(.17,cell.x)*step(cell.x,.83)*step(.26,cell.y)*step(cell.y,.78);
      vec3 brickN=texture2D(normalMap,vMapUv*4.).rgb*2.-1.;
      brickN.xy*=normalScale*(1.-pane);normal=normalize(tbn*brickN);
      roughnessFactor=mix(.84,.14,pane);
    `);
  };
  part.mat.customProgramCacheKey=()=>'facade'+i;
}
