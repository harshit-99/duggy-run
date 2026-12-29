/**
 * Keeps road pieces apart. Every committed piece contributes centre points tagged with
 * a "graph position" (route distance + offset along a stub). Two points conflict when they
 * are spatially closer than `minDist` while being far apart along the road network
 * (graph distance > `graphFactor · minDist`), i.e. two unrelated roads come too close.
 */
export class OverlapValidator {
  private readonly grid = new Map<number, number[]>();
  /** Flat [x, z, routeDistance, branchOffset] tuples. */
  private readonly pts: number[] = [];
  private readonly minDist2: number;
  private readonly graphMin: number;

  constructor(
    private readonly cell: number,
    minDist: number,
    graphFactor: number,
  ) {
    this.minDist2 = minDist * minDist;
    this.graphMin = minDist * graphFactor;
  }

  private key(cx: number, cz: number): number {
    return (cx + 0x8000) * 0x10000 + (cz + 0x8000);
  }

  /** `cand` is a flat [x, z, d, off] array. */
  conflicts(cand: readonly number[]): boolean {
    const { cell, pts } = this;
    for (let i = 0; i < cand.length; i += 4) {
      const x = cand[i];
      const z = cand[i + 1];
      const d = cand[i + 2];
      const o = cand[i + 3];
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gz = cz - 1; gz <= cz + 1; gz++) {
          const list = this.grid.get(this.key(gx, gz));
          if (!list) continue;
          for (const j of list) {
            const dx = pts[j] - x;
            const dz = pts[j + 1] - z;
            if (dx * dx + dz * dz >= this.minDist2) continue;
            if (Math.abs(pts[j + 2] - d) + pts[j + 3] + o > this.graphMin) return true;
          }
        }
      }
    }
    return false;
  }

  add(cand: readonly number[]): void {
    for (let i = 0; i < cand.length; i += 4) {
      const j = this.pts.length;
      this.pts.push(cand[i], cand[i + 1], cand[i + 2], cand[i + 3]);
      const k = this.key(Math.floor(cand[i] / this.cell), Math.floor(cand[i + 1] / this.cell));
      let list = this.grid.get(k);
      if (!list) this.grid.set(k, (list = []));
      list.push(j);
    }
  }
}
