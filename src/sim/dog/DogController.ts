import * as THREE from 'three';
import type {
  DogState,
  DogViewState,
  IDogController,
  IDogView,
  IObstacleQuery,
  ITrack,
  JunctionInfo,
  LevelConfig,
  ObstacleInfo,
  PlayerState,
  RouteSample,
} from '../../core/contracts';
import { events } from '../../core/events';
import { angleDelta, clamp, damp, dampAngle, headingOf, lerp, smoothstep } from '../../core/math';
import { Rng } from '../../core/rng';
import { OBSTACLE_SIZES } from '../../core/sizes';
import { getLevelConfig } from '../../game/levels';
import { DOG_TUNING as T } from './tuning';

type Phase = 'idle' | 'intro' | 'turnaround' | 'chase' | 'caught';

/** An obstacle the avoidance logic has to steer around this frame. */
interface Threat {
  /** Lateral band the dog's centre must stay out of (swept by the obstacle's lateral motion). */
  lo: number;
  hi: number;
  /** Seconds until longitudinal overlap starts (0 = overlapping now). */
  tIn: number;
  weight: number;
  /** Low static obstacle the dog can leap over as a last resort. */
  leapable: boolean;
}

/** Optional extension provided by the obstacle manager (lateral speed of lane changers / cows). */
type ObstacleInfoMaybeEx = ObstacleInfo & { lateralSpeed?: number };

const makeSample = (): RouteSample => ({
  distance: 0,
  position: new THREE.Vector3(),
  forward: new THREE.Vector3(0, 0, 1),
  right: new THREE.Vector3(-1, 0, 0),
  heading: 0,
  halfWidth: 7,
  curvature: 0,
  inJunction: false,
});

const moveTowards = (v: number, target: number, maxDelta: number): number =>
  v < target ? Math.min(target, v + maxDelta) : Math.max(target, v - maxDelta);

/**
 * Duggy's AI. Moves along the route by route distance + lateral offset, sprints when the
 * biker gets close, tires, swerves, avoids solid obstacles, hops over small ones and
 * telegraphs junction turns. Never touches traffic (kid friendly).
 *
 * Note: `state.mode` reports the movement mode (idle/bark/run/sprint/tired/caught); the view
 * additionally receives 'jump' while the dog is in the air.
 */
export class DogController implements IDogController {
  readonly state: DogState = {
    position: new THREE.Vector3(),
    heading: 0,
    speed: 0,
    routeDistance: 0,
    lateral: 0,
    mode: 'idle',
    stamina: 1,
  };

  private level: LevelConfig = getLevelConfig(1);
  private rng = new Rng(this.level.seed ^ 0x2d06);
  private phase: Phase = 'idle';
  private readonly sample = makeSample();
  private readonly viewState: DogViewState = { speed: 0, turn: 0, mode: 'idle' };
  private readonly threats: Threat[] = [];
  private threatCount = 0;
  private readonly telegraphed = new Set<number>();

  private latVel = 0;
  private targetLat = 0;
  private wanderTarget = 0;
  private wanderTimer = 0;
  private jukeTarget = 0;
  private jukeTime = 0;
  private jukeCooldown = 0;
  private tiredTimer = 0;
  private jumpT = -1;
  private jumpDur: number = T.jumpDuration;
  private jumpH: number = T.jumpHeight;
  private jumpY = 0;
  private barkTimer = 0;
  private turnT = 0;
  private turnFrom = 0;
  private turnSpan = 0;
  private turn = 0;
  private wantHop = 0;

  constructor(
    private readonly track: ITrack,
    readonly view: IDogView,
  ) {
    this.reset(0, 0);
  }

  /** True while the dog is exhausted (catch window). */
  get tired(): boolean {
    return this.state.mode === 'tired';
  }

  /** True while the dog is in the air (hop). */
  get jumping(): boolean {
    return this.jumpT >= 0;
  }

  setLevel(level: LevelConfig): void {
    this.level = level;
    this.rng = new Rng((level.seed ^ 0x2d06) >>> 0);
  }

  reset(routeDistance: number, lateral: number, faceHeading?: number): void {
    const st = this.state;
    const s = this.track.sample(routeDistance, this.sample);
    st.routeDistance = routeDistance;
    st.lateral = lateral;
    st.speed = 0;
    st.stamina = 1;
    st.mode = 'idle';
    st.position.copy(s.position).addScaledVector(s.right, lateral);
    st.position.y = 0;
    st.heading = faceHeading ?? s.heading;
    this.phase = 'idle';
    this.latVel = 0;
    this.targetLat = lateral;
    this.wanderTarget = lateral;
    this.wanderTimer = 1.5;
    this.jukeTime = 0;
    this.jukeCooldown = 0;
    this.tiredTimer = 0;
    this.jumpT = -1;
    this.jumpY = 0;
    this.barkTimer = 0;
    this.turn = 0;
    this.telegraphed.clear();
    this.syncRoot();
  }

  startIntro(): void {
    this.phase = 'intro';
    this.state.mode = 'bark';
    this.state.speed = 0;
    this.barkTimer = T.firstBarkDelay;
  }

  startChase(): void {
    const st = this.state;
    const s = this.track.sample(st.routeDistance, this.sample);
    this.phase = 'turnaround';
    this.turnT = 0;
    this.turnFrom = st.heading;
    let span = angleDelta(st.heading, s.heading);
    // A near-180° spin: turn away from the road edge the dog is closest to.
    if (Math.abs(span) > 2.6) span = (st.lateral > 0 ? 1 : -1) * Math.abs(span);
    this.turnSpan = span;
    st.mode = 'run';
    this.wanderTarget = st.lateral;
    this.targetLat = st.lateral;
  }

  setCaught(): void {
    this.phase = 'caught';
    this.state.mode = 'caught';
  }

  update(dt: number, player: PlayerState, obstacles: IObstacleQuery): void {
    if (!(dt > 0)) {
      this.syncRoot();
      return;
    }
    dt = Math.min(dt, 0.1);
    const st = this.state;
    const prevHeading = st.heading;
    const gap = st.routeDistance - player.routeDistance;
    let s = this.track.sample(st.routeDistance, this.sample);
    let targetSpeed = 0;
    let headingTarget: number | null = null;

    switch (this.phase) {
      case 'idle':
        st.mode = 'idle';
        this.targetLat = st.lateral;
        break;
      case 'intro':
        st.mode = 'bark';
        this.targetLat = st.lateral;
        headingTarget = headingOf(player.position.x - st.position.x, player.position.z - st.position.z);
        this.barkTimer -= dt;
        if (this.barkTimer <= 0) {
          this.barkTimer += T.barkInterval;
          if (this.barkTimer <= 0) this.barkTimer = T.barkInterval;
          this.view.bark(T.barkDuration);
          events.emit({ type: 'bark' });
        }
        break;
      case 'turnaround': {
        st.mode = 'run';
        this.turnT += dt;
        const k = clamp(this.turnT / T.turnAroundTime, 0, 1);
        targetSpeed = k > 0.5 ? this.level.dogCruiseSpeed : 0;
        this.targetLat = st.lateral;
        if (k >= 1) this.phase = 'chase';
        break;
      }
      case 'chase': {
        const junctions = this.track.getJunctions(
          st.routeDistance - T.junctionSlowRange,
          st.routeDistance + T.junctionLookahead,
        );
        targetSpeed = this.updateSpeedMode(dt, gap, player.speed, s.inJunction || this.nearJunction(junctions));
        this.chooseLateral(dt, s, gap, player, obstacles, junctions);
        break;
      }
      case 'caught':
        st.mode = 'caught';
        this.targetLat = st.lateral;
        break;
    }

    // ---- forward speed ----
    if (this.phase === 'caught') {
      st.speed = damp(st.speed, 0, T.caughtDecelRate, dt);
      st.speed = Math.max(0, st.speed - 0.5 * dt);
    } else {
      const rate = targetSpeed > st.speed ? T.accel : T.decel;
      st.speed = moveTowards(st.speed, targetSpeed, rate * dt);
    }

    // ---- advance along the route (inner side of a bend covers more route per metre) ----
    const factor = clamp(1 / Math.max(0.1, 1 - s.curvature * st.lateral), 0.75, 1.35);
    st.routeDistance += st.speed * dt * factor;
    s = this.track.sample(st.routeDistance, this.sample);

    // ---- lateral ----
    const maxLat = Math.max(0.3, s.halfWidth - T.edgeMargin);
    if (this.phase === 'chase') {
      const err = clamp(this.targetLat, -maxLat, maxLat) - st.lateral;
      // Time-optimal approach: full speed until it is time to brake for the target.
      const brakeV = Math.sqrt(2 * T.lateralAccel * T.lateralBrakeFactor * Math.abs(err));
      const desiredVel = Math.sign(err) * Math.min(T.maxLateralSpeed, brakeV);
      this.latVel = moveTowards(this.latVel, desiredVel, T.lateralAccel * dt);
    } else {
      this.latVel = damp(this.latVel, 0, 8, dt);
    }
    st.lateral += this.latVel * dt;
    if (st.lateral > maxLat) {
      st.lateral = maxLat;
      if (this.latVel > 0) this.latVel = 0;
    } else if (st.lateral < -maxLat) {
      st.lateral = -maxLat;
      if (this.latVel < 0) this.latVel = 0;
    }

    // ---- hop ----
    if (this.jumpT < 0 && this.wantHop > 0 && this.phase === 'chase') {
      const big = this.wantHop > 1;
      this.jumpT = 0;
      this.jumpDur = big ? T.bigJumpDuration : T.jumpDuration;
      this.jumpH = big ? T.bigJumpHeight : T.jumpHeight;
    }
    this.wantHop = 0;
    if (this.jumpT >= 0) {
      this.jumpT += dt;
      const k = this.jumpT / this.jumpDur;
      if (k >= 1) {
        this.jumpT = -1;
        this.jumpY = 0;
      } else {
        this.jumpY = 4 * this.jumpH * k * (1 - k);
      }
    }

    // ---- pose ----
    st.position.copy(s.position).addScaledVector(s.right, st.lateral);
    st.position.y = this.jumpY;
    if (this.phase === 'turnaround') {
      st.heading = this.turnFrom + this.turnSpan * smoothstep(0, 1, this.turnT / T.turnAroundTime);
    } else {
      if (headingTarget === null) {
        // Moving right (+lateral) turns the nose right, which decreases the heading.
        headingTarget = s.heading - Math.atan2(this.latVel, Math.max(st.speed, 2));
      }
      st.heading = dampAngle(st.heading, headingTarget, T.headingRate, dt);
    }

    const yawRate = angleDelta(prevHeading, st.heading) / dt;
    this.turn = damp(this.turn, clamp(-yawRate / 2.5, -1, 1), 10, dt);

    this.syncRoot();
    const vs = this.viewState;
    vs.speed = st.speed;
    vs.turn = this.turn;
    vs.mode = this.jumpT >= 0 ? 'jump' : st.mode;
    this.view.update(dt, vs);
  }

  /* ------------------------------------------------------------------ */

  /**
   * Pacing model: Duggy has an energy bar (state.stamina) that drains while the biker keeps
   * the pressure on (faster the closer he is). While he has energy he out-sprints a close
   * biker (only nitro can surprise him); at zero energy he gets tired for a while — the catch
   * window — then recovers part of his energy, so later windows come sooner.
   */
  private updateSpeedMode(dt: number, gap: number, playerSpeed: number, nearJunction: boolean): number {
    const L = this.level;
    const st = this.state;
    let target: number;
    if (this.tiredTimer > 0) {
      this.tiredTimer -= dt;
      st.mode = 'tired';
      target = L.dogCruiseSpeed * T.tiredSpeedFactor;
      if (this.tiredTimer <= 0) {
        this.tiredTimer = 0;
        st.stamina = T.recoverEnergy;
      }
    } else {
      // Riding alongside counts as full pressure; a biker who clearly overshot only applies a little.
      const pressure =
        gap < -T.alongside ? 0.25 : gap < T.pressureNear ? 1 : gap < T.pressureMid ? 0.55 : gap < T.pressureFar ? 0.25 : 0.08;
      st.stamina -= (dt * pressure) / Math.max(1, L.dogStamina);
      if (st.stamina <= 0) {
        st.stamina = 0;
        this.tiredTimer = Math.max(0.01, L.dogTiredTime);
        st.mode = 'tired';
        target = L.dogCruiseSpeed * T.tiredSpeedFactor;
        events.emit({ type: 'dogTired' });
      } else if (gap >= 0 && gap < T.sprintGap) {
        st.mode = 'sprint';
        target = clamp(playerSpeed + T.sprintLead, L.dogSprintSpeed, L.dogSprintSpeed * T.sprintMaxFactor);
      } else {
        st.mode = 'run';
        target = L.dogCruiseSpeed;
        const far = T.rubberBandStart * L.escapeGap;
        if (gap > far) {
          // Give the biker a chance to catch up, but stay fast enough to escape repeated crashers.
          target *= lerp(1, T.rubberBandMin, smoothstep(far, T.rubberBandEnd * L.escapeGap, gap));
        }
      }
    }
    if (nearJunction) target *= T.junctionSpeedFactor;
    return target;
  }

  private nearJunction(junctions: readonly JunctionInfo[]): boolean {
    const d = this.state.routeDistance;
    for (const j of junctions) if (Math.abs(j.distance - d) < T.junctionSlowRange) return true;
    return false;
  }

  private chooseLateral(
    dt: number,
    s: RouteSample,
    gap: number,
    player: PlayerState,
    obstacles: IObstacleQuery,
    junctions: readonly JunctionInfo[],
  ): void {
    const st = this.state;
    const d = st.routeDistance;
    const maxLat = Math.max(0.3, s.halfWidth - T.edgeMargin);
    const sw = clamp(this.level.dogSwerviness, 0, 1);

    // 1. Random lane changes (not while dodging something – commit to the dodge).
    if (this.threatCount === 0) this.wanderTimer -= dt;
    if (this.wanderTimer <= 0) {
      this.wanderTimer = lerp(4.5, 1.3, sw) * this.rng.range(0.6, 1.4);
      if (this.rng.chance(0.3 + 0.6 * sw)) this.wanderTarget = this.rng.range(-0.75, 0.75) * maxLat;
    }
    let desired = this.wanderTarget;

    // 2. Juke side-steps when the biker is right behind.
    if (this.jukeTime > 0) {
      this.jukeTime -= dt;
      desired = this.jukeTarget;
    } else {
      this.jukeCooldown -= dt;
      if (gap > -1 && gap < T.jukeGap && this.jukeCooldown <= 0) {
        this.jukeCooldown = this.rng.range(0.8, 2.0) * lerp(1.6, 0.8, sw);
        if (this.rng.chance(0.45 + 0.4 * sw)) {
          let dir = player.lateral > st.lateral ? -1 : 1;
          if (this.rng.chance(0.3)) dir = -dir;
          const step = this.rng.range(1.8, 3.0);
          if (Math.abs(st.lateral + dir * step) > maxLat) dir = -dir;
          this.jukeTarget = clamp(st.lateral + dir * step, -maxLat, maxLat);
          this.jukeTime = T.jukeDuration;
          desired = this.jukeTarget;
        }
      }
    }

    // 3. Telegraph the upcoming turn by drifting to its side.
    let next: JunctionInfo | null = null;
    for (const j of junctions) {
      if (j.distance < d - 2) continue;
      if (!next || j.distance < next.distance) next = j;
    }
    if (next && next.turn !== 'straight' && next.distance - d <= T.telegraphDistance) {
      desired = (next.turn === 'left' ? -1 : 1) * maxLat * T.telegraphLateral;
      if (!this.telegraphed.has(next.id)) {
        this.telegraphed.add(next.id);
        events.emit({ type: 'dogTurn', dir: next.turn });
      }
    }
    desired = clamp(desired, -maxLat, maxLat);

    // 4. Obstacle / traffic avoidance: pick the lateral with the best clearance.
    this.collectThreats(d, st.lateral, obstacles);
    if (this.threatCount === 0) {
      this.targetLat = desired;
      return;
    }
    let best = desired;
    let bestCost = Infinity;
    const n = Math.floor((2 * maxLat) / T.candidateStep);
    for (let i = -1; i <= n + 1; i++) {
      const c = i < 0 ? desired : i > n ? maxLat : -maxLat + i * T.candidateStep;
      let cost =
        0.15 * Math.abs(c - desired) + 0.1 * Math.abs(c - st.lateral) + T.commitCost * Math.abs(c - this.targetLat);
      const crossTime = Math.abs(c - st.lateral) / T.maxLateralSpeed + 0.25;
      const lo = Math.min(c, st.lateral);
      const hi = Math.max(c, st.lateral);
      for (let k = 0; k < this.threatCount; k++) {
        const t = this.threats[k];
        // Signed clearance to the band (negative = inside, by that depth).
        const clearance = c < t.lo ? t.lo - c : c > t.hi ? c - t.hi : -Math.min(c - t.lo, t.hi - c);
        // Cutting across an obstacle we are about to reach would mean running through (or over) it.
        const crossing = t.tIn < crossTime && t.hi > lo && t.lo < hi;
        if (t.leapable) {
          if (clearance < T.avoidMargin || crossing) cost += t.weight * T.leapCost;
          continue;
        }
        if (clearance < 0) cost += t.weight * (10 - clearance * 8);
        else if (clearance < T.avoidMargin) cost += t.weight * (T.avoidMargin - clearance) * 6;
        if (crossing) cost += t.weight * 12;
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = c;
      }
    }
    this.targetLat = best;
  }

  /** Gather solid/moving obstacles that matter now, and decide whether to hop. */
  private collectThreats(d: number, lateral: number, obstacles: IObstacleQuery): void {
    this.threatCount = 0;
    const st = this.state;
    const list: readonly ObstacleInfo[] = obstacles.query(d - T.queryBehind, d + T.queryAhead);
    const v = Math.max(st.speed, 4);
    const staticHorizon = Math.max(T.avoidLookahead / v, T.avoidLookaheadTime);
    const movingHorizon = Math.max(T.trafficHorizon, staticHorizon);
    const hopReach = st.speed * T.jumpDuration * 0.5 + 0.3;
    const bigHopReach = st.speed * T.bigJumpDuration * 0.5 + 0.3;
    for (let i = 0; i < list.length; i++) {
      const o: ObstacleInfoMaybeEx = list[i];
      const moving = o.routeSpeed !== 0;
      const size = OBSTACLE_SIZES[o.kind];
      const halfLen = (o.kind === 'cow' ? Math.max(size.length, size.width) : size.length) * 0.5;
      const dist = o.routeDistance - d;

      if (!o.solid && !moving) {
        if (dist <= hopReach && dist > -halfLen * 0.5 && Math.abs(o.lateral - lateral) < o.radius + 0.3) {
          this.wantHop = Math.max(this.wantHop, 1);
        }
        continue;
      }

      const halfLenM = halfLen + T.dogRadius + 0.4;
      const closing = v - o.routeSpeed;
      let tIn: number;
      if (Math.abs(dist) <= halfLenM) tIn = 0;
      else if (dist > 0 && closing > 0.3) tIn = (dist - halfLenM) / closing;
      else if (dist < 0 && closing < -0.3) tIn = (dist + halfLenM) / closing;
      else continue;
      const horizon = moving ? movingHorizon : staticHorizon;
      if (tIn > horizon) continue;

      const reach = o.radius + T.dogRadius;
      const latSpeed = o.lateralSpeed ?? 0;
      const latPred = o.lateral + latSpeed * Math.min(tIn + T.lateralPredictTime, 2);
      const lo = Math.min(o.lateral, latPred) - reach;
      const hi = Math.max(o.lateral, latPred) + reach;
      const leapable = !moving && o.kind !== 'cow' && size.height <= T.bigJumpMaxObstacleHeight;
      if (leapable && dist > 0 && dist - halfLen <= bigHopReach && lateral > lo + 0.1 && lateral < hi - 0.1) {
        // Only leap when the ongoing side-step will not clear it in time.
        const tArrive = Math.max(0, dist - halfLen) / v;
        const predicted = moveTowards(lateral, this.targetLat, T.maxLateralSpeed * tArrive * 0.8);
        if (predicted > lo + 0.1 && predicted < hi - 0.1) this.wantHop = 2;
      }

      let t = this.threats[this.threatCount];
      if (!t) {
        t = { lo: 0, hi: 0, tIn: 0, weight: 0, leapable: false };
        this.threats.push(t);
      }
      t.lo = lo;
      t.hi = hi;
      t.tIn = tIn;
      t.weight = 1 - 0.5 * clamp(tIn / horizon, 0, 1);
      t.leapable = leapable;
      this.threatCount++;
    }
  }

  private syncRoot(): void {
    const root = this.view.root;
    root.position.copy(this.state.position);
    root.rotation.y = this.state.heading;
  }
}
