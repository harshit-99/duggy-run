import * as THREE from 'three';
import type {
  BikeStats,
  BikeViewState,
  IBikeView,
  InputState,
  IPlayerController,
  ITrack,
  PlayerState,
  RouteSample,
} from '../../core/contracts';
import { events } from '../../core/events';
import { clamp, damp, dampAngle, headingOf, lerp, smoothstep } from '../../core/math';

/** Used until setStats() is called. */
export const DEFAULT_BIKE_STATS: BikeStats = {
  topSpeed: 30,
  accel: 11,
  brake: 24,
  handling: 2.0,
  grip: 0.8,
  nitroBoost: 1.35,
  nitroCapacity: 4,
};

/** Tuning constants (exported so tests / other modules can reason about them). */
export const PLAYER_TUNING = {
  /** Internal physics rate; each frame is split into equal substeps of at most 1/PHYS_HZ s. */
  PHYS_HZ: 120,
  MAX_DT: 0.05,
  /** Collision circle radius used with track.constrain(). */
  RADIUS: 0.55,
  GRAVITY: 22,
  REVERSE_MAX: 4,
  REVERSE_ACCEL: 5,
  /** Brake must be held this long while stopped before reversing starts. */
  REVERSE_DELAY: 0.25,
  /** Coasting decel = COAST_DECEL + COAST_DRAG * |v|. */
  COAST_DECEL: 1.4,
  COAST_DRAG: 0.03,
  /** Decel when controls are disabled (intro / results). */
  AUTO_STOP_DECEL: 5,
  /** Decel back down to the top speed after nitro ends. */
  OVERSPEED_DECEL: 4,
  HANDBRAKE_DECEL: 4.5,
  /** Handbrake yaw multiplier. */
  HANDBRAKE_YAW: 1.75,
  /** Speed (m/s) at which steering reaches full authority. */
  STEER_FULL_SPEED: 7,
  /** Steering is reduced by up to this fraction between HIGH_SPEED_FROM..HIGH_SPEED_TO. */
  HIGH_SPEED_STEER_CUT: 0.5,
  HIGH_SPEED_FROM: 18,
  HIGH_SPEED_TO: 42,
  /** Steering authority while airborne. */
  AIR_STEER: 0.3,
  /** Wall normal impact speed (m/s) that causes a crash. */
  CRASH_IMPACT: 14,
  RESPAWN_DELAY: 1.5,
  INVULNERABLE_TIME: 2,
  RESPAWN_SPEED_FRACTION: 0.35,
  RESPAWN_EDGE_MARGIN: 1.5,
  NITRO_REGEN: 0.02,
  /** Minimum tank to (re)start a boost (avoids flicker at an empty tank). */
  NITRO_MIN_START: 0.08,
  /** Extra acceleration while boosting, as a fraction of stats.accel. */
  NITRO_EXTRA_ACCEL: 0.7,
  HORN_TIME: 0.6,
  LEAN_MAX: 0.6,
} as const;

const T = PLAYER_TUNING;
const EVENT_COOLDOWN = 0.25;

function moveToward(v: number, target: number, maxDelta: number): number {
  const d = target - v;
  return Math.abs(d) <= maxDelta ? target : v + Math.sign(d) * maxDelta;
}

function makeSample(): RouteSample {
  return {
    distance: 0,
    position: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1),
    right: new THREE.Vector3(-1, 0, 0),
    heading: 0,
    halfWidth: 7,
    curvature: 0,
    inJunction: false,
  };
}

/**
 * Arcade bike physics. Velocity is kept separate from heading: steering rotates the
 * heading, lateral grip pulls the velocity toward it (handbrake / slip = less grip → slides).
 */
export class PlayerController implements IPlayerController {
  readonly state: PlayerState = {
    position: new THREE.Vector3(),
    heading: 0,
    velocity: new THREE.Vector3(),
    speed: 0,
    routeDistance: 0,
    lateral: 0,
    steer: 0,
    lean: 0,
    throttle: 0,
    braking: false,
    airborne: false,
    crashed: false,
    invulnerable: false,
    nitro: 1,
    nitroActive: false,
  };

  /** Called after an automatic respawn with the respawn route distance (clear obstacles there). */
  onRespawn?: (routeDistance: number) => void;

  private stats: BikeStats = { ...DEFAULT_BIKE_STATS };
  private yawRate = 0;
  private grip = 1;
  private stoppedBrakeTime = 0;
  private airTime = 0;
  /** True for ramp launches (emits 'land'); false for small bump hops. */
  private bigAir = false;
  private slipTimer = 0;
  private slipPhase = 0;
  private crashTimer = 0;
  private invulnTimer = 0;
  private hornTimer = 0;
  private bounceCooldown = 0;
  private wallCooldown = 0;
  private time = 0;
  private readonly sampleTmp: RouteSample = makeSample();
  private readonly crashDir = new THREE.Vector3();
  private readonly viewState: BikeViewState = {
    speed: 0,
    steer: 0,
    lean: 0,
    braking: false,
    nitro: false,
    airborne: false,
    horn: false,
  };

  constructor(
    private readonly track: ITrack,
    readonly view: IBikeView,
  ) {
    this.grip = this.baseGripRate();
  }

  setStats(stats: BikeStats): void {
    this.stats = { ...stats };
  }

  /** Current stats (copy-safe read). */
  getStats(): Readonly<BikeStats> {
    return this.stats;
  }

  /** Seconds left until respawn while crashed (0 otherwise). */
  get respawnIn(): number {
    return this.state.crashed ? Math.max(0, this.crashTimer) : 0;
  }

  reset(routeDistance: number, lateral = 0): void {
    const s = this.state;
    const smp = this.track.sample(routeDistance, this.sampleTmp);
    s.position.copy(smp.position).addScaledVector(smp.right, lateral);
    s.position.y = 0;
    s.heading = smp.heading;
    s.velocity.set(0, 0, 0);
    s.speed = 0;
    s.routeDistance = smp.distance;
    s.lateral = lateral;
    s.steer = 0;
    s.lean = 0;
    s.throttle = 0;
    s.braking = false;
    s.airborne = false;
    s.crashed = false;
    s.invulnerable = false;
    s.nitro = 1;
    s.nitroActive = false;
    this.yawRate = 0;
    this.grip = this.baseGripRate();
    this.stoppedBrakeTime = 0;
    this.airTime = 0;
    this.bigAir = false;
    this.slipTimer = 0;
    this.crashTimer = 0;
    this.invulnTimer = 0;
    this.hornTimer = 0;
    this.bounceCooldown = 0;
    this.wallCooldown = 0;
    this.view.resetPose();
    this.view.setBlink(false);
    this.syncView(0);
  }

  update(dt: number, input: InputState, controlsEnabled: boolean): void {
    dt = clamp(dt, 0, T.MAX_DT);
    const s = this.state;
    this.time += dt;
    this.bounceCooldown -= dt;
    this.wallCooldown -= dt;
    this.hornTimer -= dt;

    const active = controlsEnabled && !s.crashed;
    const brake = active ? clamp(input.brake, 0, 1) : 0;
    // brake wins over throttle when both are held
    let throttle = active && brake === 0 ? clamp(input.throttle, 0, 1) : 0;
    const steerIn = active ? clamp(input.steer, -1, 1) : 0;
    const handbrake = active && input.handbrake;
    const wantNitro = active && input.nitro && brake === 0;

    if (active && input.hornPressed) {
      this.hornTimer = T.HORN_TIME;
      events.emit({ type: 'horn' });
    }

    // --- nitro ---
    if (s.nitroActive) {
      if (!wantNitro || s.nitro <= 0) s.nitroActive = false;
    } else if (wantNitro && s.nitro >= T.NITRO_MIN_START && s.speed > -0.5) {
      s.nitroActive = true;
      events.emit({ type: 'nitroStart' });
    }
    if (s.nitroActive) {
      s.nitro = Math.max(0, s.nitro - dt / Math.max(0.1, this.stats.nitroCapacity));
      throttle = 1;
      if (s.nitro <= 0) s.nitroActive = false;
    } else {
      s.nitro = Math.min(1, s.nitro + T.NITRO_REGEN * dt);
    }

    s.steer = damp(s.steer, steerIn, 16, dt);
    s.throttle = throttle;

    // --- physics substeps ---
    if (dt > 0) {
      const n = Math.max(1, Math.ceil(dt * T.PHYS_HZ - 1e-6));
      const h = dt / n;
      for (let i = 0; i < n; i++) this.step(h, throttle, brake, s.steer, handbrake, controlsEnabled);
    }

    // --- crash / respawn timers ---
    if (s.crashed) {
      this.crashTimer -= dt;
      if (this.crashTimer <= 0) this.respawn();
    } else if (s.invulnerable) {
      this.invulnTimer -= dt;
      if (this.invulnTimer <= 0) {
        s.invulnerable = false;
        this.view.setBlink(false);
      }
    }
    if (this.slipTimer > 0) this.slipTimer -= dt;

    // --- derived state ---
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    s.speed = s.velocity.x * fx + s.velocity.z * fz;
    const proj = this.track.project(s.position, s.routeDistance);
    s.routeDistance = proj.distance;
    s.lateral = proj.lateral;

    const movingFwd = s.speed > 0.5;
    s.braking =
      !s.crashed &&
      ((brake > 0 && s.speed > -0.3) || (handbrake && Math.abs(s.speed) > 1) || (!controlsEnabled && movingFwd));

    let leanTarget = 0;
    if (!s.crashed) {
      leanTarget = Math.atan((-this.yawRate * Math.max(0, s.speed)) / 9.81) * 0.8;
      if (s.airborne) leanTarget *= 0.4;
      leanTarget = clamp(leanTarget, -T.LEAN_MAX, T.LEAN_MAX);
    }
    s.lean = clamp(damp(s.lean, leanTarget, 7, dt), -T.LEAN_MAX, T.LEAN_MAX);

    this.syncView(dt);
  }

  /* ------------------------------------------------------------------ */
  /* Physics                                                             */
  /* ------------------------------------------------------------------ */

  private baseGripRate(): number {
    return lerp(5, 16, clamp(this.stats.grip, 0, 1));
  }

  private step(h: number, throttle: number, brake: number, steer: number, handbrake: boolean, controls: boolean): void {
    const s = this.state;
    const st = this.stats;
    const v = s.velocity;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const rx = -fz;
    const rz = fx;
    let vf = v.x * fx + v.z * fz;
    let vl = v.x * rx + v.z * rz;

    if (s.crashed) {
      const k = Math.exp(-3.5 * h);
      v.x *= k;
      v.z *= k;
      this.yawRate = 0;
    } else if (!s.airborne) {
      // --- longitudinal ---
      const maxSpeed = st.topSpeed * (s.nitroActive ? st.nitroBoost : 1);
      if (!controls) {
        vf = moveToward(vf, 0, T.AUTO_STOP_DECEL * h);
        this.stoppedBrakeTime = 0;
      } else {
        if (throttle > 0 && vf >= -0.5) {
          if (vf < maxSpeed) {
            const x = clamp(vf / maxSpeed, 0, 1);
            const fade = clamp((1 - x) * 5, 0, 1);
            let a = st.accel * throttle * (1 - 0.45 * x) * fade;
            if (s.nitroActive) a += st.accel * T.NITRO_EXTRA_ACCEL * fade;
            vf = Math.min(maxSpeed, vf + a * h);
          } else {
            vf = moveToward(vf, maxSpeed, T.OVERSPEED_DECEL * h);
          }
        } else if (throttle > 0) {
          // throttle while rolling backwards = brake first
          vf = moveToward(vf, 0, st.brake * h);
        }

        if (brake > 0) {
          if (vf > 0.3) {
            vf = moveToward(vf, 0, st.brake * brake * h);
            this.stoppedBrakeTime = 0;
          } else {
            this.stoppedBrakeTime += h;
            if (this.stoppedBrakeTime >= T.REVERSE_DELAY) {
              const target = -T.REVERSE_MAX * brake;
              vf = moveToward(vf, target, (vf < target ? T.COAST_DECEL * 2 : T.REVERSE_ACCEL) * h);
            } else {
              vf = moveToward(vf, 0, st.brake * h);
            }
          }
        } else {
          this.stoppedBrakeTime = 0;
        }

        if (throttle === 0 && brake === 0) {
          vf = moveToward(vf, 0, (T.COAST_DECEL + T.COAST_DRAG * Math.abs(vf)) * h);
        }
        if (vf > maxSpeed && throttle === 0) vf = moveToward(vf, maxSpeed, T.OVERSPEED_DECEL * h);
      }
      if (handbrake) vf = moveToward(vf, 0, T.HANDBRAKE_DECEL * h);

      // --- lateral grip (pull velocity toward heading) ---
      const slipping = this.slipTimer > 0;
      let gripTarget = this.baseGripRate();
      if (handbrake && Math.abs(vf) > 2) gripTarget = 1.2 + 1.2 * clamp(st.grip, 0, 1);
      if (slipping) gripTarget *= 0.15;
      // grip recovers smoothly after a drift, drops quickly when the handbrake is pulled
      this.grip = damp(this.grip, gripTarget, gripTarget < this.grip ? 20 : 4, h);
      const vlNew = vl * Math.exp(-this.grip * h);
      if (vf > 1) {
        // redirect most of the lateral speed into forward speed (arcade carving)
        const keep = handbrake ? 0.5 : slipping ? 0.8 : 0.9;
        vf = Math.sqrt(vf * vf + (vl * vl - vlNew * vlNew) * keep);
      }
      vl = vlNew;

      v.x = fx * vf + rx * vl;
      v.z = fz * vf + rz * vl;
    }

    // --- steering ---
    if (!s.crashed) {
      const spd = Math.abs(vf);
      let f = Math.pow(clamp(spd / T.STEER_FULL_SPEED, 0, 1), 0.7);
      f *= 1 - T.HIGH_SPEED_STEER_CUT * smoothstep(T.HIGH_SPEED_FROM, T.HIGH_SPEED_TO, spd);
      let yawTarget = -steer * st.handling * f;
      if (vf < -0.3) yawTarget = -yawTarget;
      if (handbrake && spd > 2) yawTarget *= T.HANDBRAKE_YAW;
      if (this.slipTimer > 0 && !s.airborne) {
        const t = this.time;
        yawTarget += (Math.sin(t * 7.3 + this.slipPhase) + 0.6 * Math.sin(t * 3.1 + this.slipPhase * 2)) * 0.9 * f;
      }
      if (s.airborne) yawTarget *= T.AIR_STEER;
      this.yawRate = damp(this.yawRate, yawTarget, 12, h);
      s.heading += this.yawRate * h;
    }

    // --- integrate ---
    s.position.x += v.x * h;
    s.position.z += v.z * h;
    if (s.airborne) {
      v.y -= T.GRAVITY * h;
      s.position.y += v.y * h;
      this.airTime += h;
      if (s.position.y <= 0 && v.y <= 0) {
        s.position.y = 0;
        v.y = 0;
        s.airborne = false;
        if (this.bigAir && !s.crashed) events.emit({ type: 'land', airtime: this.airTime });
        this.bigAir = false;
      }
    } else {
      s.position.y = 0;
      v.y = 0;
    }

    // --- road boundary ---
    const res = this.track.constrain(s.position, T.RADIUS, s.routeDistance);
    if (res.hit) this.hitWall(res.normal, h);
  }

  private hitWall(normal: THREE.Vector3, h: number): void {
    const s = this.state;
    const v = s.velocity;
    let nx = normal.x;
    let nz = normal.z;
    const nl = Math.hypot(nx, nz);
    if (nl < 1e-6) return;
    nx /= nl;
    nz /= nl;
    const vn = v.x * nx + v.z * nz;
    if (vn < 0) {
      const impact = -vn;
      if (impact > T.CRASH_IMPACT && !s.invulnerable && !s.crashed) {
        this.crash(normal);
        return;
      }
      const hs = Math.hypot(v.x, v.z);
      // slide along the wall: remove the into-wall component, small rebound
      v.x -= nx * vn * 1.12;
      v.z -= nz * vn * 1.12;
      // lose speed proportional to the impact angle
      const sinA = clamp(impact / Math.max(hs, 1e-3), 0, 1);
      const k = 1 - 0.55 * sinA;
      v.x *= k;
      v.z *= k;
      if (impact > 4 && this.wallCooldown <= 0 && !s.crashed) {
        this.wallCooldown = 0.35;
        events.emit({ type: 'bounce', speed: impact });
      }
    }
    // scrape friction
    const hs2 = Math.hypot(v.x, v.z);
    if (hs2 > 1e-3) {
      const k = Math.max(0, hs2 - 3 * h) / hs2;
      v.x *= k;
      v.z *= k;
    }
    // steer the bike along the wall so it does not stay pointed into it
    if (!s.crashed && !s.airborne) {
      const fx = Math.sin(s.heading);
      const fz = Math.cos(s.heading);
      const fn = fx * nx + fz * nz;
      if (fn < 0 && fn > -0.85 && hs2 > 3) {
        const tx = fx - nx * fn;
        const tz = fz - nz * fn;
        s.heading = dampAngle(s.heading, headingOf(tx, tz), 5, h);
      }
    }
  }

  private respawn(): void {
    const s = this.state;
    const proj = this.track.project(s.position, s.routeDistance);
    const smp = this.track.sample(proj.distance, this.sampleTmp);
    const edge = Math.max(0, smp.halfWidth - T.RESPAWN_EDGE_MARGIN);
    const lat = clamp(proj.lateral, -edge, edge);
    s.position.copy(smp.position).addScaledVector(smp.right, lat);
    s.position.y = 0;
    s.heading = smp.heading;
    const speed = this.stats.topSpeed * T.RESPAWN_SPEED_FRACTION;
    s.velocity.set(Math.sin(s.heading) * speed, 0, Math.cos(s.heading) * speed);
    s.speed = speed;
    s.routeDistance = smp.distance;
    s.lateral = lat;
    s.crashed = false;
    s.airborne = false;
    s.nitroActive = false;
    s.lean = 0;
    s.steer = 0;
    this.yawRate = 0;
    this.grip = this.baseGripRate();
    this.slipTimer = 0;
    this.bigAir = false;
    this.crashTimer = 0;
    s.invulnerable = true;
    this.invulnTimer = T.INVULNERABLE_TIME;
    this.view.resetPose();
    this.view.setBlink(true);
    this.onRespawn?.(smp.distance);
  }

  private syncView(dt: number): void {
    const s = this.state;
    this.view.root.position.copy(s.position);
    this.view.root.rotation.y = s.heading;
    const vs = this.viewState;
    vs.speed = s.speed;
    vs.steer = s.steer;
    vs.lean = s.lean;
    vs.braking = s.braking;
    vs.nitro = s.nitroActive;
    vs.airborne = s.airborne;
    vs.horn = this.hornTimer > 0;
    this.view.update(dt, vs);
  }

  /* ------------------------------------------------------------------ */
  /* Impacts                                                             */
  /* ------------------------------------------------------------------ */

  /** Keep state.speed consistent after an impact changed the velocity mid-frame. */
  private refreshSpeed(): void {
    const s = this.state;
    s.speed = s.velocity.x * Math.sin(s.heading) + s.velocity.z * Math.cos(s.heading);
  }

  crash(impactNormal: THREE.Vector3): void {
    const s = this.state;
    if (s.invulnerable || s.crashed) return;
    const v = s.velocity;
    const hs = Math.hypot(v.x, v.z);
    if (hs > 0.5) this.crashDir.set(v.x / hs, 0, v.z / hs);
    else this.crashDir.set(Math.sin(s.heading), 0, Math.cos(s.heading));
    // don't keep sliding into whatever we hit
    const nl = Math.hypot(impactNormal.x, impactNormal.z);
    if (nl > 1e-6) {
      const nx = impactNormal.x / nl;
      const nz = impactNormal.z / nl;
      const vn = v.x * nx + v.z * nz;
      if (vn < 0) {
        v.x -= nx * vn * 1.2;
        v.z -= nz * vn * 1.2;
      }
    }
    s.crashed = true;
    s.nitroActive = false;
    s.braking = false;
    this.crashTimer = T.RESPAWN_DELAY;
    this.slipTimer = 0;
    this.view.crash(this.crashDir);
    this.refreshSpeed();
    events.emit({ type: 'crash', speed: hs });
  }

  bounce(normal: THREE.Vector3, speedLoss: number): void {
    const s = this.state;
    const v = s.velocity;
    const nl = Math.hypot(normal.x, normal.z);
    if (nl < 1e-6) return;
    const nx = normal.x / nl;
    const nz = normal.z / nl;
    const hs = Math.hypot(v.x, v.z);
    // push out of the obstacle
    s.position.x += nx * 0.2;
    s.position.z += nz * 0.2;
    const vn = v.x * nx + v.z * nz;
    const approaching = vn < -0.1;
    if (vn < 0) {
      // reflect with a little restitution
      v.x -= nx * vn * 1.3;
      v.z -= nz * vn * 1.3;
    }
    const out = v.x * nx + v.z * nz;
    if (out < 1.5) {
      v.x += nx * (1.5 - out);
      v.z += nz * (1.5 - out);
    }
    if (approaching || this.bounceCooldown <= 0) {
      const k = 1 - clamp(speedLoss, 0, 1);
      v.x *= k;
      v.z *= k;
    }
    this.refreshSpeed();
    if (this.bounceCooldown <= 0) {
      this.bounceCooldown = EVENT_COOLDOWN;
      events.emit({ type: 'bounce', speed: hs });
    }
  }

  slowDown(factor: number): void {
    const f = clamp(factor, 0, 1);
    this.state.velocity.x *= f;
    this.state.velocity.z *= f;
    this.refreshSpeed();
  }

  slip(duration: number): void {
    const s = this.state;
    if (this.slipTimer > 0 || s.crashed) return;
    this.slipTimer = Math.max(0, duration);
    this.slipPhase = Math.random() * Math.PI * 2;
    events.emit({ type: 'slip' });
  }

  bump(strength: number): void {
    const s = this.state;
    if (s.crashed) return;
    const k = clamp(strength, 0, 1);
    if (!s.airborne) {
      s.airborne = true;
      this.bigAir = false;
      this.airTime = 0;
      s.velocity.y = 1.2 + 2.3 * k;
    }
    const f = 1 - 0.25 * k;
    s.velocity.x *= f;
    s.velocity.z *= f;
    this.refreshSpeed();
    events.emit({ type: 'bump' });
  }

  launch(verticalSpeed: number): void {
    const s = this.state;
    if (s.crashed) return;
    if (!s.airborne) this.airTime = 0;
    s.airborne = true;
    this.bigAir = true;
    s.velocity.y = Math.max(s.velocity.y, verticalSpeed);
    events.emit({ type: 'jump' });
  }

  addNitro(amount: number): void {
    this.state.nitro = clamp(this.state.nitro + amount, 0, 1);
  }
}
