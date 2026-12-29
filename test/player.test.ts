import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type {
  BikeModelId,
  BikeStats,
  BikeViewState,
  ConstrainResult,
  GameEvent,
  IBikeView,
  InputState,
  ITrack,
  RouteProjection,
  RouteSample,
} from '../src/core/contracts';
import { events } from '../src/core/events';
import { PlayerController, PLAYER_TUNING } from '../src/sim/player/PlayerController';

const HALF = 7;

/** Infinite straight road along +Z. heading 0 → forward (0,0,1), right = (-1,0,0). */
class StraightTrack implements ITrack {
  readonly generatedDistance = 1e6;
  update(): void {}
  sample(distance: number, out?: RouteSample): RouteSample {
    const s: RouteSample = out ?? {
      distance: 0,
      position: new THREE.Vector3(),
      forward: new THREE.Vector3(),
      right: new THREE.Vector3(),
      heading: 0,
      halfWidth: HALF,
      curvature: 0,
      inJunction: false,
    };
    s.distance = distance;
    s.position.set(0, 0, distance);
    s.forward.set(0, 0, 1);
    s.right.set(-1, 0, 0);
    s.heading = 0;
    s.halfWidth = HALF;
    s.curvature = 0;
    s.inJunction = false;
    return s;
  }
  project(pos: THREE.Vector3): RouteProjection {
    return { distance: pos.z, lateral: -pos.x, sample: this.sample(pos.z) };
  }
  constrain(pos: THREE.Vector3, radius: number): ConstrainResult {
    const lim = HALF - radius;
    if (pos.x > lim) {
      const pen = pos.x - lim;
      pos.x = lim;
      return { hit: true, normal: new THREE.Vector3(-1, 0, 0), penetration: pen };
    }
    if (pos.x < -lim) {
      const pen = -lim - pos.x;
      pos.x = -lim;
      return { hit: true, normal: new THREE.Vector3(1, 0, 0), penetration: pen };
    }
    return { hit: false, normal: new THREE.Vector3(), penetration: 0 };
  }
  isOnRoad(x: number): boolean {
    return Math.abs(x) <= HALF;
  }
  getJunctions() {
    return [];
  }
  getPolylines() {
    return [];
  }
}

class StubView implements IBikeView {
  readonly root = new THREE.Group();
  crashes: THREE.Vector3[] = [];
  resets = 0;
  blink = false;
  last: BikeViewState | null = null;
  setModel(_m: BikeModelId, _c: number): void {}
  update(_dt: number, s: BikeViewState): void {
    this.last = { ...s };
  }
  crash(dir: THREE.Vector3): void {
    this.crashes.push(dir.clone());
  }
  resetPose(): void {
    this.resets++;
  }
  setBlink(on: boolean): void {
    this.blink = on;
  }
  lookAt(): void {}
}

const STATS: BikeStats = {
  topSpeed: 30,
  accel: 10,
  brake: 18,
  handling: 2.0,
  grip: 0.8,
  nitroBoost: 1.35,
  nitroCapacity: 4,
};

function input(p: Partial<InputState> = {}): InputState {
  return {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
    hornPressed: false,
    pausePressed: false,
    cameraPressed: false,
    anyPressed: false,
    ...p,
  };
}

const DT = 1 / 60;

function run(pc: PlayerController, seconds: number, inp: InputState, controls = true, each?: () => void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    pc.update(DT, inp, controls);
    each?.();
  }
}

/** Put the bike at x/z moving along `heading` at `speed`. */
function place(pc: PlayerController, x: number, z: number, heading: number, speed: number): void {
  const s = pc.state;
  s.position.set(x, 0, z);
  s.heading = heading;
  s.velocity.set(Math.sin(heading) * speed, 0, Math.cos(heading) * speed);
  s.speed = speed;
  s.routeDistance = z;
}

let track: StraightTrack;
let view: StubView;
let pc: PlayerController;
let log: GameEvent[];
let off: () => void;

beforeEach(() => {
  track = new StraightTrack();
  view = new StubView();
  pc = new PlayerController(track, view);
  pc.setStats(STATS);
  pc.reset(10);
  log = [];
  off = events.on((e) => log.push(e));
});

afterEach(() => off());

const count = (type: GameEvent['type']) => log.filter((e) => e.type === type).length;

describe('PlayerController', () => {
  it('reset places the bike on the route, stopped, facing the route', () => {
    pc.reset(50, 2);
    const s = pc.state;
    expect(s.position.z).toBeCloseTo(50);
    expect(s.position.x).toBeCloseTo(-2); // +lateral = right = -X here
    expect(s.heading).toBe(0);
    expect(s.speed).toBe(0);
    expect(s.nitro).toBe(1);
    expect(s.crashed || s.airborne || s.invulnerable || s.nitroActive).toBe(false);
    expect(view.root.position.z).toBeCloseTo(50);
  });

  it('accelerates to about top speed and never beyond it', () => {
    let max = 0;
    run(pc, 20, input({ throttle: 1 }), true, () => (max = Math.max(max, pc.state.speed)));
    expect(pc.state.speed).toBeGreaterThan(STATS.topSpeed * 0.97);
    expect(max).toBeLessThanOrEqual(STATS.topSpeed + 1e-6);
    expect(pc.state.heading).toBeCloseTo(0);
    expect(pc.state.routeDistance).toBeGreaterThan(300);
    expect(view.root.position.z).toBeCloseTo(pc.state.position.z);
    expect(view.last?.speed).toBeCloseTo(pc.state.speed);
  });

  it('accelerates briskly from a standstill', () => {
    run(pc, 2, input({ throttle: 1 }));
    expect(pc.state.speed).toBeGreaterThan(14);
  });

  it('brakes to a stop', () => {
    run(pc, 20, input({ throttle: 1 }));
    let t = 0;
    while (pc.state.speed > 0.05 && t < 10) {
      pc.update(DT, input({ brake: 1 }), true);
      t += DT;
    }
    expect(t).toBeLessThan(STATS.topSpeed / STATS.brake + 0.3);
    expect(Math.abs(pc.state.speed)).toBeLessThan(0.1);
    expect(pc.state.braking).toBe(true);
  });

  it('reverses slowly when braking while stopped', () => {
    const z0 = pc.state.position.z;
    run(pc, 4, input({ brake: 1 }));
    expect(pc.state.speed).toBeLessThan(-3.5);
    expect(pc.state.speed).toBeGreaterThanOrEqual(-PLAYER_TUNING.REVERSE_MAX - 1e-6);
    expect(pc.state.position.z).toBeLessThan(z0 - 5);
  });

  it('coasts to a stop when controls are disabled', () => {
    run(pc, 5, input({ throttle: 1 }));
    run(pc, 8, input({ throttle: 1, nitro: true }), false);
    expect(Math.abs(pc.state.speed)).toBeLessThan(0.05);
    expect(pc.state.nitroActive).toBe(false);
  });

  it('steering right decreases heading and moves to +lateral', () => {
    run(pc, 1.5, input({ throttle: 1 }));
    const lat0 = pc.state.lateral;
    run(pc, 0.5, input({ throttle: 1, steer: 1 }));
    expect(pc.state.heading).toBeLessThan(-0.3);
    expect(pc.state.lateral).toBeGreaterThan(lat0 + 0.5);
    expect(pc.state.steer).toBeGreaterThan(0.9);
    expect(pc.state.lean).toBeGreaterThan(0.2); // leaning right
  });

  it('can make a 90° junction turn at ~13 m/s within a ~10-15 m radius', () => {
    place(pc, 6, 0, 0, 13); // start on the left so the right turn has room
    let t = 0;
    while (pc.state.heading > -Math.PI / 2 && t < 5) {
      pc.update(DT, input({ throttle: 0.4, steer: 1 }), true);
      t += DT;
    }
    // forward travel needed to complete the quarter turn ≈ radius
    expect(pc.state.heading).toBeLessThanOrEqual(-Math.PI / 2);
    expect(pc.state.position.z).toBeLessThan(15);
    expect(pc.state.speed).toBeGreaterThan(9);
  });

  it('handbrake turns much sharper and scrubs speed', () => {
    place(pc, 0, 0, 0, 18);
    run(pc, 0.6, input({ steer: 1, throttle: 1 }));
    const normalYaw = -pc.state.heading;
    const normalSpeed = pc.state.speed;
    pc.reset(10);
    place(pc, 0, 0, 0, 18);
    run(pc, 0.6, input({ steer: 1, throttle: 1, handbrake: true }));
    expect(-pc.state.heading).toBeGreaterThan(normalYaw * 1.3);
    expect(pc.state.speed).toBeLessThan(normalSpeed);
    // drifting: velocity direction lags behind the heading
    const v = pc.state.velocity;
    const velHeading = Math.atan2(v.x, v.z);
    expect(velHeading).toBeGreaterThan(pc.state.heading + 0.1);
  });

  it('wall contact keeps the bike inside and slides along the wall', () => {
    place(pc, -4, 0, -0.3, 18); // heading slightly right (toward the -X wall)
    let maxOut = 0;
    run(pc, 2.5, input({ throttle: 1 }), true, () => {
      maxOut = Math.max(maxOut, Math.abs(pc.state.position.x));
    });
    expect(maxOut).toBeLessThanOrEqual(HALF - PLAYER_TUNING.RADIUS + 1e-6);
    expect(pc.state.crashed).toBe(false);
    expect(pc.state.position.z).toBeGreaterThan(25);
    expect(pc.state.speed).toBeGreaterThan(10);
    expect(pc.state.lateral).toBeGreaterThan(6); // hugging the right wall
  });

  it('head-on wall crash → crash, respawn after 1.5 s, then 2 s invulnerability', () => {
    let respawnD: number | null = null;
    pc.onRespawn = (d) => (respawnD = d);
    place(pc, -3, 100, -Math.PI / 2, 22); // straight at the right wall
    run(pc, 0.3, input({ throttle: 1 }));
    expect(pc.state.crashed).toBe(true);
    expect(count('crash')).toBe(1);
    expect(view.crashes.length).toBe(1);
    expect(view.crashes[0].x).toBeLessThan(-0.9); // travel direction at impact
    expect(Math.abs(pc.state.position.x)).toBeLessThanOrEqual(HALF);

    // input is ignored while crashed; velocity decays
    run(pc, 1.0, input({ throttle: 1, steer: 1 }));
    expect(pc.state.crashed).toBe(true);
    expect(Math.hypot(pc.state.velocity.x, pc.state.velocity.z)).toBeLessThan(5);
    expect(respawnD).toBeNull();

    run(pc, 0.5, input());
    expect(pc.state.crashed).toBe(false);
    expect(respawnD).not.toBeNull();
    expect(Math.abs(respawnD! - 100)).toBeLessThan(1); // where the crash happened
    expect(pc.state.routeDistance).toBeGreaterThan(respawnD!); // already riding on
    expect(pc.state.invulnerable).toBe(true);
    expect(view.blink).toBe(true);
    expect(view.resets).toBeGreaterThanOrEqual(2); // reset() + respawn
    expect(pc.state.heading).toBeCloseTo(0);
    expect(Math.abs(pc.state.lateral)).toBeLessThanOrEqual(HALF - PLAYER_TUNING.RESPAWN_EDGE_MARGIN + 1e-6);
    expect(pc.state.speed).toBeGreaterThan(STATS.topSpeed * 0.3);

    // invulnerable: crashes are ignored
    pc.crash(new THREE.Vector3(1, 0, 0));
    expect(pc.state.crashed).toBe(false);
    expect(count('crash')).toBe(1);

    run(pc, 2.1, input({ throttle: 1 }));
    expect(pc.state.invulnerable).toBe(false);
    expect(view.blink).toBe(false);
    pc.crash(new THREE.Vector3(0, 0, -1));
    expect(pc.state.crashed).toBe(true);
  });

  it('nitro raises speed beyond top speed and drains the tank', () => {
    run(pc, 20, input({ throttle: 1 }));
    const nitro0 = pc.state.nitro;
    run(pc, 1, input({ throttle: 1, nitro: true }));
    expect(pc.state.nitroActive).toBe(true);
    expect(count('nitroStart')).toBe(1);
    expect(pc.state.speed).toBeGreaterThan(STATS.topSpeed + 3);
    expect(pc.state.nitro).toBeCloseTo(nitro0 - 1 / STATS.nitroCapacity, 2);
    expect(view.last?.nitro).toBe(true);

    run(pc, 4, input({ throttle: 1, nitro: true }));
    expect(pc.state.nitro).toBeLessThan(0.05);
    expect(pc.state.nitroActive).toBe(false);
    expect(pc.state.speed).toBeLessThanOrEqual(STATS.topSpeed * STATS.nitroBoost + 1e-6);
    expect(count('nitroStart')).toBe(1); // no flicker restarts at an empty tank

    run(pc, 6, input({ throttle: 1 }));
    expect(pc.state.speed).toBeLessThan(STATS.topSpeed + 0.5);
    expect(pc.state.nitro).toBeGreaterThan(0.05); // slow regen

    pc.addNitro(0.5);
    expect(pc.state.nitro).toBeGreaterThan(0.55);
  });

  it('launch → airborne → lands with a land event', () => {
    place(pc, 0, 0, 0, 15);
    pc.launch(8);
    expect(count('jump')).toBe(1);
    expect(pc.state.airborne).toBe(true);
    let maxY = 0;
    let t = 0;
    while (pc.state.airborne && t < 3) {
      pc.update(DT, input({ throttle: 1 }), true);
      maxY = Math.max(maxY, pc.state.position.y);
      t += DT;
    }
    expect(pc.state.airborne).toBe(false);
    expect(maxY).toBeGreaterThan(1.2);
    expect(pc.state.position.y).toBe(0);
    const land = log.find((e) => e.type === 'land');
    expect(land).toBeDefined();
    if (land?.type === 'land') expect(land.airtime).toBeCloseTo((2 * 8) / PLAYER_TUNING.GRAVITY, 1);
    expect(pc.state.speed).toBeGreaterThan(13); // horizontal speed kept
  });

  it('bump hops and slows, slip/slowDown/bounce apply', () => {
    place(pc, 0, 0, 0, 20);
    pc.bump(1);
    expect(count('bump')).toBe(1);
    expect(pc.state.airborne).toBe(true);
    expect(Math.hypot(pc.state.velocity.x, pc.state.velocity.z)).toBeCloseTo(15);
    run(pc, 0.5, input());
    expect(pc.state.airborne).toBe(false);
    expect(count('land')).toBe(0); // small hops are not "big air"

    pc.slowDown(0.5);
    expect(Math.abs(pc.state.speed)).toBeLessThan(8);

    pc.slip(1);
    pc.slip(1);
    expect(count('slip')).toBe(1);

    place(pc, 0, 0, 0, 20);
    pc.bounce(new THREE.Vector3(0, 0, -1), 0.5);
    expect(count('bounce')).toBe(1);
    expect(pc.state.velocity.z).toBeLessThan(0); // pushed back out
    expect(pc.state.position.z).toBeLessThan(0);
  });

  it('horn emits an event and is passed to the view', () => {
    pc.update(DT, input({ hornPressed: true }), true);
    expect(count('horn')).toBe(1);
    expect(view.last?.horn).toBe(true);
    run(pc, 1, input());
    expect(view.last?.horn).toBe(false);
  });

  it('is stable under large / variable dt', () => {
    for (let i = 0; i < 400; i++) {
      pc.update(i % 7 === 0 ? 0.2 : 0.004 + (i % 5) * 0.008, input({ throttle: 1, steer: Math.sin(i * 0.05) }), true);
      const p = pc.state.position;
      expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(HALF);
    }
    expect(pc.state.speed).toBeLessThanOrEqual(STATS.topSpeed + 1e-6);
  });
});
