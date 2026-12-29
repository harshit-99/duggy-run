import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getLevelConfig } from '../src/game/levels';
import { ROAD } from '../src/core/sizes';
import { Track, type TrackPiece } from '../src/sim/track/Track';

const HW = ROAD.halfWidth;
const LEVELS = [1, 2, 4, 5, 7, 8, 10, 11, 13, 16, 21, 30];

/** Small deterministic PRNG for test inputs. */
function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTrack(level: number, length = 3000): Track {
  const t = new Track(getLevelConfig(level));
  t.update(0, length);
  return t;
}

/** Centre points of every drivable strip with their network ("graph") position. */
interface NetPoint {
  x: number;
  z: number;
  /** Route distance (of the junction centre for stub points). */
  d: number;
  /** Offset along a stub from the junction centre (0 on the route). */
  o: number;
  /** Stub id (0 on the route). */
  stub: number;
}

/** Distance between two points along the road network. */
function graphDistance(p: NetPoint, q: NetPoint): number {
  if (p.stub !== 0 && p.stub === q.stub) return Math.abs(p.o - q.o);
  return Math.abs(p.d - q.d) + p.o + q.o;
}

function networkPoints(pieces: readonly TrackPiece[]): NetPoint[] {
  const pts: NetPoint[] = [];
  for (const p of pieces) {
    const s = p.samples;
    for (let i = 0; i < s.count; i += 2) pts.push({ x: s.x[i], z: s.z[i], d: s.distance[i], o: 0, stub: 0 });
    for (const st of p.stubs) {
      const dj = p.junction!.info.distance;
      for (let o = 0; o <= st.length; o += 2) {
        pts.push({
          x: st.start.x + Math.sin(st.heading) * o,
          z: st.start.z + Math.cos(st.heading) * o,
          d: dj,
          o: o + HW,
          stub: st.id,
        });
      }
    }
  }
  return pts;
}

describe('Track generation', () => {
  it('starts at the origin heading +Z with a long first straight closed by a wall', () => {
    const t = makeTrack(1, 300);
    const first = t.pieces[0];
    expect(first.start).toBe(0);
    expect(first.end).toBeGreaterThanOrEqual(140);
    expect(first.kind).toBe('start');
    const s0 = t.sample(0);
    expect(s0.position.length()).toBeLessThan(1e-9);
    expect(s0.heading).toBe(0);
    expect(s0.forward.z).toBeCloseTo(1, 9);
    const s40 = t.sample(40);
    expect(s40.position.z).toBeCloseTo(40, 6);
    expect(s40.right.x).toBeCloseTo(-1, 9);
    expect(first.deadEnds.some((d) => d.kind === 'start')).toBe(true);
    // Wall behind the start pushes things back onto the road.
    const p = new THREE.Vector3(0, 0, -3);
    const r = t.constrain(p, 0.5, 0);
    expect(r.hit).toBe(true);
    expect(p.z).toBeCloseTo(0.5, 3);
    expect(r.normal.z).toBeCloseTo(1, 3);
  });

  it('is deterministic per seed', () => {
    const a = makeTrack(5, 1500).getPolylines();
    const b = makeTrack(5, 1500).getPolylines();
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i++) {
      expect(a[i].points.length).toBe(b[i].points.length);
      expect(a[i].points[a[i].points.length - 1].distanceTo(b[i].points[b[i].points.length - 1])).toBe(0);
    }
  });

  it('is continuous: monotonic distance, no gaps or kinks at piece joins', () => {
    for (const level of LEVELS) {
      const t = makeTrack(level);
      const pieces = t.pieces;
      for (let i = 1; i < pieces.length; i++) {
        const a = pieces[i - 1];
        const b = pieces[i];
        expect(b.start).toBeCloseTo(a.end, 9);
        const n = a.samples.count - 1;
        expect(Math.hypot(a.samples.x[n] - b.samples.x[0], a.samples.z[n] - b.samples.z[0])).toBeLessThan(1e-6);
        expect(Math.abs(a.samples.heading[n] - b.samples.heading[0])).toBeLessThan(1e-5);
      }
      const step = 0.5;
      const prev = t.sample(0).position.clone();
      let prevH = 0;
      for (let d = step; d <= t.generatedDistance; d += step) {
        const s = t.sample(d);
        expect(s.distance).toBeCloseTo(d, 9);
        const gap = s.position.distanceTo(prev);
        expect(gap).toBeLessThanOrEqual(step + 1e-6);
        expect(gap).toBeGreaterThan(step * 0.95);
        expect(Math.abs(s.heading - prevH)).toBeLessThan(step / HW + 1e-6);
        prev.copy(s.position);
        prevH = s.heading;
      }
    }
  });

  it('keeps the heading within ±90° and never overlaps roads (3 km, many seeds)', () => {
    for (const level of LEVELS) {
      const t = makeTrack(level);
      expect(t.forcedPieces).toBe(0);
      for (let d = 0; d <= t.generatedDistance; d += 1) {
        expect(Math.abs(t.sample(d).heading)).toBeLessThanOrEqual(Math.PI / 2 + 1e-6);
      }
      for (const p of t.pieces) for (const st of p.stubs) expect(Math.abs(st.heading)).toBeLessThanOrEqual(Math.PI / 2 + 1e-6);

      // Two road centre points closer than a road width must be neighbours on the network.
      const pts = networkPoints(t.pieces);
      const cell = 2 * HW;
      const grid = new Map<string, number[]>();
      pts.forEach((p, i) => {
        const k = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
        (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
      });
      let overlaps = 0;
      pts.forEach((p) => {
        const cx = Math.floor(p.x / cell);
        const cz = Math.floor(p.z / cell);
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          for (let gz = cz - 1; gz <= cz + 1; gz++) {
            for (const j of grid.get(`${gx},${gz}`) ?? []) {
              const q = pts[j];
              if (Math.hypot(p.x - q.x, p.z - q.z) >= 2 * HW - 0.5) continue;
              if (graphDistance(p, q) > 40) overlaps++;
            }
          }
        }
      });
      expect(overlaps, `level ${level}`).toBe(0);
    }
  });

  it('builds junctions with dead-end stubs that are drivable and closed', () => {
    let total = 0;
    let fourWay = 0;
    let tee = 0;
    const turns = new Set<string>();
    for (const level of LEVELS) {
      const t = makeTrack(level);
      const juncs = t.getJunctions(0, t.generatedDistance);
      for (const j of juncs) {
        total++;
        turns.add(j.turn);
        expect(j.exits).toContain(j.turn);
        if (j.exits.length === 3) fourWay++;
        else tee++;
        const piece = t.pieces.find((p) => p.id === j.id)!;
        expect(piece.kind).toBe('junction');
        expect(piece.stubs.length).toBe(j.exits.length - 1);
        expect(piece.junction!.corners.length).toBe(4);
        const s = t.sample(j.distance);
        expect(s.inJunction).toBe(true);
        expect(s.position.distanceTo(j.position)).toBeLessThan(HW);
        for (const st of piece.stubs) {
          expect(st.length).toBeGreaterThanOrEqual(25);
          expect(st.length).toBeLessThanOrEqual(45);
          const mid = st.start.clone().lerp(st.end, 0.5);
          expect(t.isOnRoad(mid.x, mid.z)).toBe(true);
          const probe = mid.clone();
          expect(t.constrain(probe, 0.6, j.distance).hit).toBe(false);
          expect(probe.distanceTo(mid)).toBe(0);
          // Beyond the barricade → pushed back into the stub.
          const fwd = new THREE.Vector3(Math.sin(st.heading), 0, Math.cos(st.heading));
          const beyond = st.end.clone().addScaledVector(fwd, 1.5);
          const r = t.constrain(beyond, 0.6, j.distance);
          expect(r.hit).toBe(true);
          expect(r.normal.dot(fwd)).toBeLessThan(-0.99);
          expect(beyond.clone().sub(st.end).dot(fwd)).toBeCloseTo(-0.6, 3);
        }
      }
    }
    expect(total).toBeGreaterThan(20);
    expect(fourWay).toBeGreaterThan(0);
    expect(tee).toBeGreaterThan(0);
    expect(turns.size).toBe(3);
  });

  it('exposes polylines for the minimap', () => {
    const t = makeTrack(4, 1500);
    const polys = t.getPolylines();
    expect(polys).toBe(t.getPolylines());
    expect(polys.some((p) => p.kind === 'route')).toBe(true);
    expect(polys.some((p) => p.kind === 'junction' && p.points.length === 4)).toBe(true);
    expect(polys.some((p) => p.kind === 'stub')).toBe(true);
    const ids = new Set(polys.map((p) => p.id));
    expect(ids.size).toBe(polys.length);
    for (const p of polys.filter((q) => q.kind === 'route')) {
      for (let i = 1; i < p.points.length; i++) expect(p.points[i].distanceTo(p.points[i - 1])).toBeLessThan(4.6);
    }
  });
});

describe('Track queries', () => {
  it('project(sample(d)) returns d with zero lateral', () => {
    const rnd = rand(7);
    for (const level of LEVELS) {
      const t = makeTrack(level);
      for (let i = 0; i < 400; i++) {
        const d = rnd() * t.generatedDistance;
        const pos = t.sample(d).position.clone();
        const hint = d + (rnd() - 0.5) * 60;
        const pr = t.project(pos, hint);
        expect(Math.abs(pr.distance - d)).toBeLessThan(1e-3);
        expect(Math.abs(pr.lateral)).toBeLessThan(1e-3);
        expect(pr.sample.position.distanceTo(pos)).toBeLessThan(1e-3);
      }
    }
  });

  it('lateral is positive on the right of the travel direction', () => {
    const rnd = rand(11);
    const t = makeTrack(3);
    // Start straight heads +Z, so right = -X.
    expect(t.project(new THREE.Vector3(-3, 0, 50), 50).lateral).toBeCloseTo(3, 6);
    expect(t.project(new THREE.Vector3(2, 0, 50), 50).lateral).toBeCloseTo(-2, 6);
    for (let i = 0; i < 300; i++) {
      const d = rnd() * t.generatedDistance;
      const s = t.sample(d);
      if (s.inJunction) continue;
      const off = (rnd() * 2 - 1) * (HW - 0.5);
      const pos = s.position.clone().addScaledVector(s.right, off);
      const pr = t.project(pos, d);
      expect(pr.lateral).toBeCloseTo(off, 3);
      expect(Math.abs(pr.distance - d)).toBeLessThan(0.05);
    }
  });

  it('constrain leaves inside points untouched and pushes outside points into the road', () => {
    const rnd = rand(23);
    const radius = 0.6;
    for (const level of [1, 4, 7, 10, 13]) {
      const t = makeTrack(level, 2500);
      for (let i = 0; i < 1500; i++) {
        const d = rnd() * t.generatedDistance;
        const s = t.sample(d);
        // Clearly inside the carriageway.
        const inLat = (rnd() * 2 - 1) * (HW - radius - 0.05);
        const inside = s.position.clone().addScaledVector(s.right, inLat);
        const before = inside.clone();
        const r1 = t.constrain(inside, radius, d);
        if (!s.inJunction || Math.abs(inLat) < HW - radius - 0.05) {
          expect(r1.hit).toBe(false);
          expect(inside.distanceTo(before)).toBe(0);
        }
        // Anywhere around the road.
        const p = s.position
          .clone()
          .addScaledVector(s.right, (rnd() * 2 - 1) * 20)
          .addScaledVector(s.forward, (rnd() * 2 - 1) * 4);
        const orig = p.clone();
        const r2 = t.constrain(p, radius, d);
        expect(t.isOnRoad(p.x, p.z)).toBe(true);
        const again = p.clone();
        expect(t.constrain(again, radius, d).hit).toBe(false);
        expect(again.distanceTo(p)).toBeLessThan(1e-6);
        if (r2.hit) {
          expect(r2.penetration).toBeCloseTo(p.distanceTo(orig), 6);
          expect(Math.abs(r2.normal.length() - 1)).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('handles junction corners smoothly', () => {
    const t = makeTrack(4);
    const j = t.pieces.find((p) => p.junction && p.stubs.length > 0)!.junction!;
    const radius = 0.8;
    for (let k = 0; k < 4; k++) {
      const corner = j.corners[k];
      const toCentre = j.centre.clone().sub(corner).normalize();
      // A point just inside the square near a corner keeps at least `radius` from the corner.
      const p = corner.clone().addScaledVector(toCentre, 0.3);
      t.constrain(p, radius, j.info.distance);
      expect(p.distanceTo(corner)).toBeGreaterThanOrEqual(radius - 1e-6);
      expect(t.isOnRoad(p.x, p.z)).toBe(true);
    }
    // Centre and edge midpoints of open sides are free.
    const c = j.centre.clone();
    expect(t.constrain(c, radius, j.info.distance).hit).toBe(false);
  });

  it('isOnRoad respects the margin', () => {
    const t = makeTrack(1, 300);
    expect(t.isOnRoad(0, 50)).toBe(true);
    expect(t.isOnRoad(-6.9, 50)).toBe(true);
    expect(t.isOnRoad(-7.5, 50)).toBe(false);
    expect(t.isOnRoad(-7.5, 50, 1)).toBe(true);
    expect(t.isOnRoad(-30, 50, 3)).toBe(false);
  });

  it('releases pieces behind without breaking nearby queries', () => {
    const t = new Track(getLevelConfig(6));
    const removed: number[] = [];
    const added: number[] = t.pieces.map((p) => p.id);
    t.onPieceAdded((p) => added.push(p.id));
    t.onPieceRemoved((p) => removed.push(p.id));
    for (let player = 40; player < 3000; player += 7) {
      t.update(player - 80, player + 500);
      expect(t.generatedDistance).toBeGreaterThanOrEqual(player + 500);
      expect(t.pieces[0].start).toBeLessThanOrEqual(Math.max(0, player - 80));
      const s = t.sample(player);
      expect(s.distance).toBeCloseTo(player, 9);
      const pr = t.project(s.position, player - 3);
      expect(Math.abs(pr.distance - player)).toBeLessThan(1e-3);
      const p = s.position.clone().addScaledVector(s.right, 30);
      t.constrain(p, 0.5, player);
      expect(t.isOnRoad(p.x, p.z)).toBe(true);
    }
    expect(added.length).toBeGreaterThan(10);
    expect(removed.length).toBeGreaterThan(10);
    expect(new Set(removed).size).toBe(removed.length);
    for (const id of removed) expect(added).toContain(id);
    expect(t.pieces.every((p) => !removed.includes(p.id))).toBe(true);
    // Junction query only returns live junctions.
    for (const j of t.getJunctions(0, t.generatedDistance)) expect(t.pieces.some((p) => p.id === j.id)).toBe(true);
  });

  it('is fast enough for per-frame use', () => {
    const t = makeTrack(9, 1200);
    t.update(400, 1200);
    const rnd = rand(5);
    const pts: THREE.Vector3[] = [];
    const hints: number[] = [];
    for (let i = 0; i < 10000; i++) {
      const d = 420 + rnd() * 600;
      const s = t.sample(d);
      pts.push(s.position.clone().addScaledVector(s.right, (rnd() * 2 - 1) * 9));
      hints.push(d + (rnd() - 0.5) * 10);
    }
    const out = { distance: 0, lateral: 0, sample: t.sample(0) };
    for (let i = 0; i < 2000; i++) t.project(pts[i], hints[i], out); // warm-up
    let t0 = performance.now();
    for (let i = 0; i < 10000; i++) t.project(pts[i], hints[i], out);
    const projectMs = performance.now() - t0;
    t0 = performance.now();
    for (let i = 0; i < 10000; i++) t.constrain(pts[i].clone(), 0.6, hints[i]);
    const constrainMs = performance.now() - t0;
    expect(projectMs).toBeLessThan(100);
    expect(constrainMs).toBeLessThan(150);
  });
});
