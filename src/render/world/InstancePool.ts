import * as THREE from 'three';

const _hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const _white = new THREE.Color(1, 1, 1);

/**
 * Fixed-capacity InstancedMesh with slot allocation, so repeated props (trees, lamps) of all
 * road pieces share one draw call. Freed slots are collapsed to zero scale and reused.
 */
export class InstancePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly free: number[] = [];
  private high = 0;
  private dirty = false;
  private colorDirty = false;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, readonly capacity: number, name: string) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = name;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** Returns the slot, or -1 when full. */
  add(matrix: THREE.Matrix4, color?: THREE.Color): number {
    let id: number;
    if (this.free.length) id = this.free.pop()!;
    else if (this.high < this.capacity) id = this.high++;
    else return -1;
    this.mesh.setMatrixAt(id, matrix);
    this.mesh.setColorAt(id, color ?? _white);
    this.colorDirty = true;
    this.mesh.count = this.high;
    this.dirty = true;
    return id;
  }

  remove(id: number): void {
    if (id < 0) return;
    this.mesh.setMatrixAt(id, _hidden);
    this.free.push(id);
    this.dirty = true;
  }

  clear(): void {
    this.free.length = 0;
    this.high = 0;
    this.mesh.count = 0;
  }

  /** Upload changes (call once per frame). */
  flush(): void {
    if (this.dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.dirty = false;
    }
    if (this.colorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
      this.colorDirty = false;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
