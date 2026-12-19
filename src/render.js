import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { T, V, view, clamp } from "./common.js";
const CARS = 5;
// Real camera + object motion blur. Every pixel's world position is rebuilt from depth and moved back to
// where it was one frame ago, together with the race car it belongs to (the cars carry their own motion, so
// a car the camera follows stays sharp while the road, kerbs and trees streak). Colour is then averaged
// along that screen path for the length of a 1/80 s shutter, so the blur grows with real speed and turn rate.
class MotionBlurPass extends ShaderPass {
  constructor(g) {
    super({
      defines: { SAMPLES: 8, CARS },
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        invViewProj: { value: new T.Matrix4() },
        prevViewProj: { value: new T.Matrix4() },
        carInv: { value: Array.from({ length: CARS }, () => new T.Matrix4()) },
        carPrev: { value: Array.from({ length: CARS }, () => new T.Matrix4()) },
        shutter: { value: 0 },
        near: { value: 0.055 },
        far: { value: 5100 },
        maxBlur: { value: 0.06 },
      },
      vertexShader:
        "varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `
        uniform sampler2D tDiffuse,tDepth;
        uniform mat4 invViewProj,prevViewProj,carInv[CARS],carPrev[CARS];
        uniform float shutter,near,far,maxBlur;
        varying vec2 vUv;
        float metres(float d){return near*far/(far-d*(far-near));}
        void main(){
          vec4 base=texture2D(tDiffuse,vUv);
          if(shutter<=0.){gl_FragColor=base;return;}
          float d=texture2D(tDepth,vUv).r;
          vec4 w=invViewProj*vec4(vUv*2.-1.,d*2.-1.,1.);
          w/=w.w;
          vec4 past=w;
          // A pixel on a race car moves with that car (body box: centre y .095, half size 1.17 x .72 x 2.42).
          for(int i=0;i<CARS;i++){
            vec3 l=(carInv[i]*w).xyz;
            if(all(lessThan(abs(l-vec3(0.,.095,0.)),vec3(1.25,.8,2.5)))){past=carPrev[i]*vec4(l,1.);break;}
          }
          vec4 p=prevViewProj*past;
          vec2 v=(vUv-(p.xy/p.w*.5+.5))*shutter;
          float len=length(v);
          if(len>maxBlur)v*=maxBlur/len;
          if(len<.0012){gl_FragColor=base;return;}
          float z=metres(d),jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          vec3 sum=base.rgb;float total=1.;
          for(int i=0;i<SAMPLES;i++){
            vec2 uv=vUv+v*((float(i)+jitter)/float(SAMPLES)-.5);
            // Skip samples on nearer objects so a sharp car never smears over the blurred road behind it.
            float keep=step(z*.9-1.5,metres(texture2D(tDepth,uv).r));
            sum+=texture2D(tDiffuse,uv).rgb*keep;
            total+=keep;
          }
          gl_FragColor=vec4(sum/total,base.a);
        }`,
    });
    this.g = g;
    this.on = true;
    try {
      this.on = localStorage.getItem("apex.blur") !== "0";
    } catch {}
    this.vp = new T.Matrix4();
    this.prev = new T.Matrix4();
    this.cars = Array.from({ length: CARS }, () => new T.Matrix4());
    this.fresh = true;
  }
  // Call once per frame after the camera and cars are placed. still=true starts a new shot without blur.
  update(real, active) {
    const g = this.g,
      cam = g.camera,
      u = this.uniforms;
    cam.updateMatrixWorld();
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const cut = !active || this.fresh || !real;
    u.invViewProj.value.copy(this.vp).invert();
    u.prevViewProj.value.copy(cut ? this.vp : this.prev);
    g.cars.slice(0, CARS).forEach((c, i) => {
      const r = c.model.root;
      r.updateMatrixWorld();
      u.carInv.value[i].copy(r.matrixWorld).invert();
      u.carPrev.value[i].copy(cut ? r.matrixWorld : this.cars[i]);
      this.cars[i].copy(r.matrixWorld);
    });
    this.prev.copy(this.vp);
    this.fresh = false;
    u.shutter.value = cut || !this.on ? 0 : clamp(0.0125 / real, 0, 1.8);
    u.near.value = cam.near;
    u.far.value = cam.far;
  }
  render(renderer, writeBuffer, readBuffer, deltaTime, maskActive) {
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}
// HDR rendering pipeline. Bloom runs at a lower resolution than the scene.
function graphics(g) {
  const r = (g.renderer = new T.WebGLRenderer({
    canvas: $("world"),
    antialias: false, // the composer's render targets carry the MSAA
    powerPreference: "high-performance",
  }));
  // Which GPU is the browser really using? A browser often picks a laptop's built-in Intel/AMD chip
  // instead of the RTX, or runs on software when hardware acceleration is switched off.
  try {
    const gl = r.getContext(),
      info = gl.getExtension("WEBGL_debug_renderer_info"),
      name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    const short = name
      .replace(/^ANGLE \(|\)$/g, "")
      .split(",")
      .map((s) => s.trim())
      .find((s) => /nvidia|geforce|rtx|gtx|radeon|intel|adreno|mali|apple|swiftshader|llvmpipe|basic render|xclipse|powervr/i.test(s));
    g.gpuName = (short || name).replace(/\s*\(0x[0-9a-f]+\)/gi, "").replace(/Direct3D.*$/i, "").trim().slice(0, 40);
    g.gpuSoftware = /swiftshader|llvmpipe|basic render|software/i.test(name);
    g.gpuIntegrated = !view.touch && /intel|radeon\(tm\) graphics|vega \d+ graphics|uhd|iris/i.test(name) && !/nvidia|geforce|rtx/i.test(name);
  } catch {}
  r.toneMapping = T.ACESFilmicToneMapping;
  r.outputColorSpace = T.SRGBColorSpace;
  r.shadowMap.type = T.PCFSoftShadowMap;
  g.auto = new AutoQuality(g);
  g.camera = new T.PerspectiveCamera(60, 1, 0.055, 5100);
  g.scene = new T.Scene();
  const composer = (g.composer = new EffectComposer(r));
  composer.addPass(new RenderPass(g.scene, g.camera));
  g.bloom = new UnrealBloomPass(new T.Vector2(512, 256), 0.28, 0.37, 0.91);
  composer.addPass(g.bloom);
  // Scene depth is kept so the motion blur can rebuild each pixel's world position.
  for (const target of [composer.renderTarget1, composer.renderTarget2]) {
    target.depthTexture = new T.DepthTexture(1, 1);
    target.depthTexture.type = T.UnsignedIntType;
  }
  composer.addPass((g.motion = new MotionBlurPass(g)));
  composer.addPass(
    g.grade=new ShaderPass({
      uniforms: { tDiffuse: { value: null },speed:{value:0},night:{value:0} },
      vertexShader:
        "varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:`
        uniform sampler2D tDiffuse;uniform float speed,night;varying vec2 vUv;
        void main(){
          vec2 v=vUv-.5;vec3 col=texture2D(tDiffuse,vUv).rgb;
          float radius=dot(v,v);
          float motion=speed*smoothstep(.056,.43,radius);
          if(motion>.005){
            vec2 stride=v*motion*.013;
            for(int i=1;i<=4;i++) col+=texture2D(tDiffuse,vUv+float(i)*stride).rgb;
            col*=.2;
          }
          float lum=dot(col,vec3(.2126,.7152,.0722));
          col=mix(vec3(lum),col,1.075);
          col+=vec3(.001,.003,.005)*exp(-4.*lum);
          col*=mix(vec3(1.014,.998,.967),vec3(.96,1.,1.065),night);
          gl_FragColor=vec4(max(col,vec3(0.))*(1.-.62*radius),1.);
        }`
    }),
  );
  composer.addPass(new OutputPass());
}
// Render scale per tier, in CSS pixels (capped by the screen's own pixel density).
const BASE = [0.78, 1, 1.25];
// Applies a graphics tier (0 Low, 1 Medium, 2 High). In Auto the tier comes from the frame-time controller.
function size(g) {
  const q = (g.qualityMode = $("quality").selectedIndex),
    r = g.renderer;
  $("qualityText").textContent = $("quality").value;
  try {
    localStorage.setItem("apex.quality2", String(q));
  } catch {}
  const tier = q === 3 ? g.auto.tier : q;
  if (q !== 3) g.auto.scale = 1;
  const changed = g.quality !== tier;
  g.quality = tier;
  for (const target of [g.composer.renderTarget1, g.composer.renderTarget2]) {
    target.samples = tier === 0 ? 0 : 2;
    target.dispose();
  }
  g.bloom.enabled = tier > 0;
  const taps = [5, 8, 12][tier];
  if (g.motion.material.defines.SAMPLES !== taps) {
    g.motion.material.defines.SAMPLES = taps;
    g.motion.material.needsUpdate = true;
  }
  r.shadowMap.enabled = tier > 0;
  const s = g.sun.shadow;
  s.mapSize.setScalar([512, 1024, view.touch ? 1024 : 2048][tier]);
  if (s.map) {
    s.map.dispose();
    s.map = null;
  }
  resolution(g);
  if (changed && g.warmed) warm(g);
}
// Only the resolution: cheap enough for the Auto controller to call during a race.
function resolution(g) {
  const w = view.w,
    h = view.h,
    r = g.renderer,
    tier = g.quality;
  // Phones already have ~3x pixel density: High there means better effects, not more pixels.
  const base = view.touch ? Math.min(BASE[tier], 1) : BASE[tier];
  // The dynamic factor works on the pixels actually drawn, so every step down really lightens the load.
  const scale = Math.min(base, devicePixelRatio, view.touch ? 1.6 : 2) * g.auto.scale;
  g.renderScale = scale;
  r.setPixelRatio(scale);
  r.setSize(w, h, false);
  g.composer.setPixelRatio(scale);
  g.composer.setSize(w, h);
  g.bloom.setSize(Math.floor(w * scale * 0.5), Math.floor(h * scale * 0.5));
  g.camera.aspect = w / h;
  g.camera.updateProjectionMatrix();
  $("fx").width = w;
  $("fx").height = h;
}
// Dynamic resolution, like console games: on every quality the game watches its own frame time and trades
// resolution to hold 60 fps; in Auto it also moves the graphics tier at the ends. It decides only from race frames, skips windows with a
// one-off hitch, and when the GPU timer is available it raises quality only if there is real headroom.
class AutoQuality {
  constructor(g) {
    this.g = g;
    this.tier = view.touch ? 0 : 1;
    this.scale = 1;
    this.ceil = 1;
    this.frames = [];
    this.clock = 0;
    this.good = 0;
    this.gpuMs = [];
    this.queries = [];
    const gl = g.renderer.getContext();
    this.gl = gl;
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }
  // GPU time of one composer frame, read back a few frames later without stalling.
  begin() {
    if (!this.ext || this.queries.length > 3) return;
    const q = this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open = q;
  }
  end() {
    if (!this.ext) return;
    if (this.open) {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.queries.push(this.open);
      this.open = null;
    }
    const gl = this.gl;
    while (this.queries.length && gl.getQueryParameter(this.queries[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.queries.shift();
      if (!gl.getParameter(this.ext.GPU_DISJOINT_EXT))
        this.gpuMs.push((this.lastGpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6));
      gl.deleteQuery(q);
    }
  }
  update(real) {
    const g = this.g;
    if (!["race", "count"].includes(g.state) || document.hidden) {
      this.frames.length = 0;
      this.clock = 0;
      return;
    }
    this.frames.push(real);
    this.clock += real;
    if (this.clock < 1.5) return;
    const f = this.frames.slice().sort((a, b) => a - b),
      spike = f[f.length - 1] > 0.25,
      keep = f.slice(0, Math.max(1, Math.floor(f.length * 0.9))),
      mean = keep.reduce((a, b) => a + b, 0) / keep.length,
      gpu = this.gpuMs.length ? this.gpuMs.sort((a, b) => a - b)[this.gpuMs.length >> 1] : null;
    this.fps = 1 / mean;
    this.frames.length = 0;
    this.gpuMs.length = 0;
    this.clock = 0;
    this.ceil = Math.min(1, this.ceil + 0.01); // a cap set by an old slowdown slowly lifts again
    if (spike) return;
    const auto = g.qualityMode === 3; // Low / Medium / High keep their effects and only trade resolution
    // Aim at the rate the screen can show: 60, or less when frame pacing holds 50 (100 Hz) or the browser
    // gives only 30 (phone battery saver). A 30 cap is not a slow frame and must not blur the picture.
    const aim = Math.min(60, g.pacing ? g.pacing.fps : 60),
      ms = 60 / aim; // GPU budgets below are for 60 fps
    let tier = this.tier,
      scale = this.scale;
    if (mean > 1.2 / aim || (gpu !== null && gpu > 15 * ms)) {
      this.good = 0;
      this.ceil = scale;
      if (scale > 0.6) scale = Math.max(0.6, scale * 0.86);
      else if (auto && tier > 0) {
        tier--;
        scale = 0.85;
      }
    } else if (mean < 1.05 / aim && ++this.good >= 3) {
      this.good = 0;
      const room = gpu === null ? true : gpu < 9 * ms;
      if (room && scale < Math.min(1, this.ceil) - 0.02) scale = Math.min(1, this.ceil, scale * 1.08);
      else if (auto && room && scale >= 0.98 && tier < (view.touch ? 1 : 2) && (gpu === null ? !view.touch && tier < 1 : gpu < 6.5 * ms)) {
        tier++;
        scale = 0.85;
        this.ceil = 1;
      }
    }
    if (tier !== this.tier) {
      this.tier = tier;
      this.scale = scale;
      size(g);
    } else if (Math.abs(scale - this.scale) > 0.005) {
      this.scale = scale;
      resolution(g);
    }
  }
}
// Shaders are compiled while the menu is up, for every light set the race can show (headlights, tunnel
// lamps, night street lamps), so a light switching on mid-race finds its shader ready instead of freezing.
async function warm(g) {
  g.warmed = true;
  const r = g.renderer;
  if (!r.compileAsync) return;
  const heads = g.cars.flatMap((c) => c.model.heads),
    mine = g.player.model.heads,
    lamps = g.lights || [];
  const all = [...heads, ...lamps];
  // Lights count only if they and every parent are visible (cars are hidden on the menu).
  const chain = new Set();
  for (const l of all) for (let o = l.parent; o; o = o.parent) chain.add(o);
  const sets = [[], mine, heads, lamps, [...mine, ...lamps], [...heads, ...lamps]];
  for (const on of sets) {
    const lightsBefore = all.map((l) => l.visible),
      chainBefore = [...chain].map((o) => o.visible);
    chain.forEach((o) => (o.visible = true));
    for (const l of all) l.visible = on.includes(l);
    const job = r.compileAsync(g.scene, g.camera);
    all.forEach((l, i) => (l.visible = lightsBefore[i]));
    [...chain].forEach((o, i) => (o.visible = chainBefore[i]));
    try {
      await job;
    } catch {}
  }
}
function sunFollow(g, p) {
  g.sun.position.copy(p).addScaledVector(g.sunDir, 86);
  g.sun.position.y += 11;
  g.sun.target.position.copy(p);
  if (g.night) g.lampSites.sort((a, b) => a.distanceToSquared(p) - b.distanceToSquared(p));
  g.lights.forEach((l, i) => {
    l.position.copy(g.lampSites[i]);
    l.position.y = 8.05;
  });
}
function showcase(g) {
  const cam = g.camera,
    r = g.cars[0].model.root,
    w = view.w,
    h = view.h,
    portrait = w <= h;
  cam.position.set(4.57, 1.09, 5.47).applyQuaternion(r.quaternion).add(r.position);
  cam.lookAt(r.position.clone().add(new V(0, 0.18, 0)));
  cam.fov = T.MathUtils.radToDeg(2 * Math.atan(((portrait ? 2.98 : 4.51) * h) / w / 7.1));
  cam.setViewOffset(w, h, -w * (portrait ? 0.003 : 0.214), -h * (portrait ? 0.17 : 0.072), w, h);
  cam.updateProjectionMatrix();
  sunFollow(g, r.position);
}

export { graphics, size, resolution, warm, sunFollow, showcase };
