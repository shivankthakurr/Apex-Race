import {makeRidges} from "./landscape.js";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { T, V, PI, TAU, clamp, mix, wrap, range, view } from "./common.js";
import { standard, flat, cube, mesh, box, texture, surface, scatter, noiseMap, lettering } from "./scene.js";
import { bar } from "./car.js";
// Race landmarks follow the same metre coordinates used by the AI and barriers.
function landmarks(g) {
  const s = g.scene,
    t = g.track;
  const arch = standard(0x575b67, { metalness: 0.4 }),
    cable = standard(0x333d49, { metalness: 0.6 }),
    sand = standard(0xb1a592),
    glow = flat(0xffdb94, 3.7),
    dots = flat(0xff5126, 4);
  // Cable-stayed span over the bay and three towers on the north approach.
  const stays = [],
    piles = [],
    nav = [],
    lamps = [];
  for (const dist of [22, 83, 139]) {
    const a = t.at(dist);
    for (const side of [-1, 1]) {
      const p = a.p.clone().addScaledVector(a.right, side * 12.56);
      const top = p.clone().addScaledVector(a.right, -side * 3.47);
      top.y = 32;
      bar(s, sand, p.toArray(), top.toArray(), 1.19, 1.14);
      bar(s, arch, [p.x, 0, p.z], [p.x, 8, p.z], 1.55, 1.55);
      nav.push([top.x, 32.3, top.z, 0.26, 0.46, 0.26]);
      for (const dir of [-1, 1])
        for (let i = 1; i <= 8; i++) {
          const edge = t.at(dist + dir * i * 3.35),
            anchor = edge.p.addScaledVector(edge.right, side * 12.13);
          anchor.y = 1.1;
          const q = p.clone().lerp(top, 0.63 + 0.039 * i);
          const mid = anchor.clone().lerp(q, 0.5),
            delta = q.sub(anchor);
          stays.push([
            mid.x,
            mid.y,
            mid.z,
            0.059,
            0.059,
            delta.length(),
            Math.atan2(delta.x, delta.z),
            -Math.asin(delta.y / delta.length()),
          ]);
        }
    }
    for (const y of [13, 29.5])
      box(s, sand, a.p.x, y, a.p.z, y === 13 ? 21.86 : 19.05, 0.95, 1.08).rotation.y = a.yaw;
  }
  scatter(s, cube, cable, stays, false);
  scatter(s, cube, dots, nav, false);
  // A divided highway crosses the east hairpin.
  const motorway = t.at(472);
  for (const dz of [-5, 5]) {
    const p = motorway.p.clone().addScaledVector(motorway.dir, dz);
    box(s, arch, p.x, 8.61, p.z, 169, 0.88, 9.85).rotation.y = motorway.yaw;
    for (const sign of [-1, 1]) {
      const d = p.clone().addScaledVector(motorway.dir, sign * 4.78);
      box(s, sand, d.x, 9.5, d.z, 169, 1.04, 0.37).rotation.y = motorway.yaw;
      for (let i = 0; i < 4; i++) {
        const q = p.clone().addScaledVector(motorway.right, sign * (17 + 20 * i));
        piles.push([q.x, 4, q.z, 1.64, 8.7, 3.1, motorway.yaw]);
      }
    }
  }
  scatter(s, cube, sand, piles);
  // Tunnel lining with arched shoulders, opposing chevrons and spaced light banks.
  const lining = texture(512, 256, (x, w, h) => {
    x.fillStyle = "#5e6062";
    x.fillRect(0, 0, w, h);
    for (let i = 0; i < 40000; i++) {
      x.fillStyle = Math.random() > 0.5 ? "#ffffff12" : "#1a111c1c";
      x.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    for (let i = 0; i <= 256; i += 32) {
      x.fillStyle = "#10141a75";
      x.fillRect(0, i, w, 2);
    }
    for (let j = 0; j < 512; j += 128) x.fillRect(j, 0, 2, h);
  });
  const wall = standard(0x777a84, { map: lining, emissive: 0x12151e, side: T.DoubleSide });
  const tubes = [],
    ribs = [],
    edges = [];
  for (let i = 0; i < 42; i++) {
    const a = t.at(692 + 3 * i),
      p = a.p;
    tubes.push([p.x, 7.88, p.z, 25, 1.1, 4.8, a.yaw]);
    for (const side of [-1, 1]) {
      const loc = (x) => p.clone().addScaledVector(a.right, side * x),
        u = loc(11.25),
        v = loc(9.67),
        w = loc(6.4),
        e = loc(10.73);
      tubes.push(
        [u.x, 2.65, u.z, 0.96, 5.45, 4.78, a.yaw],
        [v.x, 6.17, v.z, 4.5, 0.66, 4.81, a.yaw, 0, -side * 0.78],
      );
      edges.push([e.x, 1.41, e.z, 0.092, 0.066, 4.31, a.yaw]);
      if (i % 2 === 0) lamps.push([w.x, 7.18, w.z, 0.32, 0.1, 2.62, a.yaw]);
      if (i % 4 === 0) ribs.push([e.x, 2.52, e.z, 0.23, 5.19, 0.27, a.yaw]);
    }
  }
  scatter(s, cube, wall, tubes);
  scatter(s, cube, cable, ribs);
  scatter(s, cube, glow, lamps, false);
  scatter(s, cube, flat(0x46cbff, 2.6), edges, false);
  const a = t.at(692);
  box(
    s,
    standard(0xffffff, { map: lettering("RIDGE TUNNEL    /    125 M", "#121d26", "#d6f8fe") }),
    a.p.x,
    6.63,
    a.p.z,
    14,
    1.24,
    1.07,
  ).rotation.y = a.yaw;
  g.tunnelLights = Array.from({ length: 3 }, () => {
    const o = new T.PointLight(0xffdec1, 56, 21, 1.72);
    s.add(o);
    return o;
  });
  makeRidges(g);
}
function loadDome(g, buffer) {
  const hdr = new RGBELoader().parse(buffer);
  const tex = new T.DataTexture(hdr.data, hdr.width, hdr.height, T.RGBAFormat, T.HalfFloatType);
  tex.colorSpace = T.LinearSRGBColorSpace;
  tex.flipY = true;
  tex.magFilter = tex.minFilter = T.LinearFilter;
  tex.wrapS = T.RepeatWrapping;
  tex.mapping = T.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  const m = g.sky.material;
  Object.assign(m.uniforms, { cloudMap: { value: tex }, clock: { value: 0 }, storm: { value: 0 } });
  m.fragmentShader =
    "uniform sampler2D cloudMap; uniform float clock; uniform float storm;\n" +
    m.fragmentShader.replace(
      "gl_FragColor=vec4(col,1.);",
      `
  vec2 skyUV=vec2(atan(direction.z,direction.x)*.159155+.71+clock*.00064,asin(clamp(direction.y,-1.,1.))*.31831+.5);
  vec3 skyHDR=texture2D(cloudMap,skyUV).rgb;
  float cloudWeight=smoothstep(.056,.24,direction.y);
  vec3 detailed=pow(max(skyHDR,vec3(.001)),vec3(.8))*vec3(1.3,1.,.95);
  col=mix(col,detailed,cloudWeight*dusk*.65);
  float grey=dot(detailed,vec3(.23,.67,.1));
  col=mix(col,col*vec3(.28,.46,.67)+vec3(.20,.26,.34)*min(1.,grey)*(.16+.84*dusk),storm*.84);
  gl_FragColor=vec4(col,1.);`,
    );
  g.hdrEnv = g.pmrem.fromEquirectangular(tex);
}
// Project the reflected scene onto a rough, wet track with independently varying puddles.
function rainMirror(g) {
  const mat = g.asphalt.material;
  // A single reflected view covers both the circuit and adjoining city grid.
  const surfaces=[g.asphalt.geometry.clone()];
  for(const road of g.district.pavement){
    road.updateMatrix();const tile=road.geometry.clone().applyMatrix4(road.matrix);
    // Keep a small separation even at intersections.
    tile.translate(0,-.003,0);surfaces.push(tile);
  }
  const geom=mergeGeometries(surfaces);
  surfaces.forEach(tile=>tile.dispose());
  geom.rotateX(PI / 2);
  const noise = texture(512, 512, (x, w, h) => {
    x.fillStyle = "#262626";
    x.fillRect(0, 0, w, h);
    for (let i = 0; i < 390; i++) {
      x.save();
      x.translate(range(-60, w + 60), range(-60, h + 60));
      x.scale(1, range(0.36, 1.28));
      const r = range(4, 66);
      const grad = x.createRadialGradient(0, 0, 0, 0, 0, r);
      grad.addColorStop(0, i % 3 ? "#ffffff9d" : "#000000dd");
      grad.addColorStop(1, "#ffffff00");
      x.fillStyle = grad;
      x.fillRect(-r, -r, 2 * r, 2 * r);
      x.restore();
    }
  });
  const mirror = new Reflector(geom, {
    textureWidth: 768,
    textureHeight: 432,
    multisample: 0,
    clipBias: 0.001,
    shader: {
      name: "Rain film",
      uniforms: {
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        color: { value: null },
        wet: { value: 0.8 },timeSec:{value:0}, rainfall:{value:0},
        noiseMap: { value: null },
        roadMap: { value: null },
      },
      vertexShader: `uniform mat4 textureMatrix;varying vec4 proj;varying vec2 coords;varying vec3 viewPos;
   void main(){proj=textureMatrix*vec4(position,1.);coords=uv;viewPos=(modelViewMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*vec4(viewPos,1.);}`,
      fragmentShader: `uniform sampler2D tDiffuse,noiseMap,roadMap;uniform float wet,rainfall,timeSec;varying vec4 proj;varying vec2 coords;varying vec3 viewPos;
   void main(){
    float mask=texture2D(noiseMap,coords*vec2(1.41,.84)).r;
    float grain=texture2D(roadMap,coords*vec2(4.26,3.37)).g;
    float puddle=smoothstep(.14,.33,mask+.21*grain);
    float spread=(1.-puddle*.86)*(.042+abs(viewPos.z)*.00038);
    vec2 uv=proj.xy/proj.w+vec2((grain-.42)*.22,mask*.07+grain-.08)*spread;
    if(rainfall>.05){
      vec2 cell=coords*vec2(38.,32.);
      vec2 id=floor(cell);float seed=fract(sin(dot(id,vec2(14.19,8.514)))*4714.93);
      float clockPhase=fract(timeSec*2.4+seed);
      vec2 diff=fract(cell)-vec2(.35+.35*seed,.5);
      float radius=length(diff);
      float wave=sin((radius-.36*clockPhase)*76.)*exp(-abs(radius-.36*clockPhase)*42.);
      uv+=diff*wave*.048*(1.-clockPhase)*rainfall;
    }
    vec3 light=texture2D(tDiffuse,uv).rgb;
    light+=texture2D(tDiffuse,uv+vec2(0.,.062*spread)).rgb+texture2D(tDiffuse,uv-vec2(0.,.062*spread)).rgb;
    float opacity=wet*(.05+.4*puddle)*smoothstep(.2,5.,length(viewPos))*(1.-smoothstep(61.,124.,length(viewPos)));
    gl_FragColor=vec4(light*.28,opacity);
   }`,
    },
  });
  mirror.material.uniforms.noiseMap.value = noise;
  mirror.material.uniforms.roadMap.value = mat.map;
  mirror.material.transparent = true;
  mirror.material.depthWrite = false;
  mirror.renderOrder = -3;
  mirror.rotation.x = -PI / 2;
  mirror.position.y = 0.007;
  g.scene.add(mirror);
  return mirror;
}
class Climate {
  constructor(g) {
    this.g = g;
    this.mode = 0;
    this.names = ["Dynamic", "Clear", "Rain", "Fog"];
    this.mirror = rainMirror(g);
    this.rain = 0;
    this.wet = 0;
    this.snapWet = true;
    this.fog = 0;
    this.tunnel = false;
    this.clock = 0;
    this.streaks = new Float32Array(6 * 1350);
    const b = new T.BufferGeometry();
    b.setAttribute("position", new T.BufferAttribute(this.streaks, 3));
    this.drops = new T.LineSegments(
      b,
      new T.LineBasicMaterial({ color: 0xd5ebff, transparent: true, opacity: 0.27, depthWrite: false }),
    );
    this.drops.frustumCulled = false;
    g.scene.add(this.drops);
    this.skids = new T.InstancedMesh(
      cube,
      new T.MeshBasicMaterial({ color: 0x05070a, transparent: true, opacity: 0.48, depthWrite: false }),
      1100,
    );
    this.skids.frustumCulled = false;
    this.skids.renderOrder = -1;
    this.skids.count = 0;
    this.index = 0;
    this.temp = new T.Object3D();
    g.scene.add(this.skids);
  }
  change() {
    this.mode = (this.mode + 1) % 4;
    this.snapWet = true;
    this.label();
    this.g.dirty = true;
    this.g.hud.notice("Weather   /   " + this.names[this.mode]);
  }
  label() {
    $("weatherText").textContent = this.names[this.mode];
    $("weather").title = "Weather (F) · " + this.names[this.mode];
  }
  trails(c) {
    if ((!c.drift&&!(c.braking&&c.speed>15&&!c.absActive)) || c.b.position.y > 0.83 || c.dead) {
      c.prevTracks = null;
      return;
    }
    const pair = [-1, 1].map((s) =>
      new V(0.9 * s, 0, 1.39).applyQuaternion(c.b.quaternion).add(c.b.position).setY(0.031),
    );
    if (c.prevTracks)
      pair.forEach((p, i) => {
        const a = c.prevTracks[i],
          v = p.clone().sub(a),
          len = v.length();
        if (len < 0.015 || len > 2) return;
        const obj = this.temp;
        obj.scale.set(c.drift?.263:.214, 0.003, len + 0.032);
        obj.position.copy(p).lerp(a, 0.5);
        obj.rotation.y = Math.atan2(v.x, v.z);
        obj.updateMatrix();
        const m = this.skids;
        m.setMatrixAt(this.index++ % 1100, obj.matrix);
        m.count = Math.min(1100, this.index);
        m.instanceMatrix.needsUpdate = true;
      });
    c.prevTracks = pair;
  }
  update(real) {
    const g = this.g,
      p = g.player,
      camera = g.camera,
      seconds = g.elapsed;
    this.clock += real;
    this.tunnel = p.s > 690 && p.s < 818 && Math.abs(p.offset) < 11;
    const auto = clamp(0.6 - 0.92 * Math.cos(seconds * 0.093), 0, 1);
    this.rain = [auto, 0, 1, 0][this.mode];
    this.fog = [0.28 * auto, 0, 0.44, 1][this.mode];
    // The road soaks up quickly once rain starts and dries slowly after it stops; it is dry in sunshine.
    const soaked = [clamp(this.rain * 1.4, 0, 1), 0, 1, 0.3][this.mode];
    this.wet = this.snapWet
      ? soaked
      : mix(this.wet, soaked, 1 - Math.exp(-real * (soaked > this.wet ? 0.8 : 0.1)));
    this.snapWet = false;
    const storm = this.rain * 0.87 + this.fog * 0.25;
    g.sky.material.uniforms.clock.value = this.clock;
    g.sky.material.uniforms.storm.value = storm;
    g.sun.intensity = (g.night ? 1.18 : 4.62) * (1 - storm * 0.68);
    g.scene.fog.density = (g.night ? 0.005 : 0.00284) + 0.014 * this.fog;
    g.scene.fog.color
      .set(g.night ? 0x151936 : 0xf59770)
      .lerp(new T.Color(g.night ? 0x394157 : 0x89929b), clamp(storm + this.fog, 0, 1));
    g.asphalt.material.roughness = 0.73 - 0.42 * this.wet;
    g.asphalt.material.color.setScalar(1 - 0.38 * this.wet);
    this.mirror.visible = g.quality > 0 && this.wet > 0.05;
    this.mirror.material.uniforms.wet.value=this.wet;
    this.mirror.material.uniforms.timeSec.value=this.clock;this.mirror.material.uniforms.rainfall.value=this.tunnel?0:this.rain;
    g.asphalt.material.userData.water.value=g.district.road.userData.water.value=this.wet;
    g.district.road.color.setScalar(.95-.34*this.wet);
    g.sky.material.uniforms.samples.value=[0,6,9][g.quality];
    for(const m of g.windows)m.emissiveIntensity=g.night?1.58:.36;
    const target=this.mirror.getRenderTarget(),res=g.quality===2&&!view.touch?1024:640;
    const ratio=clamp(view.w/view.h,.5,2.3);
    target.setSize(Math.round(res*Math.min(1,ratio)),Math.round(res/Math.max(1,ratio)));
    g.tunnelLights.forEach((l, i) => {
      const a = g.track.at(clamp(p.s - 9 + 16 * i, 692, 816));
      l.position.copy(a.p);
      l.position.y = 5.5;
      l.intensity = p.s > 640 && p.s < 849 && Math.abs(p.offset) < 17 ? 92 : 0;
    });
    for (const c of g.cars)
      c.model.heads.forEach((l) => {
        l.visible =
          c.model.root.visible &&
          !c.dead &&
          (c === g.player ? g.lightsOn() : g.night || this.rain > 0.3 || (c.s > 655 && c.s < 820));
        l.intensity = c.id ? 72 : 111;
      });
    this.skids.material.opacity=.66-.21*this.wet;
    this.drops.visible = this.rain > 0.05 && !this.tunnel;
    if (this.drops.visible) {
      const x = this.streaks,
        n = Math.floor((this.rain * x.length) / 6);
      for (let j = 0; j < n; j++) {
        const i = j * 6,
          v = j * 137.21,
          t = this.clock * 22;
        x[i] = camera.position.x + wrap(v + this.clock * 2-camera.position.x, 36) - 18;
        x[i + 1] = wrap(v * 17.56 - t, 14);
        x[i + 2] = camera.position.z + wrap(v * 23.341-camera.position.z, 36) - 18;
        x[i + 3] = x[i] + 0.039;
        x[i + 4] = x[i + 1] - .16 - (j%7)*.03;
        x[i + 5] = x[i + 2] + 0.026;
      }
      this.drops.geometry.attributes.position.needsUpdate = true;
      this.drops.geometry.setDrawRange(0, n * 2);
    }
  }
}

export { loadDome, Climate, landmarks };
