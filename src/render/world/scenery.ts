import type { Quality, ThemeId } from '../../core/contracts';
import { ROAD } from '../../core/sizes';
import type { Track, TrackPiece } from '../../sim/track/Track';
import * as B from './buildings';
import {
  bench,
  billboard,
  dustbin,
  electricPole,
  fruitCart,
  haystack,
  milestone,
  petrolPump,
  scooter,
  teaStall,
  type Kit,
} from './props';
import { SIDEWALK } from './roads';
import { BILLBOARDS } from './textures';

const HW = ROAD.halfWidth;
/** Lots keep this far from the drivable area (yard walls may just touch the sidewalk on tight curves). */
const BUILD_MARGIN = SIDEWALK - 0.5;
/** Nothing is placed further than this from its road centre line (unrelated roads are ≥ 52 m apart). */
const MAX_LATERAL = 40;

export type TreeKind = 'neem' | 'ashoka' | 'palm' | 'bush';

export interface SceneryHost {
  readonly track: Track;
  readonly theme: ThemeId;
  readonly quality: Quality;
  readonly occupancy: Occupancy;
  addTree(kind: TreeKind, x: number, z: number, scale: number, rotY: number): void;
  addLamp(x: number, z: number, rotY: number): void;
}

/** Coarse 2 m grid of claimed ground so scenery of different pieces never overlaps. */
export class Occupancy {
  private readonly cells = new Map<number, number>();
  private readonly owned = new Map<number, number[]>();

  private key(x: number, z: number): number {
    return (Math.floor(x / 2) + 0x100000) * 0x200000 + (Math.floor(z / 2) + 0x100000);
  }

  private cellsOfRect(ox: number, oz: number, rotY: number, x0: number, x1: number, z0: number, z1: number): number[] {
    const cx = Math.cos(rotY);
    const sx = -Math.sin(rotY);
    const cz = Math.sin(rotY);
    const sz = Math.cos(rotY);
    const keys: number[] = [];
    const nx = Math.max(1, Math.ceil((x1 - x0) / 1.2));
    const nz = Math.max(1, Math.ceil((z1 - z0) / 1.2));
    for (let i = 0; i <= nx; i++) {
      const lx = x0 + ((x1 - x0) * i) / nx;
      for (let j = 0; j <= nz; j++) {
        const lz = z0 + ((z1 - z0) * j) / nz;
        keys.push(this.key(ox + cx * lx + cz * lz, oz + sx * lx + sz * lz));
      }
    }
    return keys;
  }

  /** Claim the local rect of frame (ox, oz, rotY) if it is free. */
  tryRect(owner: number, ox: number, oz: number, rotY: number, x0: number, x1: number, z0: number, z1: number): boolean {
    const keys = this.cellsOfRect(ox, oz, rotY, x0, x1, z0, z1);
    for (const k of keys) {
      const o = this.cells.get(k);
      if (o !== undefined) return false;
    }
    let list = this.owned.get(owner);
    if (!list) this.owned.set(owner, (list = []));
    for (const k of keys) {
      if (!this.cells.has(k)) {
        this.cells.set(k, owner);
        list.push(k);
      }
    }
    return true;
  }

  tryPoint(owner: number, x: number, z: number, r: number): boolean {
    return this.tryRect(owner, x, z, 0, -r, r, -r, r);
  }

  release(owner: number): void {
    const list = this.owned.get(owner);
    if (!list) return;
    for (const k of list) if (this.cells.get(k) === owner) this.cells.delete(k);
    this.owned.delete(owner);
  }

  clear(): void {
    this.cells.clear();
    this.owned.clear();
  }
}

interface P {
  x: number;
  z: number;
  h: number;
}

/** A centre line along which frontage is placed (route piece, stub, or a virtual line). */
interface Strip {
  readonly length: number;
  at(s: number, out: P): P;
  /** Route distance offset, for things like milestones (NaN when not on the route). */
  readonly routeStart: number;
}

function lineStrip(x: number, z: number, h: number, length: number): Strip {
  const fx = Math.sin(h);
  const fz = Math.cos(h);
  return {
    length,
    routeStart: NaN,
    at(s, out) {
      out.x = x + fx * s;
      out.z = z + fz * s;
      out.h = h;
      return out;
    },
  };
}

function routeStrip(track: Track, piece: TrackPiece): Strip {
  const smp = track.sample(piece.start);
  return {
    length: piece.end - piece.start,
    routeStart: piece.start,
    at(s, out) {
      track.sample(piece.start + s, smp);
      out.x = smp.position.x;
      out.z = smp.position.z;
      out.h = smp.heading;
      return out;
    },
  };
}

interface Lot {
  w: number;
  d: number;
  /** Space in front of the facade that belongs to the lot (yard / goods). */
  yard: number;
  gap: number;
  build(k: Kit): void;
}

type LotRecipe = (k: Kit, row: 1 | 2) => Lot | null;

export class SceneryBuilder {
  private readonly p: P = { x: 0, z: 0, h: 0 };
  private readonly high: boolean;
  private readonly city: boolean;

  constructor(
    private readonly host: SceneryHost,
    private readonly piece: TrackPiece,
    private readonly k: Kit,
  ) {
    this.high = host.quality === 'high';
    this.city = host.theme !== 'highway';
  }

  build(): void {
    const { piece, host } = this;
    const track = host.track;
    if (!piece.junction) {
      const strip = routeStrip(track, piece);
      for (const side of [1, -1] as const) {
        this.frontage(strip, side, 1, 0, strip.length);
        if (this.city && this.high) this.frontage(strip, side, 2, 0, strip.length);
      }
      this.streetFurniture(strip, true);
      if (!this.city) this.highwaySide(strip);
      else this.backTrees(strip);
    } else {
      const j = piece.junction;
      for (const st of piece.stubs) {
        const strip = lineStrip(st.start.x, st.start.z, st.heading, st.length);
        for (const side of [1, -1] as const) {
          this.frontage(strip, side, 1, SIDEWALK, strip.length);
          if (this.city && this.high) this.frontage(strip, side, 2, SIDEWALK, strip.length);
        }
        this.streetFurniture(strip, false);
      }
      // Buildings facing the junction across a closed side.
      const h = j.heading;
      const closed: Array<[number, number, number]> = [];
      if (!j.open.straight) closed.push([h + Math.PI / 2, 0, 2 * HW + 2 * SIDEWALK]);
      if (!j.open.left) closed.push([h + Math.PI, SIDEWALK / 2, 2 * HW + SIDEWALK]);
      if (!j.open.right) closed.push([h, SIDEWALK / 2, 2 * HW + SIDEWALK]);
      for (const [hs, shift, len] of closed) {
        // right(hs) = outward normal of the closed side; the strip runs along the side.
        const fx = Math.sin(hs);
        const fz = Math.cos(hs);
        const ax = Math.sin(h);
        const az = Math.cos(h);
        const ox = j.centre.x + ax * shift - fx * (len / 2);
        const oz = j.centre.z + az * shift - fz * (len / 2);
        const strip = lineStrip(ox, oz, hs, len);
        this.frontage(strip, 1, 1, -4, len + 4, true);
        if (this.city && this.high) this.frontage(strip, 1, 2, -6, len + 6, true);
      }
    }
    // Vistas behind dead ends.
    for (const de of piece.deadEnds) {
      const hs = de.heading + Math.PI / 2;
      const len = 2 * de.halfWidth + 2 * SIDEWALK + 10;
      const ox = de.position.x - Math.sin(hs) * (len / 2);
      const oz = de.position.z - Math.cos(hs) * (len / 2);
      // Shift the strip so the frontage line sits just beyond the dead-end sidewalk.
      const strip = lineStrip(ox - Math.sin(de.heading) * HW, oz - Math.cos(de.heading) * HW, hs, len);
      this.frontage(strip, 1, 1, 0, len, true);
      if (this.city) this.frontage(strip, 1, 2, 0, len, true);
    }
  }

  /* ------------------------------------------------------------------ */

  private rectOffRoad(ox: number, oz: number, rotY: number, x0: number, x1: number, z0: number, z1: number, margin: number): boolean {
    const track = this.host.track;
    const cx = Math.cos(rotY);
    const sx = -Math.sin(rotY);
    const cz = Math.sin(rotY);
    const sz = Math.cos(rotY);
    const nx = Math.max(1, Math.ceil((x1 - x0) / 2));
    const nz = Math.max(1, Math.ceil((z1 - z0) / 2));
    const test = (lx: number, lz: number) => !track.isOnRoad(ox + cx * lx + cz * lz, oz + sx * lx + sz * lz, margin);
    for (let i = 0; i <= nx; i++) {
      const lx = x0 + ((x1 - x0) * i) / nx;
      if (!test(lx, z0) || !test(lx, z1)) return false;
    }
    for (let j = 1; j < nz; j++) {
      const lz = z0 + ((z1 - z0) * j) / nz;
      if (!test(x0, lz) || !test(x1, lz)) return false;
    }
    return test((x0 + x1) / 2, (z0 + z1) / 2);
  }

  private claim(ox: number, oz: number, rotY: number, x0: number, x1: number, z0: number, z1: number, margin = BUILD_MARGIN): boolean {
    if (!this.rectOffRoad(ox, oz, rotY, x0, x1, z0, z1, margin)) return false;
    return this.host.occupancy.tryRect(this.piece.id, ox, oz, rotY, x0, x1, z0, z1);
  }

  /** Off the road by `roadMargin`; with `claim`, also reserve free ground of radius r. */
  private pointFree(x: number, z: number, r: number, roadMargin: number, claim = true): boolean {
    if (this.host.track.isOnRoad(x, z, roadMargin)) return false;
    return !claim || this.host.occupancy.tryPoint(this.piece.id, x, z, r);
  }

  /** Place a row of lots along one side of a strip. */
  private frontage(strip: Strip, side: 1 | -1, row: 1 | 2, s0: number, s1: number, vista = false): void {
    const { k, p } = this;
    const recipe = this.recipe(vista);
    if (!recipe) return;
    let s = s0 + k.rng.range(0, row === 1 ? 2 : 5);
    let guard = 0;
    while (s < s1 && guard++ < 200) {
      const lot = recipe(k, row);
      if (!lot) {
        s += 4;
        continue;
      }
      const sc = s + lot.w / 2;
      if (sc > s1) break;
      strip.at(Math.min(Math.max(sc, 0), strip.length), p);
      if (sc < 0 || sc > strip.length) {
        // Extrapolate along the strip end tangent (vista strips extend past their ends).
        const ex = sc < 0 ? sc : sc - strip.length;
        p.x += Math.sin(p.h) * ex;
        p.z += Math.cos(p.h) * ex;
      }
      const nx = -Math.cos(p.h) * side;
      const nz = Math.sin(p.h) * side;
      const front = row === 1 ? HW + SIDEWALK + lot.yard : HW + SIDEWALK + 15.5 + k.rng.range(0, 1.5);
      if (front + lot.d > MAX_LATERAL) {
        s += 3;
        continue;
      }
      const ox = p.x + nx * front;
      const oz = p.z + nz * front;
      const rotY = Math.atan2(nx, nz);
      if (this.claim(ox, oz, rotY, -lot.w / 2, lot.w / 2, -lot.yard, lot.d)) {
        k.frame(ox, 0, oz, rotY);
        lot.build(k);
        k.frame(0, 0, 0, 0);
        s += lot.w + lot.gap;
      } else if (row === 2 && lot.w > 8 && this.claim(ox, oz, rotY, -lot.w * 0.3, lot.w * 0.3, 0, lot.d)) {
        // Narrower filler block when the full lot does not fit.
        k.frame(ox, 0, oz, rotY);
        B.block(k, lot.w * 0.6, lot.d, k.rng.int(3, 5));
        k.frame(0, 0, 0, 0);
        s += lot.w * 0.6 + lot.gap;
      } else {
        // Leave a gap; maybe a tree fills it.
        if (row === 1 && this.city && k.rng.chance(0.35)) this.tree(p.x + nx * (front + 2.5), p.z + nz * (front + 2.5), 'neem');
        s += 2;
      }
    }
  }

  private recipe(vista: boolean): LotRecipe | null {
    const theme = this.host.theme;
    const high = this.high;
    if (theme === 'colony') {
      return (k, row) => {
        if (row === 2) return blockLot(k, 10, 18, 3, high ? 6 : 4);
        if (!vista && k.rng.chance(0.12)) return null;
        const w = k.rng.range(9, 13);
        const d = k.rng.range(9, 12);
        const floors = k.rng.pick([2, 2, 3, 3, 3, 4]);
        const yard = k.rng.range(2.2, 3.2);
        return { w, d, yard, gap: k.rng.range(0.6, 2), build: (kk) => B.colonyHouse(kk, w, d, floors, yard) };
      };
    }
    if (theme === 'market') {
      return (k, row) => {
        if (row === 2) return blockLot(k, 9, 16, 3, high ? 6 : 4);
        const w = k.rng.range(4.8, 7.6);
        const d = k.rng.range(8, 11);
        const floors = k.rng.pick([2, 2, 3, 3, 4]);
        return { w, d, yard: 0.05, gap: k.rng.range(0, 0.25), build: (kk) => B.shopHouse(kk, w, d, floors, false) };
      };
    }
    if (theme === 'night') {
      return (k, row) => {
        if (row === 2) return blockLot(k, 10, 18, 4, high ? 9 : 6);
        if (k.rng.chance(0.6)) {
          const w = k.rng.range(5, 8);
          const d = k.rng.range(8, 11);
          const floors = k.rng.pick([2, 3, 3, 4]);
          const neon = k.rng.chance(0.6);
          return { w, d, yard: 0.05, gap: k.rng.range(0, 0.4), build: (kk) => B.shopHouse(kk, w, d, floors, neon) };
        }
        const w = k.rng.range(9, 13);
        const d = k.rng.range(9, 12);
        const floors = k.rng.pick([2, 3, 4]);
        const yard = k.rng.range(2.2, 3.0);
        return { w, d, yard, gap: k.rng.range(0.6, 2), build: (kk) => B.colonyHouse(kk, w, d, floors, yard) };
      };
    }
    // Highway: only vistas get buildings (dhabas); the open road is handled by highwaySide().
    if (!vista) return null;
    return (k, row) => {
      if (row === 2) return null;
      const w = k.rng.range(10, 13);
      const d = 7;
      return { w, d, yard: 3.4, gap: 6, build: (kk) => B.dhaba(kk, w, d) };
    };
  }

  /** `claim` = false for sidewalk trees (the sidewalk is reserved for street furniture). */
  private tree(x: number, z: number, kind: TreeKind, scale?: number, claim = true): void {
    if (!this.pointFree(x, z, 1.4, 1.5, claim)) return;
    const k = this.k;
    this.host.addTree(kind, x, z, scale ?? k.rng.range(0.85, 1.25), k.rng.range(0, Math.PI * 2));
  }

  /** Lamps, poles + wires, trees and small props along the sidewalks of a strip. */
  private streetFurniture(strip: Strip, onRoute: boolean): void {
    const { k, p, host } = this;
    const theme = host.theme;
    const L = strip.length;
    const startS = onRoute ? 0 : SIDEWALK + 1;
    const used: number[] = [];
    const free = (s: number, r: number) => used.every((u) => Math.abs(u - s) > r);

    // Street lamps, alternating sides.
    const spacing = this.high ? 30 : 42;
    let side: 1 | -1 = k.rng.sign();
    for (let s = startS + k.rng.range(4, 14); s < L - 2; s += spacing) {
      strip.at(s, p);
      const nx = -Math.cos(p.h) * side;
      const nz = Math.sin(p.h) * side;
      const x = p.x + nx * (HW + 0.6);
      const z = p.z + nz * (HW + 0.6);
      if (!host.track.isOnRoad(x, z, 0.3)) {
        host.addLamp(x, z, Math.atan2(-nx, -nz));
        used.push(s);
      }
      side = -side as 1 | -1;
    }

    // Electric poles with sagging wires on the left side.
    if (theme !== 'night' || k.rng.chance(0.5)) {
      const lat = this.city ? HW + 2.6 : HW + 6.5;
      let prev: [number, number, number] | null = null;
      for (let s = startS + k.rng.range(2, 10); s < L; s += this.city ? 32 : 40) {
        strip.at(s, p);
        const nx = Math.cos(p.h);
        const nz = -Math.sin(p.h);
        const x = p.x + nx * lat;
        const z = p.z + nz * lat;
        if (!free(s, 2.5) || host.track.isOnRoad(x, z, 0.4)) {
          prev = null;
          continue;
        }
        electricPole(k, x, z, p.h);
        used.push(s);
        if (prev) {
          const [px, pz, ph] = prev;
          for (const o of [-0.8, 0, 0.8]) {
            k.main.wire(
              px + Math.cos(ph) * o, 8.6, pz - Math.sin(ph) * o,
              x + Math.cos(p.h) * o, 8.6, z - Math.sin(p.h) * o,
              0.7, 0.035, 0x1a1a1a,
            );
          }
        }
        prev = [x, z, p.h];
      }
    }

    if (!this.city) return;

    // Market: wires + bunting across the street.
    if (theme === 'market' || theme === 'night') {
      for (let s = startS + k.rng.range(5, 12); s < L - 3; s += k.rng.range(16, 24)) {
        strip.at(s, p);
        const rx = -Math.cos(p.h);
        const rz = Math.sin(p.h);
        const off = HW + SIDEWALK + 0.1;
        const y0 = k.rng.range(6.0, 6.8);
        const y1 = k.rng.range(6.0, 6.8);
        const ax = p.x - rx * off;
        const az = p.z - rz * off;
        const bx = p.x + rx * off;
        const bz = p.z + rz * off;
        k.main.wire(ax, y0, az, bx, y1, bz, 1.0, 0.03, 0x1a1a1a, 8);
        if (k.rng.chance(theme === 'market' ? 0.7 : 0.6)) {
          // Bunting by day, fairy lights at night.
          const night = theme === 'night';
          const n = night ? 24 : 16;
          const flags = [0xe63946, 0xffb703, 0x06d6a0, 0x3a86ff, 0xff70a6, 0xffffff];
          const bulbs = [0xffd166, 0xff70a6, 0x7bdff2, 0xb9fbc0];
          for (let i = 1; i < n; i++) {
            const t = i / n;
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            const y = y0 + (y1 - y0) * t - 1.0 * 4 * t * (1 - t);
            if (night) k.glow.box(x, y - 0.08, z, 0.1, 0.1, 0.1, bulbs[i % bulbs.length]);
            else k.main.box(x, y - 0.2, z, 0.26, 0.26, 0.03, flags[i % flags.length], 0, p.h, Math.PI / 4);
          }
        }
      }
    }

    // Trees on the outer sidewalk.
    const treeStep = theme === 'colony' ? 11 : theme === 'night' ? 22 : 26;
    for (const sd of [1, -1] as const) {
      for (let s = startS + k.rng.range(3, treeStep); s < L - 1; s += treeStep * k.rng.range(0.8, 1.3) * (this.high ? 1 : 1.6)) {
        if (!free(s, 2.2)) continue;
        strip.at(s, p);
        const nx = -Math.cos(p.h) * sd;
        const nz = Math.sin(p.h) * sd;
        const kind: TreeKind = theme === 'colony' && k.rng.chance(0.55) ? 'ashoka' : 'neem';
        this.tree(p.x + nx * (HW + 2.3), p.z + nz * (HW + 2.3), kind, k.rng.range(0.75, 1.05), false);
        used.push(s);
      }
    }

    // Small props on the sidewalk.
    const step = this.high ? 9 : 15;
    for (let s = startS + k.rng.range(2, 8); s < L - 2; s += step * k.rng.range(0.7, 1.4)) {
      if (!free(s, 1.8)) continue;
      const sd: 1 | -1 = k.rng.sign();
      strip.at(s, p);
      const nx = -Math.cos(p.h) * sd;
      const nz = Math.sin(p.h) * sd;
      const r = k.rng.next();
      const lat = HW + 1.9;
      const x = p.x + nx * lat;
      const z = p.z + nz * lat;
      if (host.track.isOnRoad(x, z, 0.9)) continue;
      const faceRoad = Math.atan2(-nx, -nz);
      if (theme === 'market' && r < 0.3) fruitCart(k, x, z, faceRoad + Math.PI / 2);
      else if (r < 0.62) scooter(k, x + nx * 0.2, z + nz * 0.2, faceRoad + k.rng.range(-0.3, 0.3));
      else if (r < 0.75 && theme !== 'market') bench(k, p.x + nx * (HW + 2.4), p.z + nz * (HW + 2.4), Math.atan2(nx, nz));
      else if (r < 0.88) dustbin(k, p.x + nx * (HW + 2.5), p.z + nz * (HW + 2.5));
      else if (this.pointFree(p.x + nx * (HW + 2.0), p.z + nz * (HW + 2.0), 1.5, 0.4, false)) {
        teaStall(k, p.x + nx * (HW + 2.0), p.z + nz * (HW + 2.0), Math.atan2(nx, nz));
      }
      used.push(s);
    }
  }

  /** Trees filling leftover ground behind the city frontage. */
  private backTrees(strip: Strip): void {
    const { k, p, host } = this;
    const perHundred = (host.theme === 'colony' ? 10 : 4) * (this.high ? 1 : 0.5);
    const n = Math.round((strip.length / 100) * perHundred);
    for (let i = 0; i < n; i++) {
      const sd: 1 | -1 = k.rng.sign();
      strip.at(k.rng.range(0, strip.length), p);
      const lat = k.rng.range(HW + SIDEWALK + 4, MAX_LATERAL - 1);
      const x = p.x - Math.cos(p.h) * sd * lat;
      const z = p.z + Math.sin(p.h) * sd * lat;
      this.tree(x, z, k.rng.chance(0.7) ? 'neem' : host.theme === 'colony' ? 'ashoka' : 'palm');
    }
  }

  /** Highway: fields, trees, billboards, milestones, petrol pumps. */
  private highwaySide(strip: Strip): void {
    const { k, p, host } = this;
    const L = strip.length;
    const fieldColors: ReadonlyArray<readonly [number, number]> = [
      [0x7cb342, 0x9ccc65],
      [0xd4c45a, 0xc0b04a],
      [0x8bc34a, 0x6fa83a],
      [0xa1887f, 0x8d6e63],
    ];

    // Milestones every 100 m of route on the left.
    if (!Number.isNaN(strip.routeStart)) {
      const first = Math.ceil(strip.routeStart / 100) * 100;
      for (let d = first; d < strip.routeStart + L; d += 100) {
        strip.at(d - strip.routeStart, p);
        const nx = Math.cos(p.h);
        const nz = -Math.sin(p.h);
        const x = p.x + nx * (HW + 1.3);
        const z = p.z + nz * (HW + 1.3);
        if (!host.track.isOnRoad(x, z, 0.4)) milestone(k, x, z, Math.atan2(nx, nz));
      }
    }

    for (const side of [1, -1] as const) {
      // Special roadside places.
      const r = k.rng.next();
      if (r < L / 700) this.roadsidePlace(strip, side, 'petrol');
      else if (r < L / 700 + L / 500) this.roadsidePlace(strip, side, 'dhaba');
      if (k.rng.chance(L / 260)) this.roadsidePlace(strip, side, 'billboard');

      // Fields with crop rows.
      for (let s = k.rng.range(0, 10); s < L; ) {
        const w = k.rng.range(14, 30);
        const d = k.rng.range(10, 20);
        const sc = s + w / 2;
        if (sc > L) break;
        strip.at(sc, p);
        const nx = -Math.cos(p.h) * side;
        const nz = Math.sin(p.h) * side;
        const front = HW + SIDEWALK + k.rng.range(3, 7);
        const ox = p.x + nx * front;
        const oz = p.z + nz * front;
        const rotY = Math.atan2(nx, nz);
        if (front + d <= MAX_LATERAL && this.claim(ox, oz, rotY, -w / 2, w / 2, 0, d, 2)) {
          k.frame(ox, 0, oz, rotY);
          const [c0, c1] = k.pick(fieldColors);
          const rows = Math.floor(d / 1.6);
          for (let i = 0; i < rows; i++) k.main.block(0, -0.06, 0.8 + i * 1.6, w - 0.6, 0.14, 1.1, i % 2 ? c0 : c1);
          if (k.rng.chance(0.5)) {
            for (let x = -w / 2; x <= w / 2 + 0.01; x += w / Math.ceil(w / 3)) k.main.block(x, 0, -0.4, 0.1, 1.0, 0.1, 0x8d6e63);
            k.main.box(0, 0.75, -0.4, w, 0.06, 0.05, 0xa1887f);
            k.main.box(0, 0.4, -0.4, w, 0.06, 0.05, 0xa1887f);
          }
          k.frame(0, 0, 0, 0);
          if (k.rng.chance(0.35)) {
            const lz = k.rng.range(2, d - 2);
            const lx = k.rng.range(-w / 2 + 2, w / 2 - 2);
            haystack(k, ox + Math.cos(rotY) * lx + Math.sin(rotY) * lz, oz - Math.sin(rotY) * lx + Math.cos(rotY) * lz, k.rng.range(1.0, 1.5));
          }
          s += w + k.rng.range(4, 14);
        } else s += 6;
      }

      // Trees scattered between fields.
      const n = Math.round((L / 100) * (this.high ? 14 : 7));
      for (let i = 0; i < n; i++) {
        const s = k.rng.range(0, L);
        strip.at(s, p);
        const nx = -Math.cos(p.h) * side;
        const nz = Math.sin(p.h) * side;
        const lat = k.rng.range(HW + SIDEWALK + 1.5, MAX_LATERAL - 2);
        const t = k.rng.next();
        this.tree(p.x + nx * lat, p.z + nz * lat, t < 0.5 ? 'neem' : t < 0.75 ? 'palm' : 'bush');
      }
    }
  }

  private roadsidePlace(strip: Strip, side: 1 | -1, kind: 'petrol' | 'dhaba' | 'billboard'): void {
    const { k, p } = this;
    const L = strip.length;
    const w = kind === 'petrol' ? 19 : kind === 'dhaba' ? 12 : 10;
    if (L < w + 4) return;
    const sc = k.rng.range(w / 2 + 2, L - w / 2 - 2);
    strip.at(sc, p);
    const nx = -Math.cos(p.h) * side;
    const nz = Math.sin(p.h) * side;
    const yard = kind === 'petrol' ? 0.6 : kind === 'dhaba' ? 3.4 : 0;
    const front = HW + SIDEWALK + yard + (kind === 'billboard' ? 3 : 0.4);
    const d = kind === 'petrol' ? 13 : kind === 'dhaba' ? 7 : 1;
    const ox = p.x + nx * front;
    const oz = p.z + nz * front;
    const rotY = Math.atan2(nx, nz) + (kind === 'billboard' ? side * 0.25 : 0);
    if (!this.claim(ox, oz, rotY, -w / 2, w / 2, -yard, d)) return;
    k.frame(ox, 0, oz, rotY);
    if (kind === 'petrol') petrolPump(k);
    else if (kind === 'dhaba') B.dhaba(k, w, d);
    else billboard(k, k.pick(BILLBOARDS));
    k.frame(0, 0, 0, 0);
  }
}

function blockLot(k: Kit, wMin: number, wMax: number, fMin: number, fMax: number): Lot {
  const w = k.rng.range(wMin, wMax);
  const d = k.rng.range(8, 12);
  const floors = k.rng.int(fMin, fMax);
  return { w, d, yard: 0, gap: k.rng.range(0.4, 1.8), build: (kk) => B.block(kk, w, d, floors) };
}
