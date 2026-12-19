import { T, C, V, Q, CV, PI, dt, clamp, range, up, view } from "./common.js";
import { standard, flat, cube, texture, surface } from "./scene.js";
import { sunFollow } from "./render.js";
import { interpolator } from "./car.js";
// Pooled particles. Each sheet uses one draw call regardless of live count.
class ParticleSystem {
  constructor(g) {
    this.g = g;
    this.pool = Array.from({ length: 620 }, () => ({ life: 0, p: new V(), v: new V() }));
    this.index = 0;
    const mist = texture(64, 64, (ctx, w, h) => {
      let gr = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, "#ffffffff");
      gr.addColorStop(0.45, "#ffffffa8");
      gr.addColorStop(1, "#ffffff00");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, w, h);
    });
    this.batches = [
      new T.InstancedMesh(cube, flat(0xffffff), 620),
      new T.InstancedMesh(
        new T.PlaneGeometry(),
        new T.MeshBasicMaterial({ map: mist, transparent: true, depthWrite: false, opacity: 0.49 }),
        620,
      ),
    ];
    for (const o of this.batches) {
      o.frustumCulled = false;
      o.count = 0;
      g.scene.add(o);
    }
    this.temp = new T.Object3D();
  }
  emit(k, p, n = 1, velocity = null) {
    for (let j = 0; j < n; j++) {
      const a = this.pool[this.index++ % this.pool.length],
        spark = k === "spark",
        fire = k === "fire" || k === "blast",
        fast = k === "blast";
      a.k = k;
      a.p.copy(p);
      const v = spark ? 11 : fast ? 12 : 1.32;
      a.v.set(range(-v, v), spark || fast ? range(2, 12) : range(0.81, 3.3), range(-v, v));
      if (velocity) a.v.addScaledVector(velocity, spark ? 0.35 : 0.15);
      a.life = a.start = spark ? range(0.23, 0.89) : fire ? range(0.25, 0.8) : range(0.62, 1.64);
      a.size = spark ? range(0.018, 0.045) : fast ? range(1.5, 4) : fire ? range(0.41, 1.24) : range(0.6, 1.86);
      a.color =
        spark || fire
          ? new T.Color(6, range(0.34, 2.9), 0.05)
          : new T.Color(
              { spray:0x9daab8,splash:0xc3d7e8,dust: 0x9b755c, smoke: 0x777881, black: 0x13131a, skid: 0xc1c3ca, boost: 0x23baff }[k],
            );
      if(k==="spray"||k==="splash"){
        const droplet=k==="splash";a.life=a.start=range(.19,droplet?.48:.65);
        a.size=droplet?range(.017,.043):range(.38,1.18);
        a.v.set(range(-1.4,1.4),range(.7,droplet?3.9:1.54),range(-1.26,1.26));
        a.v.addScaledVector(velocity,droplet?.58:.23);
        if(droplet)a.color.multiplyScalar(1.68);
      }
      if (k === "boost") {
        a.size = 0.46;
        a.life = a.start = 0.15;
        a.color.multiplyScalar(4);
      }
    }
  }
  step() {
    for (const a of this.pool)
      if (a.life > 0) {
        a.life -= dt;
        a.p.addScaledVector(a.v, dt);
        if(a.k==="splash"){a.v.y-=13*dt;if(a.p.y<.03)a.life=0}
        if (a.k === "spark") {
          a.v.y -= dt * 19;
          if (a.p.y < 0.035) {
            a.p.y = 0.04;
            a.v.y = Math.abs(a.v.y) * 0.46;
          }
        } else a.v.multiplyScalar(0.983);
      }
  }
  snapshot() {
    const out = [];
    for (const a of this.pool) if (a.life > 0) out.push({ ...a, p: a.p.clone(), v: a.v.clone() });
    return out;
  }
  draw(pool = this.pool) {
    const obj = this.temp;
    for (const m of this.batches) m.count = 0;
    for (const a of pool)
      if (a.life > 0) {
        const f = a.life / a.start,
          spark = a.k === "spark"||a.k==="splash",
          m = this.batches[spark ? 0 : 1];
        obj.position.copy(a.p);
        if (spark) {
          obj.quaternion.setFromUnitVectors(up, a.v.clone().normalize());
          obj.scale.set(a.size * f, a.size * (a.k==="splash"?2.4:7) * f, a.size * f);
        } else {
          obj.quaternion.copy(this.g.camera.quaternion);
          obj.scale.setScalar(a.size * Math.sin(PI * f * 0.88) ** 0.64);
        }
        obj.updateMatrix();
        m.setColorAt(m.count, a.color);
        m.setMatrixAt(m.count++, obj.matrix);
      }
    for (const m of this.batches) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
class DamageSystem {
  constructor(g) {
    this.g = g;
    this.debris = [];
    this.flash = new T.PointLight(0xff7022, 0, 32);
    g.scene.add(this.flash);
    this.shard = surface([0, 0.076, 0, -0.073, -0.045, 0.013, 0.04, -0.054, 0], [0, 1, 2]);
    this.glass = standard(0x97e5ff, {
      metalness: 0.66,
      roughness: 0.1,
      side: T.DoubleSide,
      emissive: 0x175466,
    });
    this.debrisMat = new C.Material({ friction: 0.56, restitution: 0.48 });
  }
  remove(i) {
    const { b, o } = this.debris.splice(i, 1)[0];
    this.g.world.removeBody(b);
    o.removeFromParent();
  }
  throw(c, o, dims, mass, kind) {
    const b = c.b,
      w = kind === "wheel",
      glass = kind === "glass";
    const shape = w ? new C.Cylinder(0.35, 0.35, 0.28, 14) : new C.Box(new CV(...dims.map((x) => x * 0.49)));
    const part = new C.Body({
      mass,
      material: this.debrisMat,
      angularDamping: 0.21,
      linearDamping: 0.08,
      collisionFilterGroup: 2,
      collisionFilterMask: 1,
    });
    const q = new C.Quaternion();
    if (w) q.setFromEuler(0, 0, PI / 2);
    part.addShape(shape, new CV(), q);
    part.position.copy(o.position);
    part.quaternion.copy(o.quaternion);
    part.debris = true;
    const launch = o.position.clone().sub(b.position).setY(0).normalize().multiplyScalar(range(2, 6));
    launch.y = glass ? range(2, 9) : range(3, 7);
    part.velocity.copy(launch.addScaledVector(b.velocity, 0.52));
    part.angularVelocity.set(range(-9, 9), range(-10, 10), range(-11, 11));
    part.previousPosition.copy(part.position);
    part.previousQuaternion.copy(part.quaternion);
    this.g.world.addBody(part);
    this.g.scene.add(o);
    this.debris.push({ o, b: part, age: 0, life: glass ? 3 : 8 });
    if (this.debris.length > 86) this.remove(0);
  }
  detach(c, part) {
    if (!part.o.visible) return;
    const o = part.o.clone();
    o.traverse((m) => (m.visible = true)); // the car may be drawing its merged copy, with these meshes hidden
    part.o.visible = false;
    o.position.applyQuaternion(c.model.root.quaternion).add(c.model.root.position);
    o.quaternion.premultiply(c.model.root.quaternion);
    this.throw(c, o, part.dims, part.name === "mirror" ? 3 : 24, part.name);
  }
  shatter(c) {
    const model = c.model;
    if (!model.windows.visible) return;
    model.windows.visible = false;
    this.g.audio.effect("glass", this.volume(c));
    for (let i = 0; i < 31; i++) {
      const o = new T.Mesh(this.shard, this.glass);
      o.scale.setScalar(range(0.42, 1.49));
      o.position
        .set(range(-0.86, 0.86), range(0.31, 0.72), range(-1, 1.37))
        .applyQuaternion(model.root.quaternion)
        .add(model.root.position);
      o.rotation.set(range(0, 3), range(0, 3), range(0, 3));
      this.throw(c, o, [0.081, 0.05, 0.046], 0.08, "glass");
    }
  }
  volume(c) {
    return Math.min(1, 10 / (1 + c.b.position.distanceTo(this.g.player.b.position)));
  }
  impact(c, hit) {
    const { vel, force, at, local, normal } = hit,
      g = this.g,
      m = c.model;
    // Normal momentum in N·s is the severity measure. Small taps stay cosmetic.
    const amount = clamp((force - 3600) / 560, 1, 100);
    c.damage = Math.min(100, c.damage + amount);
    c.cool = 0.29;
    c.pull = local.x > 0 ? -1 : 1;
    if (vel > 17 && Math.abs(local.x) > 0.48) {
      const corner = (local.x > 0 ? 1 : 0) + (local.z > 0 ? 2 : 0);
      if (vel < 32) c.flatTyre = corner;
      if (vel > 23 && vel < 32) c.bent = corner;
    }
    m.sync(1);
    m.dent(local, normal, vel);
    c.scars = [...c.scars, { local, normal, vel }];
    const close = [...m.parts]
      .filter((p) => p.o.visible)
      .sort((a, b) => a.o.position.distanceTo(local) - b.o.position.distanceTo(local));
    for (const p of close) {
      const d = p.o.position.distanceTo(local);
      if (
        (vel > 10 && d < 1.24) ||
        (vel > 16 && d < 1.98) ||
        (vel > 29 && d < 2.91) ||
        (vel > 39 && p.name === "wing")
      )
        this.detach(c, p);
    }
    if (vel > 14) this.shatter(c);
    if (vel > 32 && c.lost < 0) {
      c.lost = (local.x > 0 ? 1 : 0) + (local.z > 0 ? 2 : 0);
      const wheel = m.wheels[c.lost].clone();
      wheel.traverse((o) => (o.visible = true)); // the car's own wheel meshes are hidden: instancing draws them
      wheel.position.applyQuaternion(m.root.quaternion).add(m.root.position);
      wheel.quaternion.premultiply(m.root.quaternion);
      this.throw(c, wheel, [0.3, 0.7, 0.7], 22, "wheel");
    }
    g.particles.emit("spark", at, Math.min(125, Math.ceil(vel * 4)), c.b.velocity);
    g.particles.emit("dust", at, 18, c.b.velocity);
    g.audio.effect("crash", Math.min(1, vel / 20) * this.volume(c));
    if (!c.id) {
      g.shake = Math.min(1.45, vel * 0.045);
      g.red = Math.min(0.95, vel * 0.04);
      if (vel >= 13) {
        g.slow = 0.32;
        g.impactTime = 1.65;
        g.replay.mark();
        g.hud.notice("Impact   /   C  Replay", 2.2);
      }
    }
  }
  explode(c) {
    const g = this.g,
      p = c.model.root.position;
    c.dead = true;
    this.shatter(c);
    for (const part of c.model.parts) this.detach(c, part);
    this.burn(c);
    g.particles.emit("blast", p, 90);
    g.particles.emit("spark", p, 100);
    g.particles.emit("black", p, 36);
    this.flash.position.copy(p);
    this.flash.position.y += 2;
    this.flash.intensity = 4200;
    for (const b of g.world.bodies)
      if (b.mass) {
        const dir = b.position.vsub(c.b.position),
          d = dir.length();
        if (d > 14) continue;
        dir.y += 2;
        dir.normalize();
        b.applyImpulse(dir.scale(b.mass * (1 - d / 14) * (b === c.b ? 5 : 11)));
      }
    g.audio.effect("boom", this.volume(c));
    g.shake = Math.max(g.shake, 1.6 * this.volume(c));
  }
  burn(c) {
    const paint = c.model.paint;
    paint.color.set(0x141315);
    paint.roughness = 0.94;
    paint.metalness = 0.12;
  }
  step() {
    const g = this.g;
    this.flash.intensity *= 0.82;
    for (const c of g.cars) {
      g.climate.trails(c);
      if (c.hit) {
        this.impact(c, c.hit);
        c.hit = null;
      }
      const p = c.b.position,
        loc = (x, y, z) => new V(x, y, z).applyQuaternion(c.b.quaternion).add(p);
      if (c.damage >= 50) {
        const engine = loc(0, 0.39, -1.33);
        if (Math.random() < (c.damage >= 75 ? 0.83 : 0.35))
          g.particles.emit(c.damage >= 75 ? "black" : "smoke", engine, 1, c.b.velocity);
        if (c.damage >= 100 && !c.dead) {
          g.particles.emit("fire", engine, 4);
          if ((c.burning += dt) > 1.53) this.explode(c);
        }
      }
      for (const side of [-1, 1]) {
        // Emit at the tire patch and carry a fraction of the vehicle momentum.
        const wet=g.climate.wet,road=Math.abs(c.offset)<8.25||(g.free&&g.district.onStreet(c.b.position));
        const dryTunnel=c.s>690&&c.s<818&&Math.abs(c.offset)<11;
        if(!dryTunnel&&road&&c.speed>7&&wet>.28&&c.upY>.8&&c.b.position.y<.7&&c.lost!==(side<0?2:3)){
          const at=loc(side*.94,-.448,1.57),load=wet*clamp((c.speed-7)/21,0,1);
          if(Math.random()<load*.46)g.particles.emit('spray',at,1,c.b.velocity);
          if(Math.random()<load*(g.quality===0?.28:.89))g.particles.emit('splash',at,2,c.b.velocity);
        }
        if(c.drift&&(dryTunnel||wet<.6||Math.random()<.25))g.particles.emit("skid",loc(side*.92,-.405,1.48));
        if(!road&&c.speed>6&&Math.random()<.25)g.particles.emit("dust",loc(side*.92,-.416,1.52),1,c.b.velocity);
        if (c.boost) g.particles.emit("boost", loc(side * 0.72, -0.26, 2.52));
      }
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const a = this.debris[i];
      if ((a.age += dt) > a.life) this.remove(i);
    }
  }
  sync(alpha) {
    for (const { o, b } of this.debris) {
      o.position.copy(b.previousPosition).lerp(b.position, alpha);
      o.quaternion.copy(b.previousQuaternion).slerp(interpolator.copy(b.quaternion), alpha);
    }
  }
  clear() {
    while (this.debris.length) this.remove(0);
    this.flash.intensity = 0;
  }
}
// Bounded 30 Hz history. The live Cannon world stays frozen and untouched during playback.
class CrashReplay {
  constructor(g) {
    this.g = g;
    this.clear();
  }
  clear() {
    this.buffer = [];
    this.clip = [];
    this.left = 0;
    this.time = 0;
    this.pending = false;
  }
  mark() {
    if (this.left > 0) return;
    this.clip = this.buffer.slice(-42);
    this.left = 62;
  }
  capture() {
    const g = this.g;
    if (g.tick % 2) return;
    const frame = {
      cars: g.cars.map((c) => ({
        p: new V().copy(c.b.position),
        q: new Q().copy(c.b.quaternion),
        scars: c.scars,
        dead: c.dead,
        lost: c.lost,
        broken: !c.model.windows.visible,
        parts: c.model.parts.map((a) => a.o.visible),
        wheels: c.rv.wheelInfos.map((w) => [w.rotation, w.steering, w.suspensionLength]),
      })),
      stuff: g.damage.debris.map(({ o, b }) => ({
        o,
        p: new V().copy(b.position),
        q: new Q().copy(b.quaternion),
      })),
      fx: g.particles.snapshot(),
      flash: g.damage.flash.intensity,
    };
    this.buffer.push(frame);
    if (this.buffer.length > 43) this.buffer.shift();
    if (this.left > 0) {
      this.clip.push(frame);
      this.left--;
    }
  }
  toggle() {
    const g = this.g;
    if (g.state === "replay") {
      this.ghosts.forEach((o) => o.removeFromParent());
      g.damage.debris.forEach((a) => (a.o.visible = true));
      this.live.forEach((s, i) => this.restore(g.cars[i], s));
      g.damage.flash.intensity = this.light;
      g.state = "race";
      g.snap = true;
      g.audio.active(true);
      $("hud").hidden = false;
      $("replaying").hidden = true;
      return;
    }
    if (g.state !== "race") return;
    if (!this.clip.length) {
      g.hud.notice("No major crash recorded");
      return;
    }
    if (this.left > 0) {
      g.hud.notice("Recording impact…");
      this.pending = true;
      return;
    }
    this.pending = false;
    this.time = 0;
    g.state = "replay";
    $("hit").style.opacity = 0;
    g.hud.streaks(0, false);
    g.audio.active(false);
    $("hud").hidden = true;
    $("replaying").hidden = false;
    this.ghosts = new Set(this.clip.flatMap((f) => f.stuff.map((a) => a.o)));
    this.light = g.damage.flash.intensity;
    this.ghosts.forEach((o) => g.scene.add(o));
    g.damage.debris.forEach((a) => (a.o.visible = false));
    this.live = g.cars.map((c) => ({
      scars: c.scars,
      dead: c.dead,
      broken: !c.model.windows.visible,
      parts: c.model.parts.map((a) => a.o.visible),
    }));
    this.previous = [];
  }
  restore(c, s) {
    const m = c.model;
    m.repair();
    for (const a of s.scars) m.dent(a.local, a.normal, a.vel);
    if (s.dead) this.g.damage.burn(c);
    m.parts.forEach((p, i) => (p.o.visible = s.parts[i]));
    m.windows.visible = !s.broken;
  }
  draw(real) {
    this.time += real;
    const f = this.time * 16,
      idx = Math.floor(f),
      g = this.g;
    if (idx >= this.clip.length - 1) {
      this.toggle();
      return;
    }
    const a = this.clip[idx],
      b = this.clip[idx + 1],
      u = f % 1;
    a.cars.forEach((s, i) => {
      const c = g.cars[i],
        m = c.model,
        t = b.cars[i];
      if (this.previous[i]?.scars !== s.scars || this.previous[i]?.dead !== s.dead) this.restore(c, s);
      this.previous[i] = s;
      m.root.position.copy(s.p).lerp(t.p, u);
      m.root.quaternion.copy(s.q).slerp(t.q, u);
      m.shadow.visible = false;
      m.calipers.forEach((o, i) => (o.visible = i !== s.lost));
      m.wheels.forEach((o, j) => {
        o.visible = j !== s.lost;
        o.rotation.set(-s.wheels[j][0], s.wheels[j][1], 0, "YXZ");
        o.position.y = 0.075 - s.wheels[j][2];
      });
    });
    this.ghosts.forEach((o) => (o.visible = false));
    for (const { o, p, q } of a.stuff) {
      o.visible = true;
      o.position.copy(p);
      o.quaternion.copy(q);
    }
    const p = g.player.model.root.position,
      angle = (f / this.clip.length) * 3.7;
    g.camera.position.set(Math.sin(angle) * 6, 2.5 + Math.sin(angle) * 1.4, Math.cos(angle) * 6).add(p);
    g.camera.lookAt(p);
    g.camera.clearViewOffset();
    g.camera.fov = view.w < view.h ? 82 : 53;
    g.camera.updateProjectionMatrix();
    sunFollow(g, p);
    g.damage.flash.intensity = a.flash;
    g.particles.draw(a.fx);
  }
}

export { ParticleSystem, DamageSystem, CrashReplay };
