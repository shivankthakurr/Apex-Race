import { T, C, V, CV, PI, dt, clamp, mix, wrap, range } from "./common.js";
function rigid(g, m, x, y, z, w, h, d, yaw = 0, pitch = 0) {
  const b = new C.Body({ mass: m, position: new CV(x, y, z), shape: new C.Box(new CV(w / 2, h / 2, d / 2)) });
  b.quaternion.setFromEuler(pitch, yaw, 0, "YXZ");
  b.updateAABB();
  g.world.addBody(b);
  return b;
}
class Track {
  constructor(g) {
    this.g = g;
    const pts = [
      [0, 0],
      [0, -88],
      [10, -143],
      [62, -184],
      [135, -180],
      [191, -142],
      [232, -61],
      [216, -5],
      [162, 28],
      [154, 73],
      [202, 115],
      [212, 161],
      [175, 201],
      [88, 211],
      [20, 168],
      [0, 93],
    ];
    this.curve = new T.CatmullRomCurve3(
      pts.map(([x, z]) => new V(x, 0, z)),
      true,
    );
    this.curve.arcLengthDivisions = 3000;
    this.len = this.curve.getLength();
    this.n = Math.round(this.len / 3);
    this.step = this.len / this.n;
    this.nodes = Array.from({ length: this.n }, (_, i) => {
      const t = i / this.n,
        p = this.curve.getPointAt(t),
        dir = this.curve.getTangentAt(t);
      return { p, dir, right: new V(-dir.z, 0, dir.x), yaw: Math.atan2(-dir.x, -dir.z) };
    });
    const floor = new C.Body({ shape: new C.Plane() });
    floor.quaternion.setFromEuler(-PI / 2, 0, 0);
    floor.updateAABB();
    g.world.addBody(floor);
    this.gates = [];
    this.walls = [];
    this.ramps = [];
    this.cones = [];
    for (let i = 0; i < this.n; i += 2) {
      const l = (i === this.n - 1 ? 1 : 2) * this.step,
        a = this.at(i * this.step),
        b = this.at(i * this.step + l);
      for (const side of [-1, 1]) {
        const p = a.p.clone().addScaledVector(a.right, 10.6 * side),
          q = b.p.clone().addScaledVector(b.right, 10.6 * side);
        const mid = p.clone().lerp(q, 0.5),
          yaw = Math.atan2(p.x - q.x, p.z - q.z),
          length = p.distanceTo(q) + 0.12;
        const wall = rigid(g, 0, mid.x, 0.55, mid.z, 0.52, 1.1, length, yaw);
        const gate = side === 1 && mid.x < 21 && (Math.abs(mid.z - 60) < 11 || Math.abs(mid.z + 44) < 11);
        this.walls.push({ wall, gate, mid, yaw, length, side, i });
      }
    }
    for (const [s, side] of [
      [56, 1],
      [this.len * 0.51, -1],
      [this.len - 111, 1],
    ]) {
      const a = this.at(s),
        p = a.p.addScaledVector(a.right, side * 5.84);
      const angle = 0.183,
        len = 8.8,
        h = 0.32;
      const ramp = rigid(
        g,
        0,
        p.x,
        (Math.sin(angle) * len) / 2 - h / 2 - 0.045,
        p.z,
        4.3,
        h,
        len,
        a.yaw,
        angle,
      );
      ramp.ramp = true;
      this.ramps.push({ s, side, p, yaw: a.yaw, angle, len, h, ramp });
    }
    for (let i = 0; i < 24; i++) {
      const a = this.at((i * this.len) / 24 + 28),
        p = a.p.addScaledVector(a.right, (i % 2 ? 1 : -1) * 8.7);
      const b = rigid(g, 7, p.x, 0.32, p.z, 0.36, 0.64, 0.36);
      b.cone = true;
      b.allowSleep = true;
      this.cones.push({ p, b });
    }
  }
  at(s) {
    const f = wrap(s, this.len) / this.step,
      i = Math.floor(f) % this.n,
      a = this.nodes[i],
      b = this.nodes[(i + 1) % this.n];
    const dir = a.dir
      .clone()
      .lerp(b.dir, f % 1)
      .normalize();
    return {
      p: a.p.clone().lerp(b.p, f % 1),
      dir,
      right: new V(-dir.z, 0, dir.x),
      yaw: Math.atan2(-dir.x, -dir.z),
    };
  }
  nearest(p) {
    let best = 1e9,
      k = 0;
    for (let i = 0; i < this.n; i++) {
      const a = this.nodes[i].p,
        d = (a.x - p.x) ** 2 + (a.z - p.z) ** 2;
      if (d < best) {
        best = d;
        k = i;
      }
    }
    const a = this.nodes[k],
      delta = new V().subVectors(p, a.p);
    return { s: wrap(k * this.step + delta.dot(a.dir), this.len), offset: delta.dot(a.right) };
  }
}
class AIController {
  constructor(car) {
    this.car = car;
    this.bias = [0, 0.98, 0.94, 1.02, 0.96][car.id] + range(-0.012, 0.012);
    this.lane = car.gridX;
    this.stall = 0;
  }
  drive() {
    const c = this.car,
      g = c.g,
      t = g.track,
      v = c.speed,
      here = t.at(c.s),
      look = clamp(6 + v * 0.41, 7, 23);
    let targetLane = Math.sin(c.s * 0.022 + c.id * 2.7) * 1.65,
      limit = 50;
    for (const other of g.cars) {
      if (other === c || other.finished) continue;
      const gap = wrap(other.s - c.s + t.len / 2, t.len) - t.len / 2,
        side = c.offset - other.offset;
      if (gap > -5 && gap < 22 && Math.abs(side) < 3.8) {
        targetLane = clamp(other.offset + (side >= 0 ? 3.8 : -3.8), -5.4, 5.4);
        if (gap > 3 && gap < 11 && Math.abs(side) < 2.2)
          limit = Math.min(limit, Math.max(9, other.speed * 0.92));
      }
    }
    for (const r of t.ramps) {
      const dist = wrap(r.s - c.s, t.len);
      if (dist < 53 || dist > t.len - 9) targetLane = clamp(targetLane, -1.85, 1.85);
    }
    this.lane = mix(this.lane, targetLane, 0.026);
    const target = t.at(c.s + look),
      delta = target.p.addScaledVector(target.right, this.lane).sub(c.b.position);
    const local = c.b.vectorToLocalFrame(new CV(delta.x, 0, delta.z));
    const steer = clamp(Math.atan2(-local.x, -local.z) * 1.42, -0.52, 0.52);
    // Preview curvature and account for braking distance before turn-in.
    let speed = 49;
    for (let j = 0; j <= 84; j += 12) {
      const dir = t.at(c.s + j + 16).dir,
        curv = dir.angleTo(t.at(c.s + j - 2).dir) / 18;
      speed = Math.min(speed, Math.sqrt(13.4 / (curv + 0.0005) + Math.max(0, j - 6) * 22));
    }
    const rubber = clamp((g.cars[0].progress - c.progress) * 0.00036, -0.048, 0.048);
    speed = Math.min(
      limit,
      speed * (1 - 0.063 * g.climate.wet) * (this.bias + rubber + 0.017 * Math.sin(c.s * 0.05 + c.id)),
    );
    if (Math.abs(c.offset) > 6.5) speed = Math.min(speed, 16);
    this.stall =
      v < 2.5 || c.upY < 0.35 || Math.abs(c.offset) > 11.1 || c.lost >= 0 || c.bent >= 0 || c.damage >= 100
        ? this.stall + dt
        : 0;
    if (this.stall > 3.4 || c.b.position.y < -3) {
      c.recover();
      this.stall = 0;
    }
    return { steer, gas: clamp((speed - v) * 0.68, 0, 1), brake: clamp((v - speed - 1) * 0.44, 0, 1) };
  }
}
// GT drivetrain: 420 Nm at 4,800 rpm, about 265 kW at 7,000 rpm, redline 7,400.
const GEARS = [3.1, 2.15, 1.62, 1.28, 1.05, 0.87],
  FINAL = 3.7,
  DRIVELINE = 0.88,
  WHEEL_R = 0.35,
  IDLE = 900,
  REDLINE = 7400,
  SHIFT_UP = 7050,
  SHIFT_DOWN = 6100,
  SHIFT_TIME = 0.14;
function engineTorque(rpm) {
  if (rpm <= 4800) return 420 * (0.7 + (0.3 * (Math.max(rpm, 1000) - 1000)) / 3800);
  return 420 - ((rpm - 4800) * 61) / 2200;
}
class Car {
  constructor(g, id, color, name) {
    Object.assign(this, {
      g,
      id,
      color,
      name,
      gridX: id % 2 ? 2.15 : -2.15,
      gridS: [-22, -17, -12, -7, -2.8][id],
    });
    const b = (this.b = new C.Body({
      mass: 1180,
      linearDamping: 0.015,
      angularDamping: 0.48,
      allowSleep: false,
    }));
    b.addShape(new C.Box(new CV(0.973, 0.285, 2.18)), new CV(0, -0.035, 0));
    b.addShape(new C.Box(new CV(0.74, 0.22, 0.96)), new CV(0, 0.468, 0.16));
    b.car = this;
    const rv = (this.rv = new C.RaycastVehicle({
      chassisBody: b,
      indexRightAxis: 0,
      indexForwardAxis: 2,
      indexUpAxis: 1,
    }));
    for (let i = 0; i < 4; i++)
      rv.addWheel({
        chassisConnectionPointLocal: new CV(i % 2 ? 0.89 : -0.89, 0.075, i < 2 ? -1.39 : 1.39),
        directionLocal: new CV(0, -1, 0),
        axleLocal: new CV(1, 0, 0),
        radius: 0.35,
        suspensionStiffness: 42,
        suspensionRestLength: 0.34,
        maxSuspensionTravel: 0.245,
        dampingRelaxation: 4.5,
        dampingCompression: 3.3,
        frictionSlip: 2.45,
        rollInfluence: 0.42,
        maxSuspensionForce: 52000,
      });
    const cast = rv.castRay.bind(rv);
    rv.castRay = (w) => {
      if (w !== rv.wheelInfos[this.lost]) return cast(w);
      w.raycastResult.reset();
      w.isInContact = false;
      w.suspensionLength = 0.34;
      return -1;
    };
    rv.addToWorld(g.world);
    b.addEventListener("collide", (e) => {
      const k = e.contact,
        other = e.body,
        vel =
          k.getImpactVelocityAlongNormal() * (other.cone ? 0.055 : other.debris ? 0.04 : other.ramp ? 0.42 : 1);
      if (vel < 4 || this.cool > 0 || this.damage >= 100 || vel <= (this.hit?.vel || 0)) return;
      const first = k.bi === b,
        r = first ? k.ri : k.rj,
        n = k.ni.scale(first ? 1 : -1);
      this.hit = {
        vel,
        force: vel * b.mass,
        at: new V().copy(b.position).add(r),
        local: new V().copy(b.vectorToLocalFrame(r)),
        normal: new V().copy(b.vectorToLocalFrame(n)),
      };
    });
    if (id) this.ai = new AIController(this);
    this.restart();
  }
  restart() {
    Object.assign(this, {
      laps: [],
      lapStart: 0,
      finished: 0,
      nitro: 1,
      nextGate: 0,
      progress: this.gridS,
      damage: 0,
      boost: false,
      braking: false,
      drift: false,
    });
    if (this.ai) {
      this.ai.lane = this.gridX;
      this.ai.stall = 0;
    }
    this.place(this.gridS, this.gridX);
  }
  place(s, x) {
    const a = this.g.track.at(s),
      b = this.b;
    b.position.copy(a.p.addScaledVector(a.right, x));
    b.position.y = 0.558;
    b.quaternion.setFromEuler(0, a.yaw, 0);
    b.previousPosition.copy(b.position);
    b.previousQuaternion.copy(b.quaternion);
    b.velocity.setZero();
    b.angularVelocity.setZero();
    b.force.setZero();
    b.torque.setZero();
    b.aabbNeedsUpdate = true;
    Object.assign(this, {
      s: wrap(s, this.g.track.len),
      offset: x,
      steer: 0,
      speed: 0,
      upY: 1,
      rpm: 950,
      gear: 1,
      hit: null,
      cool: 0.35,
      lost: -1,
      burning: 0,
      dead: false,
      damage: 0,
      pull: 0,
      scars: [],
      flatTyre: -1,
      bent: -1,
      prevTracks: null,
      pedal: 0,
      shift: 0,
      lastGear: 1,
      tc: false,
      absActive: false,
    });
    this.rv.wheelInfos.forEach((w) => {
      w.radius = 0.35;
      w.suspensionStiffness = 42;
      w.suspensionRestLength = 0.34;
      w.suspensionLength = 0.282;
      w.steering = w.rotation = w.deltaRotation = 0;
    });
    b.collisionFilterMask = -1;
    b.collisionResponse = true;
    this.model?.repair();
  }
  recover() {
    if (!this.id && this.g.free && (Math.abs(this.offset) > 10 || this.g.district.onStreet(this.b.position))) {
      this.g.district.spawn();
      return;
    }
    const t = this.g.track,
      step = t.len / 32;
    let s = clamp(this.progress, (this.nextGate - 1) * step, this.nextGate * step - 1);
    if (this.nextGate === 0) s = Math.min(-2, s);
    const x =
      [0, -2.8, 2.8].find((x) =>
        this.g.cars.every(
          (c) =>
            c === this ||
            Math.abs(c.offset - x) > 2.2 ||
            Math.abs(wrap(c.s - s + t.len / 2, t.len) - t.len / 2) > 6,
        ),
      ) ?? -1.5;
    this.place(s, x);
    this.progress = s;
  }
  drive(input) {
    const b = this.b,
      rv = this.rv,
      local = b.vectorToLocalFrame(b.velocity),
      v = (this.speed = -local.z),
      abs = Math.abs(v);
    this.upY = b.quaternion.vmult(new CV(0, 1, 0)).y;
    const u = this.finished ? { brake: v > 1 ? 1 : 0, hand: true } : this.ai ? this.ai.drive() : input;
    const d = this.damage * 0.01,
      gas = d >= 1 ? 0 : u.gas || 0,
      brake = u.brake || 0;
    this.pedal = gas;
    this.cool -= dt;
    this.braking = brake > 0 || !!u.hand;
    this.boost = !!(u.nitro && this.nitro > 0.005 && gas && v > 0);
    this.nitro = clamp(this.nitro + (this.boost ? -0.235 : u.nitro ? 0 : 0.036) * dt, 0, 1);
    // Real drivetrain: engine torque curve -> gearbox -> final drive -> rear wheels. There is no speed
    // governor; top speed is where engine power meets aero drag and rolling resistance.
    const setup = this.id ? 0 : this.g.garage.setup;
    const road = Math.abs(this.offset) < 8 || (!this.id && this.g.free && this.g.district.onStreet(b.position));
    const wet = this.g.climate.wet,
      grip = road ? (2.55 + (setup === 1 ? 0.16 : 0)) * (1 - 0.16 * wet) : 1.13;
    const assists = this.id || this.g.assists;
    this.tc = this.absActive = false;
    const manual = !this.id && this.g.manual;
    const wheelRpm = (abs / WHEEL_R) * 9.549; // rad/s -> rpm
    let gear = clamp(Math.max(1, this.gear), 1, 6);
    const engineRpm = (n) => wheelRpm * GEARS[n - 1] * FINAL;
    this.shift = Math.max(0, (this.shift || 0) - dt);
    if (!manual && this.shift <= 0 && v > -1) {
      if (gear < 6 && engineRpm(gear) > SHIFT_UP) {
        gear++;
        this.shift = SHIFT_TIME;
      } else if (gear > 1 && engineRpm(gear - 1) < SHIFT_DOWN && (engineRpm(gear) < 3600 || brake)) {
        gear--;
        this.shift = SHIFT_TIME * 0.6;
      }
    }
    if (manual && this.lastGear && gear !== this.lastGear) this.shift = SHIFT_TIME;
    this.lastGear = gear;
    this.gear = v < -1 ? -1 : gear;
    // Below ~10 km/h the clutch slips, so the engine can sit above the wheel speed at launch.
    const rpm = clamp(Math.max(engineRpm(gear), IDLE + gas * 2600 * clamp(1 - abs / 3, 0, 1)), IDLE, REDLINE + 150);
    this.rpm = mix(this.rpm, rpm, 0.25);
    const limiter = rpm >= REDLINE ? 0 : 1,
      torque = engineTorque(rpm) * (this.boost ? 1.45 : 1) * (1 - 0.43 * d) * limiter;
    const reversing = brake && v < 0.55 && !this.ai && !this.finished && d < 1;
    // Total drive force at the contact patches, shared by the two rear wheels.
    let force = this.shift > 0 ? 0 : (gas * torque * GEARS[gear - 1] * FINAL * DRIVELINE) / WHEEL_R / 2;
    if (reversing) force = -3550 * clamp((11 + v) / 3, 0, 1);
    if (this.flatTyre !== -1) force *= 0.67;
    const lock = [0.58, 0.62, 0.69][setup] / (1 + abs * 0.04 + abs * abs * 0.00076);
    // Front wheels never pass a real road car's ~37° lock.
    this.steer = clamp(
      mix(this.steer, (this.ai ? u.steer || 0 : (u.steer || 0) * lock) + this.pull * d * 0.021, dt * 9),
      -0.65,
      0.65,
    );
    for (let i = 0; i < 4; i++) {
      const w = rv.wheelInfos[i];
      const isFlat = i === this.flatTyre,
        isBent = i === this.bent;
      w.radius = isFlat ? 0.256 : 0.35;
      w.suspensionStiffness = isBent ? 21 : 42;
      w.suspensionRestLength = isBent ? 0.273 : 0.34;
      w.frictionSlip = i > 1 && u.hand ? 0.54 : grip * (isFlat ? 0.5 : 1) * (setup === 2 && i > 1 ? 0.71 : 1);
      // Limit wheel torque to available grip, with brake release on low wheel load.
      const capacity = Math.max(45, w.suspensionForce) * (road ? 1.69 - 0.39 * wet : 0.78);
      const cut = assists && i > 1 && w.isInContact && force > capacity && abs > 1.5;
      let braking = brake && !reversing ? brake * 88 : gas || reversing ? 0 : 2.8;
      if (assists && abs > 3 && brake && !u.hand && braking > capacity * dt) {
        this.absActive = true;
        braking = capacity * dt;
      }
      if (cut) this.tc = true;
      rv.setSteeringValue(i < 2 ? this.steer : 0, i);
      rv.applyEngineForce(i > 1 && !u.hand ? (cut ? capacity : force) : 0, i);
      rv.setBrake(u.hand && i > 1 ? 145 : braking, i);
    }
    // Aero drag grows with v^2; off the tarmac the grass adds a lot of rolling drag.
    const drag = 0.87 * abs + (road ? 0 : 185) + (this.flatTyre >= 0 ? 64 : 0);
    b.force.x -= drag * b.velocity.x;
    b.force.z -= drag * b.velocity.z;
    if (rv.numWheelsOnGround >= 2) {
      // Tyre rolling resistance (Crr 0.013), opposing the direction of travel.
      const flat = Math.hypot(b.velocity.x, b.velocity.z);
      if (flat > 0.05) {
        const roll = (0.013 * b.mass * 9.81 * Math.min(1, flat / 1.5)) / flat;
        b.force.x -= roll * b.velocity.x;
        b.force.z -= roll * b.velocity.z;
      }
      b.force.y -= abs * abs * 1.65; // rear wing downforce
      // Stability control (part of the ABS + TC assists, key H): damps a spin, off when assists are off.
      if (assists && !u.hand && this.upY > 0.65) b.torque.y -= b.angularVelocity.y * 1050;
    }
    this.drift = rv.numWheelsOnGround > 1 && abs > 5 && (!!u.hand || Math.abs(local.x) > 3.1);
  }
  advance() {
    const t = this.g.track,
      a = t.nearest(this.b.position),
      step = t.len / 32;
    this.offset = a.offset;
    const ds = wrap(a.s - this.s + t.len * 0.5, t.len) - t.len * 0.5;
    this.s = a.s;
    if (this.finished) return;
    if (this.g.free) {
      this.progress = this.s;
      return;
    }
    // Unwrap around the required gate so reversing across the line never counts.
    const goal = this.nextGate * step,
      gap = wrap(a.s - goal + t.len / 2, t.len) - t.len / 2;
    this.progress = clamp(goal + gap, goal - step * 1.6, goal);
    if (ds > 0 && gap >= 0 && gap <= ds + 0.12 && Math.abs(a.offset) < 10.6) {
      if (this.nextGate > 0 && this.nextGate % 32 === 0) {
        this.laps.push(this.g.elapsed - this.lapStart);
        this.lapStart = this.g.elapsed;
        if (this.laps.length === 3) {
          this.finished = this.g.elapsed;
          this.b.collisionResponse = false;
        }
        this.g.lap(this);
      }
      this.nextGate++;
    }
  }
}
function worldForRace() {
  const w = new C.World({ gravity: new CV(0, -9.81, 0), allowSleep: true });
  w.broadphase = new C.SAPBroadphase(w);
  w.broadphase.axisIndex = 2;
  w.solver.iterations = 9;
  w.defaultContactMaterial.friction = 0.22;
  w.defaultContactMaterial.restitution = 0.16;
  return w;
}

export { rigid, Car, Track, worldForRace };
