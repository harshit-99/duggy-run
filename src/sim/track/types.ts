import type * as THREE from 'three';
import type { JunctionInfo, TurnDir } from '../../core/contracts';
import type { Prim, Rect, Wall } from './geom';

export type PieceKind = 'start' | 'straight' | 'curve' | 'sbend' | 'junction';

/** Sides of a junction square relative to the entry heading. */
export type JunctionSide = 'back' | TurnDir;

/** Dense (~1 m) centre-line samples of a route piece. Index 0 = piece start, last = piece end. */
export interface PieceSamples {
  readonly count: number;
  readonly distance: Float64Array;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly heading: Float64Array;
  /** Signed curvature (+ = bends right). */
  readonly curvature: Float64Array;
}

export interface JunctionData {
  readonly info: JunctionInfo;
  readonly centre: THREE.Vector3;
  /** Heading of the road entering the junction (the square is aligned with it). */
  readonly heading: number;
  /** Half side of the square (= ROAD.halfWidth). */
  readonly half: number;
  /** Square corners: back-left, back-right, front-right, front-left (relative to `heading`). */
  readonly corners: readonly THREE.Vector3[];
  /** Which sides have a road attached (back = entry, always true). */
  readonly open: Readonly<Record<JunctionSide, boolean>>;
}

/** Dead-end side road leaving a junction square. */
export interface StubData {
  readonly id: number;
  readonly side: TurnDir;
  /** Centre of the stub where it leaves the junction square. */
  readonly start: THREE.Vector3;
  /** Centre of the closed far end (barricade). */
  readonly end: THREE.Vector3;
  readonly heading: number;
  readonly length: number;
  readonly halfWidth: number;
}

/** A closed road end that needs a barricade. */
export interface DeadEnd {
  readonly kind: 'start' | 'stub';
  /** Centre of the closing line, y = 0. */
  readonly position: THREE.Vector3;
  /** Direction pointing OUT of the road through the wall. */
  readonly heading: number;
  readonly halfWidth: number;
}

export interface Bounds {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface TrackPiece {
  readonly id: number;
  readonly kind: PieceKind;
  /** Route distance range [start, end]. */
  readonly start: number;
  readonly end: number;
  readonly halfWidth: number;
  /** Centre-line primitives (1 for straight/curve/junction, 2 for S-bends). */
  readonly prims: readonly Prim[];
  readonly samples: PieceSamples;
  readonly junction: JunctionData | null;
  readonly stubs: readonly StubData[];
  readonly deadEnds: readonly DeadEnd[];
  /** Circle enclosing all drivable surface of this piece (route + square + stubs). */
  readonly bounds: Bounds;

  // ---- collision internals (used by Track) ----
  /** Circle enclosing the route centre line only. */
  readonly routeBounds: Bounds;
  /** Drivable tubes (non-junction pieces). */
  readonly tubes: readonly Prim[];
  /** Drivable rectangles (junction square + stubs). */
  readonly rects: readonly Rect[];
  /** Static walls (curbs, closed junction sides, stub ends, route start). */
  readonly walls: readonly Wall[];
  /** Wall across the start / end of the piece, active only when it is the first / last live piece. */
  readonly startCap: Wall;
  readonly endCap: Wall;
}
