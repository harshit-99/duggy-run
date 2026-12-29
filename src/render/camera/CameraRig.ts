import * as THREE from 'three';
import type { CameraContext, CameraMode, ICameraRig } from '../../core/contracts';
import { ROAD } from '../../core/sizes';
import { angleDelta, clamp, damp, dampAngle, headingOf, lerp, smoothstep } from '../../core/math';

export interface ChasePreset {
  name: 'near' | 'far' | 'hood';
  /** Distance behind the bike (m). */
  back: number;
  /** Camera height above the bike origin (m). */
  height: number;
  /** Height of the look target above the bike (m). */
  lookHeight: number;
  /** Look-ahead distance along the travel direction (m). */
  lookAhead: number;
  /** Added to the base FOV (deg). */
  fovAdd: number;
  /** Yaw follow rate (1/s); higher = less yaw lag. */
  yawRate: number;
  /** Extra distance per m/s of speed. */
  speedPull: number;
  /** Scale of the positional inertia (lag under acceleration). */
  inertia: number;
}

export const CHASE_PRESETS: readonly ChasePreset[] = [
  { name: 'near', back: 4.8, height: 1.9, lookHeight: 1.05, lookAhead: 3, fovAdd: 0, yawRate: 7, speedPull: 0.03, inertia: 1 },
  { name: 'far', back: 7.5, height: 3.0, lookHeight: 1.15, lookAhead: 4, fovAdd: -2, yawRate: 6, speedPull: 0.035, inertia: 1 },
  { name: 'hood', back: 0.95, height: 1.72, lookHeight: 1.25, lookAhead: 14, fovAdd: 5, yawRate: 16, speedPull: 0, inertia: 0.2 },
];

export const CAMERA_TUNING = {
  BASE_FOV: 62,
  /** FOV added at high speed (reaches full at SPEED_FOV_FULL m/s). */
  SPEED_FOV: 14,
  SPEED_FOV_FULL: 38,
  NITRO_FOV: 6,
  BLEND_TIME: 0.6,
  MIN_HEIGHT: 0.5,
  /** Subtle camera roll as a fraction of the bike lean. */
  ROLL_FACTOR: 0.14,
  /** Critically damped positional inertia (s) – the camera lags slightly under accel / braking. */
  INERTIA_TIME: 0.25,
  INERTIA_GAIN: 0.6,
  INERTIA_MAX: 2.5,
} as const;

const C = CAMERA_TUNING;
const UP = new THREE.Vector3(0, 1, 0);
/** introDog: camera angle measured from the dog's backward axis. */
const INTRO_DOG_ANGLE = THREE.MathUtils.degToRad(38);
/** Half-angle of the swing arc used when a full orbit would leave the road. */
const ORBIT_ARC = 1.0;

interface Pose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  /** + = rolled to the right (follows a right lean). */
  roll: number;
}

const makePose = (): Pose => ({ pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: C.BASE_FOV, roll: 0 });

function copyPose(out: Pose, p: Pose): Pose {
  out.pos.copy(p.pos);
  out.look.copy(p.look);
  out.fov = p.fov;
  out.roll = p.roll;
  return out;
}

/** Critically damped spring (Unity-style SmoothDamp). `vel` is mutated via the returned tuple. */
function smoothDamp(cur: number, target: number, vel: number, smoothTime: number, dt: number): [number, number] {
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  return [target + (change + temp) * e, (vel - omega * temp) * e];
}

function smoothDampVec(cur: THREE.Vector3, target: THREE.Vector3, vel: THREE.Vector3, smoothTime: number, dt: number): void {
  [cur.x, vel.x] = smoothDamp(cur.x, target.x, vel.x, smoothTime, dt);
  [cur.y, vel.y] = smoothDamp(cur.y, target.y, vel.y, smoothTime, dt);
  [cur.z, vel.z] = smoothDamp(cur.z, target.z, vel.z, smoothTime, dt);
}

/**
 * Camera rig: GTA-style chase camera with presets plus cinematic intro / menu / caught shots.
 * Mode switches blend over ~0.6 s unless cut() is called.
 */
export class CameraRig implements ICameraRig {
  readonly camera: THREE.PerspectiveCamera;

  private mode: CameraMode = 'chase';
  private modeTime = 0;
  private modeInit = false;
  private presetIndex = 0;
  private aspect: number;

  private initialized = false;
  private cutPending = true;
  private blend = 1;
  private readonly blendFrom = makePose();
  private readonly desired = makePose();
  private readonly final = makePose();
  private lastCtx: CameraContext | null = null;
  private time = 0;

  // chase state
  private yaw = 0;
  private yawVel = 0;
  private lookYaw = 0;
  private dist = CHASE_PRESETS[0].back;
  private height = CHASE_PRESETS[0].height;
  private lookHeight = CHASE_PRESETS[0].lookHeight;
  private lookAhead = CHASE_PRESETS[0].lookAhead;
  private pivotY = 0;
  private pivotYVel = 0;
  private readonly inertia = new THREE.Vector3();
  private readonly inertiaVel = new THREE.Vector3();
  private readonly prevVel = new THREE.Vector3();
  private readonly prevPos = new THREE.Vector3();
  private readonly lookRel = new THREE.Vector3();
  private readonly lookRelVel = new THREE.Vector3();
  private fov: number = C.BASE_FOV;
  private roll = 0;
  private wasCrashed = false;

  // orbit / caught
  private orbitFull = true;
  private orbitPhase = 0;
  private orbitCenter = 0;

  // shake
  private trauma = 0;

  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();

  constructor(aspect: number) {
    this.aspect = aspect > 0 ? aspect : 16 / 9;
    this.camera = new THREE.PerspectiveCamera(C.BASE_FOV, this.aspect, 0.1, 1200);
    this.camera.position.set(0, 3, -6);
    this.camera.lookAt(0, 1, 0);
  }

  get currentMode(): CameraMode {
    return this.mode;
  }

  /** Active chase preset name ('near' | 'far' | 'hood'). */
  get chaseView(): ChasePreset['name'] {
    return CHASE_PRESETS[this.presetIndex].name;
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    copyPose(this.blendFrom, this.final);
    this.blend = this.initialized ? 0 : 1;
    this.mode = mode;
    this.modeTime = 0;
    this.modeInit = false;
  }

  cycleChaseView(): void {
    this.presetIndex = (this.presetIndex + 1) % CHASE_PRESETS.length;
  }

  cut(): void {
    this.cutPending = true;
    this.blend = 1;
    if (this.lastCtx) this.update(0, this.lastCtx);
  }

  shake(intensity: number): void {
    this.trauma = clamp(this.trauma + Math.max(0, intensity), 0, 1.5);
  }

  resize(width: number, height: number): void {
    this.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.aspect = this.aspect;
    this.applyFov(this.final.fov);
  }

  update(dt: number, ctx: CameraContext): void {
    dt = clamp(dt, 0, 0.1);
    this.lastCtx = ctx;
    this.time += dt;
    this.modeTime += dt;
    const snap = this.cutPending || !this.initialized;

    switch (this.mode) {
      case 'chase':
        this.updateChase(dt, ctx, snap || !this.modeInit);
        break;
      case 'introDog':
        this.poseIntroDog(ctx);
        break;
      case 'introBiker':
        this.poseIntroBiker(ctx);
        break;
      case 'orbit':
        this.poseOrbit(dt, ctx, snap);
        break;
      case 'caught':
        this.poseCaught(dt, ctx, snap);
        break;
      default:
        break;
    }
    this.modeInit = true;

    if (snap) this.blend = 1;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / C.BLEND_TIME);
      const t = smoothstep(0, 1, this.blend);
      const f = this.final;
      f.pos.lerpVectors(this.blendFrom.pos, this.desired.pos, t);
      f.look.lerpVectors(this.blendFrom.look, this.desired.look, t);
      f.fov = lerp(this.blendFrom.fov, this.desired.fov, t);
      f.roll = lerp(this.blendFrom.roll, this.desired.roll, t);
    } else {
      copyPose(this.final, this.desired);
    }

    this.cutPending = false;
    this.initialized = true;
    this.apply(dt, ctx);
  }

  /* ------------------------------------------------------------------ */
  /* Chase                                                               */
  /* ------------------------------------------------------------------ */

  private updateChase(dt: number, ctx: CameraContext, snap: boolean): void {
    const p = ctx.player;
    const pre = CHASE_PRESETS[this.presetIndex];
    const vx = p.velocity.x;
    const vz = p.velocity.z;
    const hs = Math.hypot(vx, vz);
    const fwdSpeed = Math.max(0, p.speed);

    // teleport (respawn / reset) → re-seat the chase state and blend there
    const jumped =
      (this.wasCrashed && !p.crashed) || Math.hypot(p.position.x - this.prevPos.x, p.position.z - this.prevPos.z) > 8;
    this.wasCrashed = p.crashed;
    if (jumped && !snap) {
      copyPose(this.blendFrom, this.final);
      this.blend = 0;
    }
    if (snap || jumped) {
      this.yaw = p.heading;
      this.yawVel = 0;
      this.lookYaw = p.heading;
      this.dist = pre.back + fwdSpeed * pre.speedPull;
      this.height = pre.height;
      this.lookHeight = pre.lookHeight;
      this.lookAhead = pre.lookAhead;
      this.pivotY = p.position.y;
      this.pivotYVel = 0;
      this.inertia.set(0, 0, 0);
      this.inertiaVel.set(0, 0, 0);
      this.prevVel.set(vx, 0, vz);
      this.lookRel.set(0, 0, 0);
      this.lookRelVel.set(0, 0, 0);
      this.fov = this.targetFov(p.speed, p.nitroActive, pre);
      this.roll = 0;
    }

    // --- yaw: lags the heading, biased toward the travel direction (drifts) ---
    let travelYaw = p.heading;
    if (hs > 3 && p.speed > 0) travelYaw = headingOf(vx, vz);
    if (!p.crashed) {
      const target = p.heading + angleDelta(p.heading, travelYaw) * 0.45;
      const err = angleDelta(this.yaw, target);
      const [e, v] = smoothDamp(err, 0, this.yawVel, 1 / pre.yawRate, dt);
      this.yaw = target - e;
      this.yawVel = v;
      this.lookYaw = dampAngle(this.lookYaw, p.speed > 2 ? travelYaw : p.heading, 6, dt);
    } else {
      this.yawVel *= Math.exp(-4 * dt);
    }

    // --- distances ---
    const crashed = p.crashed;
    const distTarget = pre.back + fwdSpeed * pre.speedPull + (crashed ? 2.4 : 0);
    const heightTarget = pre.height + (crashed ? 1.1 : 0);
    this.dist = damp(this.dist, distTarget, 3, dt);
    this.height = damp(this.height, heightTarget, 3, dt);
    this.lookHeight = damp(this.lookHeight, crashed ? 0.6 : pre.lookHeight, 4, dt);
    this.lookAhead = damp(this.lookAhead, crashed ? 0 : pre.lookAhead + fwdSpeed * 0.08, 4, dt);

    // --- vertical pivot (smooth when airborne / bumping) ---
    [this.pivotY, this.pivotYVel] = smoothDamp(this.pivotY, p.position.y, this.pivotYVel, p.airborne ? 0.22 : 0.12, dt);

    // --- positional inertia: critically damped spring excited by the bike's acceleration ---
    if (dt > 0) {
      this.inertiaVel.x -= (vx - this.prevVel.x) * C.INERTIA_GAIN;
      this.inertiaVel.z -= (vz - this.prevVel.z) * C.INERTIA_GAIN;
      this.tmpA.set(0, 0, 0);
      smoothDampVec(this.inertia, this.tmpA, this.inertiaVel, C.INERTIA_TIME, dt);
      this.inertia.y = 0;
      this.inertiaVel.y = 0;
      const m = this.inertia.length();
      if (m > C.INERTIA_MAX) this.inertia.multiplyScalar(C.INERTIA_MAX / m);
    }
    this.prevVel.set(vx, 0, vz);
    this.prevPos.copy(p.position);

    const d = this.desired;
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const ix = this.inertia.x * pre.inertia;
    const iz = this.inertia.z * pre.inertia;
    d.pos.set(p.position.x - sy * this.dist + ix, this.pivotY + this.height, p.position.z - cy * this.dist + iz);

    // --- look target (relative to the bike, smoothed) ---
    this.tmpB.set(
      Math.sin(this.lookYaw) * this.lookAhead,
      this.lookHeight,
      Math.cos(this.lookYaw) * this.lookAhead,
    );
    if (snap || jumped) this.lookRel.copy(this.tmpB);
    else smoothDampVec(this.lookRel, this.tmpB, this.lookRelVel, 0.1, dt);
    d.look.set(
      p.position.x + this.lookRel.x + ix * 0.3,
      this.pivotY + this.lookRel.y,
      p.position.z + this.lookRel.z + iz * 0.3,
    );

    this.fov = damp(this.fov, this.targetFov(p.speed, p.nitroActive, pre), 3, dt);
    d.fov = this.fov;
    this.roll = damp(this.roll, crashed ? 0 : p.lean * C.ROLL_FACTOR, 6, dt);
    d.roll = this.roll;
  }

  private targetFov(speed: number, nitro: boolean, pre: ChasePreset): number {
    return C.BASE_FOV + pre.fovAdd + C.SPEED_FOV * smoothstep(4, C.SPEED_FOV_FULL, speed) + (nitro ? C.NITRO_FOV : 0);
  }

  /* ------------------------------------------------------------------ */
  /* Cinematic shots                                                     */
  /* ------------------------------------------------------------------ */

  /**
   * Low close shot of the barking dog with the biker in the background. The dog faces the
   * biker, so the camera sits ahead of the dog along the route (≈2.4 m, 0.7 m high), offset
   * toward the biker's side (= road side in the intro layout) so the dog's head frames one
   * side of the shot and the biker stands in the background.
   */
  private poseIntroDog(ctx: CameraContext): void {
    const dog = ctx.dogPosition;
    const bike = ctx.player.position;
    const h = ctx.dogHeading;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const rx = -fz;
    const rz = fx;
    const side = (bike.x - dog.x) * rx + (bike.z - dog.z) * rz >= 0 ? 1 : -1;
    const phi = INTRO_DOG_ANGLE;
    const dist = lerp(2.6, 2.25, smoothstep(0, 2.5, this.modeTime));
    const dx = -fx * Math.cos(phi) + rx * side * Math.sin(phi);
    const dz = -fz * Math.cos(phi) + rz * side * Math.sin(phi);
    const d = this.desired;
    d.pos.set(dog.x + dx * dist, dog.y + 0.7, dog.z + dz * dist);

    const head = this.tmpA.set(dog.x + fx * 0.35, dog.y + 0.5, dog.z + fz * 0.35);
    const toHead = this.tmpB.copy(head).sub(d.pos).normalize();
    const toBike = this.tmpC.set(bike.x, bike.y + 1.2, bike.z).sub(d.pos).normalize();
    toHead.multiplyScalar(0.65).addScaledVector(toBike, 0.35).normalize();
    d.look.copy(d.pos).addScaledVector(toHead, dist);
    d.fov = 60;
    d.roll = 0;
  }

  /** Front 3/4 close shot of the rider (who turns his head to look at the dog). */
  private poseIntroBiker(ctx: CameraContext): void {
    const p = ctx.player;
    const h = p.heading;
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    const rx = -fz;
    const rz = fx;
    const dog = ctx.dogPosition;
    const dogSide = (dog.x - p.position.x) * rx + (dog.z - p.position.z) * rz >= 0 ? 1 : -1;
    const side = -dogSide;
    const k = lerp(1.12, 1, smoothstep(0, 2, this.modeTime));
    const d = this.desired;
    d.pos.set(
      p.position.x + (fx * 2.3 + rx * side * 1.5) * k,
      p.position.y + 1.45,
      p.position.z + (fz * 2.3 + rz * side * 1.5) * k,
    );
    d.look.set(p.position.x - fx * 0.1, p.position.y + 1.25, p.position.z - fz * 0.1);
    d.fov = 50;
    d.roll = 0;
  }

  /** Slow menu orbit around the player. */
  private poseOrbit(dt: number, ctx: CameraContext, snap: boolean): void {
    const p = ctx.player;
    this.orbitAround(dt, snap, p.position.x, p.position.y, p.position.z, p.heading, p.lateral, 7, 0.18);
    const d = this.desired;
    d.pos.y = p.position.y + 3;
    d.look.set(p.position.x, p.position.y + 0.8, p.position.z);
    d.fov = 55;
    d.roll = 0;
  }

  /** Celebratory close orbit around the midpoint of biker and dog. */
  private poseCaught(dt: number, ctx: CameraContext, snap: boolean): void {
    const p = ctx.player.position;
    const dog = ctx.dogPosition;
    const cx = (p.x + dog.x) / 2;
    const cy = (p.y + dog.y) / 2;
    const cz = (p.z + dog.z) / 2;
    const sep = Math.hypot(p.x - dog.x, p.z - dog.z);
    const r = clamp(3.4 + sep * 0.5, 3.6, 7);
    this.orbitAround(dt, snap, cx, cy, cz, ctx.player.heading, ctx.player.lateral, r, 0.35);
    const d = this.desired;
    d.pos.y = cy + 1.9;
    d.look.set(cx, cy + 0.6, cz);
    d.fov = 55;
    d.roll = 0;
  }

  /**
   * Orbit (XZ) around a centre. When the centre is too close to the road edge for a full
   * circle to stay over the road, swing back and forth on an arc over the road side instead
   * (so the camera never ends up inside buildings / sidewalk props).
   */
  private orbitAround(
    dt: number,
    snap: boolean,
    cx: number,
    cy: number,
    cz: number,
    heading: number,
    lateral: number,
    radius: number,
    angularSpeed: number,
  ): void {
    if (!this.modeInit || snap) {
      const roadSide = lateral <= 0 ? 1 : -1; // +1: road centre is to the right
      this.orbitFull = Math.abs(lateral) + radius <= ROAD.halfWidth + 1;
      this.orbitCenter = heading - roadSide * Math.PI * 0.375; // front 3/4 on the road side
      if (snap) {
        this.orbitPhase = this.orbitFull ? this.orbitCenter : 0;
      } else {
        const a0 = headingOf(this.final.pos.x - cx, this.final.pos.z - cz);
        this.orbitPhase = this.orbitFull
          ? a0
          : Math.asin(clamp(angleDelta(this.orbitCenter, a0) / ORBIT_ARC, -1, 1));
      }
    }
    let a: number;
    if (this.orbitFull) {
      this.orbitPhase += dt * angularSpeed;
      a = this.orbitPhase;
    } else {
      this.orbitPhase += (dt * angularSpeed) / ORBIT_ARC;
      a = this.orbitCenter + ORBIT_ARC * Math.sin(this.orbitPhase);
    }
    this.desired.pos.set(cx + Math.sin(a) * radius, cy, cz + Math.cos(a) * radius);
  }

  /* ------------------------------------------------------------------ */
  /* Apply                                                               */
  /* ------------------------------------------------------------------ */

  private apply(dt: number, ctx: CameraContext): void {
    const cam = this.camera;
    const f = this.final;
    cam.position.copy(f.pos);

    // high-speed vibration (chase only)
    const t = this.time;
    if (this.mode === 'chase') {
      const vib = 0.012 * smoothstep(22, 40, Math.max(0, ctx.player.speed)) * (ctx.player.airborne ? 0.3 : 1);
      if (vib > 0) {
        cam.position.x += Math.sin(t * 37.1) * Math.sin(t * 13.3) * vib;
        cam.position.y += Math.sin(t * 41.7 + 1.3) * vib;
        cam.position.z += Math.sin(t * 29.9 + 2.1) * vib;
      }
    }

    // trauma-based shake
    let shakeRot = 0;
    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const amp = 0.32 * s;
      cam.position.x += (Math.sin(t * 31.3) + Math.sin(t * 17.9 + 0.7) * 0.6) * amp * 0.6;
      cam.position.y += (Math.sin(t * 27.1 + 1.9) + Math.sin(t * 13.7 + 0.3) * 0.6) * amp * 0.5;
      cam.position.z += Math.sin(t * 23.3 + 2.6) * amp * 0.4;
      shakeRot = s * 0.045;
      this.trauma = Math.max(0, this.trauma - dt * 1.6);
    }

    if (cam.position.y < C.MIN_HEIGHT) cam.position.y = C.MIN_HEIGHT;
    cam.up.copy(UP);
    cam.lookAt(f.look);
    const roll = f.roll + (shakeRot ? Math.sin(t * 25.7 + 0.9) * shakeRot : 0);
    if (roll !== 0) cam.rotateZ(-roll);
    if (shakeRot) cam.rotateX(Math.sin(t * 21.1 + 2.2) * shakeRot * 0.6);
    this.applyFov(f.fov);
  }

  /** Keep a sensible horizontal FOV on narrow (portrait) screens. */
  private applyFov(fov: number): void {
    let v = fov;
    const minAspect = 1.25;
    if (this.aspect < minAspect) {
      const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) * minAspect);
      v = Math.min(100, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfH) / this.aspect)));
    }
    if (Math.abs(this.camera.fov - v) > 1e-3 || this.camera.aspect !== this.aspect) {
      this.camera.fov = v;
      this.camera.aspect = this.aspect;
      this.camera.updateProjectionMatrix();
    }
  }
}
