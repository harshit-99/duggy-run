import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ConstrainResult,
  GameEvent,
  IDogView,
  IObstacleQuery,
  ITrack,
  JunctionInfo,
  LevelConfig,
  ObstacleInfo,
  PlayerState,
  RouteProjection,
  RouteSample,
} from '../src/core/contracts';
import { events } from '../src/core/events';
import { getLevelConfig } from '../src/game/levels';
import { DogController } from '../src/sim/dog/DogController';
import { DOG_TUNING } from '../src/sim/dog/tuning';

/** Straight road along +Z: right = (-1, 0, 0), heading 0. Junction areas are ±7 m. */
class StraightTrack implements ITrack {
  generatedDistance = 1e6;
  junctions: JunctionInfo[] = [];
  halfWidth = 7;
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
    s.distance = d;
    s.position.set(0, 0, d);
    s.forward.set(0, 0, 1);
    s.right.set(-1, 0, 0);
    s.heading = 0;
    s.halfWidth = this.halfWidth;
    s.curvature = 0;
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
    return Math.abs(x) <= this.halfWidth;
  }
  getJunctions(from: number, to: number): JunctionInfo[] {
    return this.junctions.filter((j) => j.distance >= from && j.distance <= to);
  }
  getPolylines() {
    return [];
  }
}

class ListQuery implements IObstacleQuery {
  items: ObstacleInfo[] = [];
  query(from: number, to: number): readonly ObstacleInfo[] {
    return this.items.filter((o) => o.routeDistance >= from && o.routeDistance <= to);
  }
}

const makeView = () => {
  const view = { root: new THREE.Group(), update: vi.fn(), bark: vi.fn() };
  return view as typeof view & IDogView;
};

const makePlayer = (d: number, lateral = 0): PlayerState => ({
  position: new THREE.Vector3(-lateral, 0, d),
  heading: 0,
  velocity: new THREE.Vector3(),
  speed: 0,
  routeDistance: d,
  lateral,
  steer: 0,
  lean: 0,
  throttle: 0,
  braking: false,
  airborne: false,
  crashed: false,
  invulnerable: false,
  nitro: 0,
  nitroActive: false,
});

const setPlayer = (p: PlayerState, d: number, lateral = 0): void => {
  p.routeDistance = d;
  p.lateral = lateral;
  p.position.set(-lateral, 0, d);
};

const obstacle = (kind: ObstacleInfo['kind'], d: number, lateral: number, radius: number, solid: boolean): ObstacleInfo => ({
  kind,
  position: new THREE.Vector3(-lateral, 0, d),
  radius,
  routeDistance: d,
  lateral,
  solid,
  routeSpeed: 0,
});

const DT = 1 / 60;

describe('DogController', () => {
  let track: StraightTrack;
  let view: ReturnType<typeof makeView>;
  let dog: DogController;
  let received: GameEvent[];
  let off: () => void;

  const setup = (level: LevelConfig, d = 100, lateral = 0) => {
    dog.setLevel(level);
    dog.reset(d, lateral);
    dog.startChase();
  };

  beforeEach(() => {
    track = new StraightTrack();
    view = makeView();
    dog = new DogController(track, view);
    received = [];
    off = events.on((e) => received.push(e));
  });

  afterEach(() => off());

  it('stays on the road and places the view on the route', () => {
    setup(getLevelConfig(15));
    const q = new ListQuery();
    for (let d = 140; d < 1500; d += 35) q.items.push(obstacle('barrier', d, ((d * 7) % 11) - 5.5, 1.3, true));
    const player = makePlayer(80);
    for (let i = 0; i < 60 * 40; i++) {
      const t = i * DT;
      if (i === 60 * 20) track.halfWidth = 5;
      setPlayer(player, dog.state.routeDistance - (12 + 10 * Math.sin(t * 0.7)), 3 * Math.sin(t));
      dog.update(DT, player, q);
      const st = dog.state;
      expect(Math.abs(st.lateral)).toBeLessThanOrEqual(track.halfWidth - 1 + 1e-9);
      expect(st.position.x).toBeCloseTo(-st.lateral, 6);
      expect(st.position.z).toBeCloseTo(st.routeDistance, 6);
      expect(view.root.position.distanceTo(st.position)).toBeLessThan(1e-9);
      expect(view.root.rotation.y).toBe(st.heading);
    }
    expect(view.update).toHaveBeenCalled();
    expect(dog.state.routeDistance).toBeGreaterThan(400);
  });

  it('sprints while the biker keeps the pressure on, tires, then recovers part of his energy', () => {
    const level = { ...getLevelConfig(1), dogStamina: 3, dogTiredTime: 2 };
    setup(level);
    const q = new ListQuery();
    const player = makePlayer(90);
    const modes: { t: number; mode: string; speed: number }[] = [];
    for (let i = 0; i < 60 * 7; i++) {
      setPlayer(player, dog.state.routeDistance - 10);
      dog.update(DT, player, q);
      modes.push({ t: (i + 1) * DT, mode: dog.state.mode, speed: dog.state.speed });
    }
    const firstSprint = modes.find((m) => m.mode === 'sprint');
    const firstTired = modes.find((m) => m.mode === 'tired');
    expect(firstSprint).toBeDefined();
    expect(firstSprint!.t).toBeLessThan(0.6);
    expect(firstTired).toBeDefined();
    expect(firstTired!.t).toBeGreaterThan(3);
    expect(firstTired!.t).toBeLessThan(3.8);
    // Sprint speed is reached while sprinting.
    expect(Math.max(...modes.filter((m) => m.mode === 'sprint').map((m) => m.speed))).toBeGreaterThan(level.dogCruiseSpeed + 1);
    // Tired: slow (≈55 % of cruise) for dogTiredTime seconds.
    const start = modes.indexOf(firstTired!);
    const end = modes.findIndex((m, i) => i > start && m.mode !== 'tired');
    const tired = modes.slice(start, end);
    expect(tired.length * DT).toBeGreaterThan(1.8);
    expect(tired.length * DT).toBeLessThan(2.2);
    expect(tired[tired.length - 1].speed).toBeLessThan(level.dogCruiseSpeed * 0.6);
    // Then he sprints again on partial energy and tires sooner the second time.
    const after = modes.filter((m) => m.t > firstTired!.t + 2.1);
    expect(after.some((m) => m.mode === 'sprint')).toBe(true);
    const secondTired = after.find((m) => m.mode === 'tired');
    expect(secondTired).toBeDefined();
    expect(secondTired!.t - (firstTired!.t + 2)).toBeLessThan(1.8);
    expect(received.filter((e) => e.type === 'dogTired')).toHaveLength(2);
  });

  it('runs at cruise speed when the biker is far and slows when very far (rubber band)', () => {
    const level = getLevelConfig(1);
    setup(level);
    const q = new ListQuery();
    const player = makePlayer(0);
    for (let i = 0; i < 60 * 4; i++) {
      setPlayer(player, dog.state.routeDistance - 40);
      dog.update(DT, player, q);
    }
    expect(dog.state.mode).toBe('run');
    expect(dog.state.speed).toBeCloseTo(level.dogCruiseSpeed, 1);
    for (let i = 0; i < 60 * 4; i++) {
      setPlayer(player, dog.state.routeDistance - level.escapeGap * 0.95);
      dog.update(DT, player, q);
    }
    expect(dog.state.speed).toBeLessThan(level.dogCruiseSpeed * 0.85);
    expect(dog.state.speed).toBeGreaterThanOrEqual(level.dogCruiseSpeed * DOG_TUNING.rubberBandMin - 1e-6);
  });

  for (const turn of ['left', 'right'] as const) {
    it(`telegraphs a ${turn} turn by drifting to that side and emitting dogTurn once`, () => {
      for (const seedLevel of [1, 5, 9, 15]) {
        received.length = 0;
        track.junctions = [{ id: seedLevel, distance: 300, position: new THREE.Vector3(0, 0, 300), turn, exits: [turn, 'straight'] }];
        setup(getLevelConfig(seedLevel), 150, turn === 'left' ? 4 : -4);
        const q = new ListQuery();
        const player = makePlayer(100);
        let checked = 0;
        while (dog.state.routeDistance < 300) {
          setPlayer(player, dog.state.routeDistance - 35);
          dog.update(DT, player, q);
          const d = dog.state.routeDistance;
          if (d > 293 && d < 300) {
            checked++;
            if (turn === 'left') expect(dog.state.lateral).toBeLessThan(-1);
            else expect(dog.state.lateral).toBeGreaterThan(1);
          }
        }
        expect(checked).toBeGreaterThan(0);
        const turns = received.filter((e) => e.type === 'dogTurn');
        expect(turns).toEqual([{ type: 'dogTurn', dir: turn }]);
      }
    });
  }

  it('does not emit dogTurn for straight junctions and slows down at junctions', () => {
    const level = getLevelConfig(1);
    track.junctions = [{ id: 7, distance: 300, position: new THREE.Vector3(0, 0, 300), turn: 'straight', exits: ['straight', 'left'] }];
    setup(level, 200);
    const q = new ListQuery();
    const player = makePlayer(150);
    let minSpeedNearJunction = Infinity;
    while (dog.state.routeDistance < 320) {
      setPlayer(player, dog.state.routeDistance - 40);
      dog.update(DT, player, q);
      if (Math.abs(dog.state.routeDistance - 300) < 5) minSpeedNearJunction = Math.min(minSpeedNearJunction, dog.state.speed);
    }
    expect(received.some((e) => e.type === 'dogTurn')).toBe(false);
    expect(minSpeedNearJunction).toBeLessThan(level.dogCruiseSpeed * 0.8);
  });

  it('avoids a solid obstacle placed in its lane', () => {
    for (const lvl of [1, 4, 8, 12, 15]) {
      for (const gap of [10, 40]) {
        setup(getLevelConfig(lvl), 100);
        const q = new ListQuery();
        const barrier = obstacle('barrier', 200, 0, 1.3, true);
        q.items.push(barrier);
        const player = makePlayer(50);
        let placed = false;
        let minClear = Infinity;
        let samples = 0;
        let leaps = 0;
        while (dog.state.routeDistance < 215) {
          if (!placed && dog.state.routeDistance > 172) {
            // Drop the barrier right into the dog's current lane.
            placed = true;
            barrier.lateral = dog.state.lateral;
            barrier.position.set(-barrier.lateral, 0, 200);
          }
          setPlayer(player, dog.state.routeDistance - gap);
          dog.update(DT, player, q);
          const st = dog.state;
          if (Math.abs(st.routeDistance - 200) < 0.25 + DOG_TUNING.dogRadius) {
            if (dog.jumping) {
              leaps++;
              continue;
            }
            samples++;
            minClear = Math.min(minClear, Math.abs(st.lateral - barrier.lateral) - barrier.radius - DOG_TUNING.dogRadius);
          }
        }
        // It must steer around the barrier (not leap over it).
        expect(leaps).toBe(0);
        expect(samples).toBeGreaterThan(0);
        expect(minClear).toBeGreaterThan(0);
      }
    }
  });

  it('never runs into oncoming traffic', () => {
    for (const lvl of [1, 8, 15]) {
      setup(getLevelConfig(lvl), 100);
      const q = new ListQuery();
      const car = { ...obstacle('car', 320, 0, 0.9, true), routeSpeed: -13 };
      q.items.push(car);
      const player = makePlayer(60);
      let placed = false;
      let alongside = 0;
      for (let i = 0; i < 60 * 12; i++) {
        const st = dog.state;
        if (!placed && car.routeDistance - st.routeDistance < 70) {
          placed = true;
          car.lateral = st.lateral;
        }
        car.routeDistance += car.routeSpeed * DT;
        car.position.set(-car.lateral, 0, car.routeDistance);
        setPlayer(player, st.routeDistance - 30);
        dog.update(DT, player, q);
        if (Math.abs(st.routeDistance - car.routeDistance) < 2.1 + 0.45) {
          alongside++;
          expect(Math.abs(st.lateral - car.lateral)).toBeGreaterThan(0.9 + 0.45);
        }
        if (car.routeDistance < st.routeDistance - 20) break;
      }
      expect(placed).toBe(true);
      expect(alongside).toBeGreaterThan(0);
    }
  });

  it('hops over a puddle in its path instead of swerving', () => {
    setup(getLevelConfig(1), 100);
    const q = new ListQuery();
    const player = makePlayer(50);
    let placed = false;
    const puddle = obstacle('puddle', 200, 0, 1.1, false);
    q.items.push(puddle);
    let jumped = false;
    let maxY = 0;
    while (dog.state.routeDistance < 210) {
      if (!placed && dog.state.routeDistance > 185) {
        placed = true;
        puddle.lateral = dog.state.lateral;
      }
      setPlayer(player, dog.state.routeDistance - 40);
      dog.update(DT, player, q);
      const lastCall = view.update.mock.calls[view.update.mock.calls.length - 1];
      if (lastCall[1].mode === 'jump') jumped = true;
      if (Math.abs(dog.state.routeDistance - 200) < 0.5) maxY = Math.max(maxY, dog.state.position.y);
    }
    expect(jumped).toBe(true);
    expect(maxY).toBeGreaterThan(0.3);
    expect(dog.state.position.y).toBe(0);
  });

  it('jukes sideways when the biker is right behind', () => {
    setup(getLevelConfig(10), 100, 0);
    const q = new ListQuery();
    const player = makePlayer(95);
    let maxLatSpeed = 0;
    let prev = dog.state.lateral;
    let swings = 0;
    let lastSign = 0;
    for (let i = 0; i < 60 * 6; i++) {
      setPlayer(player, dog.state.routeDistance - 5, dog.state.lateral);
      dog.update(DT, player, q);
      const v = (dog.state.lateral - prev) / DT;
      prev = dog.state.lateral;
      maxLatSpeed = Math.max(maxLatSpeed, Math.abs(v));
      const sign = Math.sign(v);
      if (Math.abs(v) > 1 && sign !== lastSign) {
        swings++;
        lastSign = sign;
      }
    }
    expect(swings).toBeGreaterThanOrEqual(2);
    expect(maxLatSpeed).toBeLessThanOrEqual(DOG_TUNING.maxLateralSpeed + 1e-6);
  });

  it('barks during the intro facing the biker, then turns around and runs', () => {
    dog.setLevel(getLevelConfig(1));
    // Dog 18 m ahead, facing the biker (heading π = towards -Z).
    dog.reset(18, 0, Math.PI);
    dog.startIntro();
    const q = new ListQuery();
    const player = makePlayer(0, 0);
    for (let i = 0; i < 60 * 1.7; i++) dog.update(DT, player, q);
    expect(dog.state.mode).toBe('bark');
    expect(dog.state.speed).toBe(0);
    expect(dog.state.routeDistance).toBe(18);
    expect(Math.abs(Math.abs(dog.state.heading) - Math.PI)).toBeLessThan(0.05);
    const barks = received.filter((e) => e.type === 'bark').length;
    expect(barks).toBeGreaterThanOrEqual(2);
    expect(view.bark).toHaveBeenCalledTimes(barks);
    expect(view.bark).toHaveBeenCalledWith(DOG_TUNING.barkDuration);
    expect(view.update.mock.calls.at(-1)?.[1].mode).toBe('bark');

    dog.startChase();
    for (let i = 0; i < 60 * 0.4; i++) dog.update(DT, player, q);
    expect(Math.abs(dog.state.heading)).toBeLessThan(0.15);
    for (let i = 0; i < 60; i++) dog.update(DT, player, q);
    expect(['run', 'sprint']).toContain(dog.state.mode);
    expect(dog.state.speed).toBeGreaterThan(5);
    expect(dog.state.routeDistance).toBeGreaterThan(18);
  });

  it('decelerates smoothly to a stop when caught', () => {
    setup(getLevelConfig(1), 100);
    const q = new ListQuery();
    const player = makePlayer(40);
    for (let i = 0; i < 120; i++) {
      setPlayer(player, dog.state.routeDistance - 40);
      dog.update(DT, player, q);
    }
    const v0 = dog.state.speed;
    expect(v0).toBeGreaterThan(5);
    dog.setCaught();
    let prev = v0;
    for (let i = 0; i < 60 * 4; i++) {
      dog.update(DT, player, q);
      expect(dog.state.speed).toBeLessThanOrEqual(prev + 1e-9);
      expect(prev - dog.state.speed).toBeLessThan(v0 * 0.1);
      prev = dog.state.speed;
    }
    expect(dog.state.mode).toBe('caught');
    expect(dog.state.speed).toBeLessThan(0.05);
  });
});
