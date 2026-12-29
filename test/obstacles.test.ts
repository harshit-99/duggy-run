import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ConstrainResult,
  DogState,
  GameEvent,
  IBikeView,
  IPlayerController,
  ITrack,
  JunctionInfo,
  ObstacleInfo,
  PlayerState,
  RouteProjection,
  RouteSample,
} from '../src/core/contracts';
import { events } from '../src/core/events';
import { ROAD } from '../src/core/sizes';
import { getLevelConfig } from '../src/game/levels';
import { capsuleVsObb, makeContact } from '../src/sim/obstacles/collision';
import { ObstacleManager } from '../src/sim/obstacles/ObstacleManager';
import { OBS_TUNING } from '../src/sim/obstacles/tuning';

vi.mock('../src/render/entities', async () => {
  const THREE = await import('three');
  return {
    createObstacleModel: (kind: string, variant?: number) => {
      const g = new THREE.Group();
      g.userData.kind = kind;
      g.userData.variant = variant;
      g.userData.updates = 0;
      g.userData.update = () => {
        g.userData.updates++;
      };
      return g;
    },
    createPickupModel: (kind: string) => {
      const g = new THREE.Group();
      g.userData.kind = kind;
      return g;
    },
  };
});

/**
 * Mock route. 'straight': along +Z (right = -X). 'arc': constant left bend of radius R.
 * Junction areas are ±7 m around each junction centre.
 */
class MockTrack implements ITrack {
  generatedDistance = 1e6;
  junctions: JunctionInfo[] = [];
  constructor(
    private readonly shape: 'straight' | 'arc' = 'straight',
    private readonly R = 80,
  ) {}
  update(): void {}
  sample(d: number, out?: RouteSample): RouteSample {
    const s: RouteSample = out ?? {
      distance: 0,
      position: new THREE.Vector3(),
      forward: new THREE.Vector3(),
      right: new THREE.Vector3(),
      heading: 0,
      halfWidth: 7,
      curvature: 0,
      inJunction: false,
    };
    const h = this.shape === 'arc' ? d / this.R : 0;
    s.distance = d;
    if (this.shape === 'arc') s.position.set(this.R * (1 - Math.cos(h)), 0, this.R * Math.sin(h));
    else s.position.set(0, 0, d);
    s.heading = h;
    s.forward.set(Math.sin(h), 0, Math.cos(h));
    s.right.set(-Math.cos(h), 0, Math.sin(h));
    s.halfWidth = ROAD.halfWidth;
    s.curvature = this.shape === 'arc' ? -1 / this.R : 0;
    s.inJunction = this.junctions.some((j) => Math.abs(j.distance - d) < 7);
    return s;
  }
  project(pos: THREE.Vector3): RouteProjection {
    return { distance: pos.z, lateral: -pos.x, sample: this.sample(pos.z) };
  }
  constrain(): ConstrainResult {
    return { hit: false, normal: new THREE.Vector3(), penetration: 0 };
  }
  isOnRoad(x: number): boolean {
    return Math.abs(x) <= ROAD.halfWidth;
  }
  getJunctions(from: number, to: number): JunctionInfo[] {
    return this.junctions.filter((j) => j.distance >= from && j.distance <= to);
  }
  getPolylines() {
    return [];
  }
}

const makePlayer = () => {
  const state: PlayerState = {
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
    nitro: 0,
    nitroActive: false,
  };
  const p = {
    state,
    view: {} as IBikeView,
    crash: vi.fn(),
    bounce: vi.fn(),
    slowDown: vi.fn(),
    slip: vi.fn(),
    bump: vi.fn(),
    launch: vi.fn(),
    addNitro: vi.fn(),
    setStats: vi.fn(),
    reset: vi.fn(),
    update: vi.fn(),
  };
  return p satisfies IPlayerController;
};
type MockPlayer = ReturnType<typeof makePlayer>;

/** Straight-track placement: lateral +x is to the LEFT (right = -X). */
const setPlayer = (p: MockPlayer, d: number, lateral: number, speed: number): void => {
  const s = p.state;
  s.routeDistance = d;
  s.lateral = lateral;
  s.position.set(-lateral, 0, d);
  s.heading = 0;
  s.speed = speed;
  s.velocity.set(0, 0, speed);
};

const makeDog = (d = -1000): DogState => ({
  position: new THREE.Vector3(0, 0, d),
  heading: 0,
  speed: 0,
  routeDistance: d,
  lateral: 0,
  mode: 'idle',
  stamina: 1,
});

const all = (m: ObstacleManager): readonly ObstacleInfo[] => m.query(-1e9, 1e9);

const visiblePickups = (m: ObstacleManager, kind: string) =>
  m.group.children.filter((o) => o.visible && o.userData.kind === kind);

describe('collision helpers', () => {
  it('capsule vs oriented box gives separation and outward normal', () => {
    const c = makeContact();
    // Box at origin facing +Z, 2 m wide, 1 m long. Capsule 1.5 m in front.
    capsuleVsObb(0, 2.45, 0, 1.55, 0.45, 0, 0, 0, 1, 0.5, c);
    expect(c.hit).toBe(false);
    expect(c.distance).toBeCloseTo(1.55 - 0.5 - 0.45, 6);
    expect(c.nz).toBeCloseTo(1, 6);
    // Overlapping from behind.
    capsuleVsObb(0, -0.3, 0, -1.2, 0.45, 0, 0, 0, 1, 0.5, c);
    expect(c.hit).toBe(true);
    expect(c.nz).toBeCloseTo(-1, 6);
    // Rotated box (90°): its length now spans X.
    capsuleVsObb(0.9, 0, 0.9, 0, 0.3, 0, 0, Math.PI / 2, 0.2, 1, c);
    expect(c.hit).toBe(true);
  });
});

describe('ObstacleManager', () => {
  let track: MockTrack;
  let mgr: ObstacleManager;
  let player: MockPlayer;
  let dog: DogState;
  let received: GameEvent[];
  let off: () => void;

  beforeEach(() => {
    track = new MockTrack();
    mgr = new ObstacleManager(track);
    player = makePlayer();
    dog = makeDog();
    received = [];
    off = events.on((e) => received.push(e));
  });
  afterEach(() => off());

  /** Generate content for a player sweeping from `from` to `to`, calling `each` after every step. */
  const sweep = (from: number, to: number, step: number, each?: () => void) => {
    for (let d = from; d <= to; d += step) {
      setPlayer(player, d, 0, 0);
      mgr.update(1e-4, player, dog, true);
      each?.();
    }
  };

  it('spawns nothing before d=90 or inside junction areas', () => {
    const J = [300, 520, 760, 1110];
    track.junctions = J.map((d, i) => ({ id: i, distance: d, position: new THREE.Vector3(0, 0, d), turn: 'left', exits: ['left', 'straight'] }));
    for (const lvl of [1, 8, 15]) {
      mgr.reset(getLevelConfig(lvl));
      let seen = 0;
      sweep(0, 1300, 20, () => {
        for (const o of all(mgr)) {
          seen++;
          expect(o.routeDistance).toBeGreaterThanOrEqual(90);
          for (const j of J) expect(Math.abs(o.routeDistance - j)).toBeGreaterThan(7 + OBS_TUNING.junctionMargin - 1);
        }
        for (const p of mgr.group.children) {
          if (!p.visible || (p.userData.kind !== 'coin' && p.userData.kind !== 'nitro')) continue;
          expect(p.position.z).toBeGreaterThanOrEqual(90);
          for (const j of J) expect(Math.abs(p.position.z - j)).toBeGreaterThan(7 + OBS_TUNING.junctionMargin - 1);
        }
      });
      expect(seen).toBeGreaterThan(100);
    }
  });

  it('never blocks all lanes (nor a whole traffic direction) and keeps rows 12 m apart', () => {
    for (const lvl of [1, 6, 12, 15, 25]) {
      mgr.reset({ ...getLevelConfig(lvl), seed: 777 + lvl });
      const seen = new Map<string, { kind: string; d: number; lat: number; r: number; solid: boolean }>();
      sweep(0, 4000, 10, () => {
        for (const o of all(mgr)) {
          if (o.routeSpeed !== 0 || o.kind === 'cow') continue; // moving traffic / wandering cows
          seen.set(`${o.kind}:${o.routeDistance.toFixed(2)}:${o.lateral.toFixed(2)}`, {
            kind: o.kind,
            d: o.routeDistance,
            lat: o.lateral,
            r: o.radius,
            solid: o.solid,
          });
        }
      });
      const items = [...seen.values()].sort((a, b) => a.d - b.d);
      expect(items.length).toBeGreaterThan(80);
      // Cluster into rows (objects within one pattern are < 9 m apart).
      const rows: (typeof items)[] = [];
      for (const it of items) {
        const last = rows[rows.length - 1];
        if (last && it.d - last[last.length - 1].d < 9) last.push(it);
        else rows.push([it]);
      }
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i][0].d - rows[i - 1][rows[i - 1].length - 1].d).toBeGreaterThanOrEqual(OBS_TUNING.minRowGap - 1e-6);
      }
      for (const row of rows) {
        const solids = row.filter((o) => o.solid);
        const blocked = ROAD.lanes.map((_, i) => {
          const lo = -ROAD.halfWidth + i * ROAD.laneWidth;
          const hi = lo + ROAD.laneWidth;
          return solids.some((o) => Math.min(hi, o.lat + o.r) - Math.max(lo, o.lat - o.r) > 0.25);
        });
        const idx = blocked.flatMap((b, i) => (b ? [i] : []));
        expect(idx.length).toBeLessThanOrEqual(2);
        if (idx.length === 2) expect(idx[1] - idx[0]).toBe(1);
        // Never close both lanes of one traffic direction (traffic would jam into a wall).
        expect(blocked[0] && blocked[1]).toBe(false);
        expect(blocked[2] && blocked[3]).toBe(false);
        // A free corridor of at least 2 m exists across the road.
        const spans = solids.map((o) => [o.lat - o.r, o.lat + o.r]).sort((a, b) => a[0] - b[0]);
        let cursor = -ROAD.halfWidth;
        let widest = 0;
        for (const [a, b] of spans) {
          widest = Math.max(widest, a - cursor);
          cursor = Math.max(cursor, b);
        }
        widest = Math.max(widest, ROAD.halfWidth - cursor);
        expect(widest).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('generates a reproducible layout per level seed and pools models', () => {
    const snapshot = () =>
      all(mgr)
        .filter((o) => o.routeSpeed === 0 && o.kind !== 'cow')
        .map((o) => `${o.kind}@${o.routeDistance.toFixed(2)}/${o.lateral.toFixed(2)}`)
        .sort()
        .join(',');
    mgr.reset(getLevelConfig(3));
    sweep(0, 200, 10);
    const a = snapshot();
    mgr.reset(getLevelConfig(3));
    sweep(0, 200, 10);
    expect(snapshot()).toBe(a);
    // Long run: the scene graph stays bounded thanks to pooling.
    mgr.reset(getLevelConfig(15));
    sweep(0, 3000, 10);
    const n = mgr.group.children.length;
    sweep(3000, 6000, 10);
    expect(mgr.group.children.length).toBeLessThan(n * 1.6 + 20);
    expect(mgr.group.children.length).toBeLessThan(700);
  });

  it('collects coins and nitro and emits events', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnPickup('coin', 150, -1.75);
    mgr.spawnPickup('nitro', 170, 1.75);
    expect(mgr.pickupCount).toBe(2);
    setPlayer(player, 149.5, -1.75, 20);
    mgr.update(1 / 60, player, dog, false);
    expect(received).toContainEqual({ type: 'coin', value: 1 });
    expect(mgr.pickupCount).toBe(1);
    // Not collected twice.
    mgr.update(1 / 60, player, dog, false);
    expect(received.filter((e) => e.type === 'coin')).toHaveLength(1);
    // Far away laterally: not collected.
    setPlayer(player, 170, -1.75, 20);
    mgr.update(1 / 60, player, dog, false);
    expect(received.some((e) => e.type === 'nitroPickup')).toBe(false);
    setPlayer(player, 170.5, 1.2, 20);
    mgr.update(1 / 60, player, dog, false);
    expect(received).toContainEqual({ type: 'nitroPickup' });
    expect(player.addNitro).toHaveBeenCalledWith(OBS_TUNING.nitroAmount);
    // Collected pickups disappear after the pop animation.
    for (let i = 0; i < 30; i++) mgr.update(1 / 60, player, dog, false);
    expect(visiblePickups(mgr, 'coin')).toHaveLength(0);
  });

  it('collects coins in the air only when close in 3D', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnPickup('coin', 150, 0, 4);
    setPlayer(player, 150, 0, 20);
    player.state.airborne = true;
    player.state.position.y = 0.5; // too low under a high coin
    mgr.update(1 / 60, player, dog, false);
    expect(received.some((e) => e.type === 'coin')).toBe(false);
    player.state.position.y = 3;
    mgr.update(1 / 60, player, dog, false);
    expect(received.some((e) => e.type === 'coin')).toBe(true);
  });

  it('collects generated coin lines when riding through them', () => {
    mgr.reset({ ...getLevelConfig(1), coinDensity: 20 });
    sweep(0, 0, 1);
    const coin = visiblePickups(mgr, 'coin')[0];
    expect(coin).toBeDefined();
    setPlayer(player, coin.position.z, -coin.position.x, 15);
    mgr.update(1 / 60, player, dog, false);
    expect(received.filter((e) => e.type === 'coin').length).toBeGreaterThanOrEqual(1);
  });

  it('crashes the player when hitting a solid obstacle at speed', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnObstacle('barrier', 150, 0);
    setPlayer(player, 149.2, 0, 20);
    mgr.update(1 / 60, player, dog, false);
    expect(player.crash).toHaveBeenCalledTimes(1);
    const n = player.crash.mock.calls[0][0] as THREE.Vector3;
    expect(n.z).toBeCloseTo(-1, 5);
    expect(player.bounce).not.toHaveBeenCalled();
  });

  it('bounces the player at low speed and from glancing side contact', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnObstacle('barrier', 150, 0);
    setPlayer(player, 149.2, 0, 5);
    mgr.update(1 / 60, player, dog, false);
    expect(player.crash).not.toHaveBeenCalled();
    expect(player.bounce).toHaveBeenCalledTimes(1);
    expect(player.bounce.mock.calls[0][1]).toBe(OBS_TUNING.bounceSpeedLoss);
    // Cooldown: no bounce spam on consecutive frames.
    mgr.update(1 / 60, player, dog, false);
    expect(player.bounce).toHaveBeenCalledTimes(1);
  });

  it('crashes into oncoming traffic using relative speed', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnVehicle('car', 155, 1.75, 10);
    // Player slow (6 m/s) but the car is coming at 10 m/s: closing 16 m/s.
    setPlayer(player, 152, 1.75, 6);
    for (let i = 0; i < 30 && !player.crash.mock.calls.length; i++) {
      player.state.routeDistance += 6 / 60;
      player.state.position.z = player.state.routeDistance;
      mgr.update(1 / 60, player, dog, false);
    }
    expect(player.crash).toHaveBeenCalled();
  });

  it('lets an invulnerable player pass through and skips obstacles below an airborne player', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnObstacle('barrier', 150, 0);
    setPlayer(player, 149.2, 0, 20);
    player.state.invulnerable = true;
    mgr.update(1 / 60, player, dog, false);
    expect(player.crash).not.toHaveBeenCalled();
    expect(player.bounce).not.toHaveBeenCalled();
    player.state.invulnerable = false;
    player.state.airborne = true;
    player.state.position.y = 1.5;
    mgr.update(1 / 60, player, dog, false);
    expect(player.crash).not.toHaveBeenCalled();
  });

  it('knocks cones flying, slows the player and removes them from queries', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnObstacle('cone', 150, 0);
    mgr.spawnObstacle('trashBin', 170, 0);
    setPlayer(player, 149.5, 0, 20);
    mgr.update(1 / 60, player, dog, false);
    expect(player.slowDown).toHaveBeenCalledWith(OBS_TUNING.coneSlowDown);
    expect(received).toContainEqual({ type: 'coneHit' });
    expect(player.crash).not.toHaveBeenCalled();
    expect(mgr.query(140, 160)).toHaveLength(0);
    const cone = mgr.group.children.find((o) => o.visible && o.userData.kind === 'cone')!;
    for (let i = 0; i < 10; i++) mgr.update(1 / 60, player, dog, false);
    expect(cone.position.y).toBeGreaterThan(0.2);
    setPlayer(player, 169.6, 0, 20);
    mgr.update(1 / 60, player, dog, false);
    expect(player.slowDown).toHaveBeenCalledWith(OBS_TUNING.knockSlowDown);
    // Debris is removed after its lifetime.
    for (let i = 0; i < 60 * 3.2; i++) mgr.update(1 / 60, player, dog, false);
    expect(mgr.group.children.filter((o) => o.visible && o.userData.kind === 'cone')).toHaveLength(0);
  });

  it('applies puddle / pothole / speed breaker / ramp effects', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnObstacle('puddle', 150, 0);
    mgr.spawnObstacle('pothole', 200, 0);
    mgr.spawnObstacle('speedBreaker', 250, 3.5);
    mgr.spawnObstacle('ramp', 300, 0);
    for (let d = 145; d < 156; d += 0.3) {
      setPlayer(player, d, 0, 20);
      mgr.update(1 / 60, player, dog, false);
    }
    expect(player.slip).toHaveBeenCalledTimes(1);
    expect(player.slip).toHaveBeenCalledWith(OBS_TUNING.puddleSlip);
    for (let d = 197; d < 203; d += 0.3) {
      setPlayer(player, d, 0, 20);
      mgr.update(1 / 60, player, dog, false);
    }
    expect(player.bump).toHaveBeenCalledTimes(1);
    expect(player.bump).toHaveBeenLastCalledWith(OBS_TUNING.potholeBump);
    // Slow over a speed breaker: nothing. Fast: bump.
    for (let d = 248; d < 252; d += 0.2) {
      setPlayer(player, d, 2, 8);
      mgr.update(1 / 60, player, dog, false);
    }
    expect(player.bump).toHaveBeenCalledTimes(1);
    mgr.spawnObstacle('speedBreaker', 260, 3.5);
    for (let d = 258; d < 262; d += 0.3) {
      setPlayer(player, d, 2, 20);
      mgr.update(1 / 60, player, dog, false);
    }
    expect(player.bump).toHaveBeenCalledTimes(2);
    expect(player.bump).toHaveBeenLastCalledWith(OBS_TUNING.speedBreakerBump);
    // Ramp: launched once.
    for (let d = 296; d < 303; d += 0.3) {
      setPlayer(player, d, 0, 20);
      mgr.update(1 / 60, player, dog, false);
    }
    expect(player.launch).toHaveBeenCalledTimes(1);
    expect(player.launch).toHaveBeenCalledWith(OBS_TUNING.rampBaseLaunch + 20 * OBS_TUNING.rampSpeedLaunch);
    expect(player.crash).not.toHaveBeenCalled();
  });

  it('does not launch from a ramp approached sideways', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnObstacle('ramp', 300, 0);
    setPlayer(player, 300, 3, 10);
    player.state.heading = -Math.PI / 2; // riding toward -X = toward negative lateral... crossing the road
    player.state.velocity.set(-10, 0, 0);
    for (let i = 0; i < 40; i++) {
      player.state.position.x += 10 / 60;
      player.state.lateral = -player.state.position.x;
      mgr.update(1 / 60, player, dog, false);
    }
    expect(player.launch).not.toHaveBeenCalled();
  });

  it('clearAround removes obstacles and traffic but keeps coins', () => {
    mgr.reset(getLevelConfig(1));
    mgr.spawnObstacle('barrier', 150, 0);
    mgr.spawnObstacle('cow', 160, 3);
    mgr.spawnVehicle('car', 165, -1.75, 10);
    mgr.spawnObstacle('barrier', 300, 0);
    mgr.spawnPickup('coin', 155, 0);
    mgr.clearAround(155, 20);
    const left = all(mgr);
    expect(left).toHaveLength(1);
    expect(left[0].routeDistance).toBe(300);
    expect(mgr.pickupCount).toBe(1);
    expect(mgr.group.children.filter((o) => o.visible && o.userData.kind === 'barrier')).toHaveLength(1);
  });

  it('moves traffic along a curved route, same-direction and oncoming', () => {
    track = new MockTrack('arc', 80);
    mgr = new ObstacleManager(track);
    mgr.reset(getLevelConfig(1));
    const same = mgr.spawnVehicle('car', 150, -1.75, 10);
    const onc = mgr.spawnVehicle('bus', 250, 5.25, 12);
    setPlayer(player, 100, 0, 0);
    player.state.position.set(0, 0, 0); // far away in world space
    dog.routeDistance = -1000;
    for (let i = 0; i < 60; i++) mgr.update(1 / 60, player, dog, false);
    expect(same.routeDistance).toBeCloseTo(160, 0);
    expect(onc.routeDistance).toBeCloseTo(238, 0);
    expect(same.routeSpeed).toBeCloseTo(10, 3);
    expect(onc.routeSpeed).toBeCloseTo(-12, 3);
    for (const [info, lat, flip] of [
      [same, -1.75, 0],
      [onc, 5.25, Math.PI],
    ] as const) {
      const s = track.sample(info.routeDistance);
      const expected = s.position.clone().addScaledVector(s.right, lat);
      expect(info.position.distanceTo(expected)).toBeLessThan(1e-6);
      const obj = mgr.group.children.find((o) => o.visible && o.position.distanceTo(expected) < 1e-6)!;
      expect(obj).toBeDefined();
      const dh = Math.atan2(Math.sin(obj.rotation.y - (s.heading + flip)), Math.cos(obj.rotation.y - (s.heading + flip)));
      expect(Math.abs(dh)).toBeLessThan(1e-6);
      // Animated models get their per-frame update.
      expect(obj.userData.updates).toBeGreaterThan(50);
    }
  });

  it('keeps distance behind a stopped vehicle and brakes for the dog', () => {
    mgr.reset(getLevelConfig(1));
    // Block the other same-direction lane so no overtaking is possible.
    mgr.spawnObstacle('barrier', 215, -5.25);
    const stopped = mgr.spawnVehicle('car', 230, -1.75, 0);
    const follower = mgr.spawnVehicle('car', 180, -1.75, 12);
    setPlayer(player, 150, 3, 0);
    for (let i = 0; i < 60 * 12; i++) mgr.update(1 / 60, player, dog, false);
    const gap = stopped.routeDistance - follower.routeDistance - 4.2;
    expect(follower.lateral).toBeCloseTo(-1.75, 3);
    expect(gap).toBeGreaterThanOrEqual(OBS_TUNING.followGap - 0.5);
    expect(gap).toBeLessThan(OBS_TUNING.followGap + 6);
    expect(follower.routeSpeed).toBeLessThan(0.5);

    // Oncoming car boxed in (other lane blocked) stops for the dog standing in its lane.
    mgr.reset(getLevelConfig(1));
    mgr.spawnObstacle('barrier', 168, 5.25);
    const car = mgr.spawnVehicle('car', 200, 1.75, 12);
    dog.routeDistance = 160;
    dog.lateral = 1.75;
    for (let i = 0; i < 60 * 6; i++) mgr.update(1 / 60, player, dog, false);
    expect(car.lateral).toBeCloseTo(1.75, 3);
    expect(car.routeDistance - 2.1).toBeGreaterThan(dog.routeDistance + 0.5);
    expect(car.routeSpeed).toBeCloseTo(0, 1);

    // With a free lane it swerves around the dog instead, never touching it.
    mgr.reset(getLevelConfig(1));
    const car2 = mgr.spawnVehicle('car', 200, 1.75, 12);
    for (let i = 0; i < 60 * 8; i++) {
      mgr.update(1 / 60, player, dog, false);
      if (Math.abs(car2.routeDistance - dog.routeDistance) < 2.1 + 0.5) {
        expect(Math.abs(car2.lateral - dog.lateral)).toBeGreaterThan(0.9 + 0.4);
      }
    }
    expect(car2.routeDistance).toBeLessThan(dog.routeDistance - 3);
  });

  it('emits a near miss once when passing close to a vehicle at speed', () => {
    mgr.reset(getLevelConfig(1));
    const car = mgr.spawnVehicle('car', 160, -5.25, 8);
    dog.routeDistance = -1000;
    let d = 140;
    for (let i = 0; i < 120; i++) {
      d += 25 / 60;
      setPlayer(player, d, -3.5, 25);
      mgr.update(1 / 60, player, dog, false);
    }
    expect(car.routeDistance).toBeLessThan(d);
    expect(player.crash).not.toHaveBeenCalled();
    expect(received.filter((e) => e.type === 'nearMiss')).toHaveLength(1);

    // Too slow → no near miss.
    received.length = 0;
    mgr.reset(getLevelConfig(1));
    mgr.spawnVehicle('car', 160, -5.25, 2);
    d = 140;
    for (let i = 0; i < 300; i++) {
      d += 10 / 60;
      setPlayer(player, d, -3.5, 10);
      mgr.update(1 / 60, player, dog, false);
    }
    expect(received.filter((e) => e.type === 'nearMiss')).toHaveLength(0);
  });

  it('walking cows cross the road facing their walking direction', () => {
    mgr.reset(getLevelConfig(1));
    const cow = mgr.spawnWalkingCow(200, -4, 1);
    setPlayer(player, 150, 0, 0);
    const lat0 = cow.lateral;
    for (let i = 0; i < 60 * 3; i++) mgr.update(1 / 60, player, dog, false);
    expect(cow.lateral).toBeGreaterThan(lat0 + 2);
    expect(cow.lateral - lat0).toBeLessThan(3.2);
    const obj = mgr.group.children.find((o) => o.visible && o.userData.kind === 'cow')!;
    // Walking toward +lateral (right = -X) → facing heading -π/2.
    expect(Math.abs(obj.rotation.y + Math.PI / 2)).toBeLessThan(0.1);
    expect(cow.solid).toBe(true);
    // A cow hit at speed crashes the player.
    setPlayer(player, 200 - 1.2, cow.lateral, 18);
    mgr.update(1 / 60, player, dog, false);
    expect(player.crash).toHaveBeenCalled();
  });

  it('spawnEnabled=false spawns nothing but keeps traffic moving', () => {
    mgr.reset(getLevelConfig(10));
    setPlayer(player, 0, 0, 0);
    mgr.update(1 / 60, player, dog, false);
    expect(all(mgr)).toHaveLength(0);
    mgr.update(1e-4, player, dog, true);
    const traffic = all(mgr).filter((o) => o.routeSpeed !== 0);
    expect(traffic.length).toBeGreaterThan(0);
    const before = traffic.map((o) => o.routeDistance);
    const count = all(mgr).length;
    setPlayer(player, 40, 0, 0);
    mgr.update(0.5, player, dog, false);
    expect(all(mgr).length).toBeLessThanOrEqual(count);
    expect(traffic.some((o, i) => o.routeDistance !== before[i])).toBe(true);
  });
});
