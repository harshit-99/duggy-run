import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { BikeModelId, DogMode, ObstacleKind } from '../src/core/contracts';
import { OBSTACLE_SIZES } from '../src/core/sizes';
import { BikeView, DogView, createObstacleModel, createPickupModel, disposeObject } from '../src/render/entities';

const KINDS = Object.keys(OBSTACLE_SIZES) as ObstacleKind[];

/** Vertex-precise bounds (world space), skipping invisible meshes and ones flagged ignoreBounds. */
function boundsOf(obj: THREE.Object3D): THREE.Box3 {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  obj.traverse((o) => {
    let p: THREE.Object3D | null = o;
    while (p) {
      if (p.userData.ignoreBounds || !p.visible) return;
      p = p.parent;
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  });
  return box;
}

function triangles(obj: THREE.Object3D): number {
  let n = 0;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.visible) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
  });
  return n;
}

function assertFinite(obj: THREE.Object3D): void {
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    for (const e of o.matrixWorld.elements) expect(Number.isFinite(e)).toBe(true);
  });
}

describe('obstacle models', () => {
  for (const kind of KINDS) {
    it(`${kind} matches OBSTACLE_SIZES and animates`, () => {
      const size = OBSTACLE_SIZES[kind];
      for (let v = 0; v < 6; v++) {
        const obj = createObstacleModel(kind, v);
        expect(obj.userData.kind).toBe(kind);
        const b = boundsOf(obj);
        const s = b.getSize(new THREE.Vector3());
        const c = b.getCenter(new THREE.Vector3());
        expect(s.z, `${kind}:${v} length`).toBeGreaterThan(size.length * 0.85);
        expect(s.z, `${kind}:${v} length`).toBeLessThan(size.length * 1.15);
        expect(s.x, `${kind}:${v} width`).toBeGreaterThan(size.width * 0.85);
        expect(s.x, `${kind}:${v} width`).toBeLessThan(size.width * 1.15);
        if (kind !== 'puddle' && kind !== 'pothole') {
          expect(b.max.y, `${kind}:${v} height`).toBeGreaterThan(size.height * 0.85);
          expect(b.max.y, `${kind}:${v} height`).toBeLessThan(size.height * 1.15);
        } else {
          expect(b.max.y).toBeLessThan(0.08);
        }
        expect(b.min.y, `${kind}:${v} sits on the ground`).toBeGreaterThan(-0.02);
        expect(b.min.y).toBeLessThan(0.05);
        expect(Math.abs(c.x), `${kind}:${v} centred X`).toBeLessThan(size.width * 0.1);
        expect(Math.abs(c.z), `${kind}:${v} centred Z`).toBeLessThan(size.length * 0.1);
        const upd = obj.userData.update as ((dt: number, speed?: number) => void) | undefined;
        if (upd) {
          for (let i = 0; i < 30; i++) upd(1 / 60, 8);
          upd(1 / 60, 0);
        }
        assertFinite(obj);
      }
    });
  }

  it('animated kinds expose userData.update', () => {
    for (const kind of ['car', 'parkedCar', 'autoRickshaw', 'bus', 'cow', 'roadblock'] as ObstacleKind[]) {
      expect(typeof createObstacleModel(kind).userData.update).toBe('function');
    }
  });

  it('car wheels spin with speed and stay put when parked', () => {
    const car = createObstacleModel('car', 1);
    const wheels = car.children.filter((c) => (c as THREE.Mesh).isMesh && c.position.y > 0.2);
    expect(wheels.length).toBe(2);
    car.userData.update(0.1, 0);
    expect(wheels[0].rotation.x).toBe(0);
    car.userData.update(0.1, 10);
    expect(wheels[0].rotation.x).not.toBe(0);
  });

  it('ramp rises towards +Z', () => {
    const ramp = createObstacleModel('ramp') as THREE.Mesh;
    const pos = ramp.geometry.attributes.position;
    let lowMax = -Infinity;
    let highMax = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const y = pos.getY(i);
      if (z < -1.7) lowMax = Math.max(lowMax, y);
      if (z > 1.7) highMax = Math.max(highMax, y);
    }
    expect(lowMax).toBeLessThan(0.25);
    expect(highMax).toBeGreaterThan(1.1);
  });

  it('shares geometry between instances and handles odd variants', () => {
    const a = createObstacleModel('cone') as THREE.Mesh;
    const b = createObstacleModel('cone') as THREE.Mesh;
    expect(a).not.toBe(b);
    expect(a.geometry).toBe(b.geometry);
    expect(() => createObstacleModel('cow', 0.37)).not.toThrow();
    expect(() => createObstacleModel('car', -5)).not.toThrow();
    expect(() => createObstacleModel('bus', 1e9)).not.toThrow();
    disposeObject(a);
    expect(b.geometry.attributes.position.count).toBeGreaterThan(0);
  });

  it('stays within a sane triangle budget', () => {
    const budget: Partial<Record<ObstacleKind, number>> = { cone: 400, car: 4000, bus: 3000, cow: 3000, fruitCart: 6000 };
    for (const [k, max] of Object.entries(budget)) {
      expect(triangles(createObstacleModel(k as ObstacleKind, 1)), k).toBeLessThan(max!);
    }
  });
});

describe('pickups', () => {
  it('coin and nitro are centred and animate', () => {
    for (const kind of ['coin', 'nitro'] as const) {
      const p = createPickupModel(kind);
      const b = boundsOf(p);
      const s = b.getSize(new THREE.Vector3());
      if (kind === 'coin') {
        expect(s.x).toBeGreaterThan(0.6);
        expect(s.x).toBeLessThan(0.8);
        expect(s.y).toBeGreaterThan(0.6);
        expect(s.z).toBeLessThan(0.15);
      }
      expect(Math.abs(b.getCenter(new THREE.Vector3()).y)).toBeLessThan(0.15);
      for (let i = 0; i < 20; i++) p.userData.update(1 / 60);
      assertFinite(p);
    }
  });
});

describe('BikeView', () => {
  const models: BikeModelId[] = ['scooter', 'street', 'dirt', 'sport'];

  it('builds every model ~2 m long with the origin between the wheels', () => {
    const v = new BikeView();
    for (const m of models) {
      v.setModel(m, 0xff3300);
      v.update(1 / 60, { speed: 10, steer: 0, lean: 0, braking: false, nitro: false, airborne: false });
      const b = boundsOf(v.root);
      const s = b.getSize(new THREE.Vector3());
      expect(s.z, m).toBeGreaterThan(1.6);
      expect(s.z, m).toBeLessThan(2.5);
      expect(b.min.y, m).toBeGreaterThan(-0.05);
      expect(b.max.y, m).toBeLessThan(2.0);
      expect(Math.abs(b.getCenter(new THREE.Vector3()).z), m).toBeLessThan(0.35);
    }
  });

  it('runs through riding, horn, air, crash and reset without NaNs', () => {
    const v = new BikeView();
    const target = new THREE.Vector3(3, 0.5, 8);
    for (const m of models) {
      v.setModel(m, 0x22aa44);
      v.root.position.set(1, 0, 2);
      v.root.rotation.y = 0.7;
      v.lookAt(target);
      for (let i = 0; i < 90; i++) {
        v.update(1 / 60, {
          speed: i < 10 ? 0 : 20,
          steer: Math.sin(i * 0.1),
          lean: Math.sin(i * 0.1) * 0.5,
          braking: i % 20 < 5,
          nitro: i > 40 && i < 60,
          airborne: i > 60 && i < 75,
          horn: i === 30,
        });
      }
      v.lookAt(null);
      assertFinite(v.root);
      v.crash(new THREE.Vector3(Math.sin(0.7), 0, Math.cos(0.7)));
      for (let i = 0; i < 100; i++) v.update(1 / 60, { speed: 0, steer: 0, lean: 0, braking: false, nitro: false, airborne: false });
      assertFinite(v.root);
      v.resetPose();
      v.setBlink(true);
      v.update(1 / 60, { speed: 5, steer: 0, lean: 0, braking: false, nitro: false, airborne: false });
      v.setBlink(false);
      expect(v.root.children[0].visible).toBe(true);
      assertFinite(v.root);
    }
  });

  it('keeps hands near the grips while riding', () => {
    const v = new BikeView();
    v.setModel('street', 0x3366ff);
    for (let i = 0; i < 30; i++) v.update(1 / 60, { speed: 12, steer: 0.5, lean: 0.2, braking: false, nitro: false, airborne: false });
    // compare the glove position (end of forearm) to the handlebar region of the bike
    v.root.updateMatrixWorld(true);
    const ends: THREE.Vector3[] = [];
    v.root.traverse((o) => {
      if (o.type === 'Group' && o.children.length === 1 && o.position.y === -0.33) {
        ends.push(new THREE.Vector3(0, -0.31, 0).applyMatrix4(o.matrixWorld));
      }
    });
    expect(ends.length).toBe(2);
    for (const e of ends) {
      expect(e.y).toBeGreaterThan(0.9);
      expect(e.y).toBeLessThan(1.3);
      expect(e.z).toBeGreaterThan(0.0);
    }
  });
});

describe('DogView', () => {
  it('has Indie proportions', () => {
    const d = new DogView();
    d.update(0, { speed: 0, turn: 0, mode: 'idle' });
    const b = boundsOf(d.root);
    const s = b.getSize(new THREE.Vector3());
    expect(s.z).toBeGreaterThan(0.75);
    expect(s.z).toBeLessThan(1.1);
    expect(b.min.y).toBeGreaterThan(-0.06);
    expect(b.max.y).toBeLessThan(1.25);
  });

  it('keeps paws on (not under) the road while galloping', () => {
    const d = new DogView();
    for (const mode of ['run', 'sprint', 'tired', 'escaped'] as DogMode[]) {
      for (let i = 0; i < 90; i++) {
        d.update(1 / 60, { speed: 18, turn: 0, mode });
        expect(boundsOf(d.root).min.y, mode).toBeGreaterThan(-0.03);
      }
    }
  });

  it('animates every mode, barks and sits without NaNs', () => {
    const d = new DogView();
    const modes: DogMode[] = ['idle', 'bark', 'run', 'sprint', 'tired', 'jump', 'caught', 'escaped'];
    for (const mode of modes) {
      if (mode === 'bark') d.bark(0.8);
      for (let i = 0; i < 60; i++) d.update(1 / 60, { speed: mode === 'idle' || mode === 'caught' || mode === 'bark' ? 0 : 18, turn: Math.sin(i * 0.2), mode });
      assertFinite(d.root);
    }
    d.bark();
    d.update(0.1, { speed: 0, turn: 0, mode: 'bark' });
    expect(d.root.children.some((c) => (c as THREE.Sprite).isSprite && c.visible)).toBe(true);
    for (let i = 0; i < 120; i++) d.update(1 / 60, { speed: 0, turn: 0, mode: 'idle' });
    expect(d.root.children.some((c) => (c as THREE.Sprite).isSprite && c.visible)).toBe(false);
  });
});
