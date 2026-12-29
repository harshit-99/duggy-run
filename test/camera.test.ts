import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { CameraContext, PlayerState } from '../src/core/contracts';
import { CameraRig, CHASE_PRESETS } from '../src/render/camera/CameraRig';

function makePlayer(heading: number, speed: number): PlayerState {
  return {
    position: new THREE.Vector3(10, 0, 5),
    heading,
    velocity: new THREE.Vector3(Math.sin(heading) * speed, 0, Math.cos(heading) * speed),
    speed,
    routeDistance: 0,
    lateral: 0,
    steer: 0,
    lean: 0,
    throttle: 1,
    braking: false,
    airborne: false,
    crashed: false,
    invulnerable: false,
    nitro: 1,
    nitroActive: false,
  };
}

function ctxFor(p: PlayerState): CameraContext {
  const f = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
  return { player: p, dogPosition: p.position.clone().addScaledVector(f, 8), dogHeading: p.heading + Math.PI };
}

/** Move the player along its heading and update the rig for `frames` frames. */
function drive(rig: CameraRig, ctx: CameraContext, frames: number, dt = 1 / 60): void {
  const p = ctx.player;
  for (let i = 0; i < frames; i++) {
    p.position.addScaledVector(p.velocity, dt);
    rig.update(dt, ctx);
  }
}

function behindAmount(rig: CameraRig, p: PlayerState): { back: number; side: number; up: number } {
  const f = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
  const r = new THREE.Vector3(-Math.cos(p.heading), 0, Math.sin(p.heading));
  const rel = rig.camera.position.clone().sub(p.position);
  return { back: -rel.dot(f), side: rel.dot(r), up: rel.y };
}

describe('CameraRig', () => {
  it('chase mode stays behind and above the bike, looking along its heading', () => {
    const rig = new CameraRig(16 / 9);
    const p = makePlayer(0.7, 20);
    const ctx = ctxFor(p);
    drive(rig, ctx, 180);
    const b = behindAmount(rig, p);
    expect(b.back).toBeGreaterThan(3.5);
    expect(b.back).toBeLessThan(8);
    expect(Math.abs(b.side)).toBeLessThan(0.5);
    expect(b.up).toBeGreaterThan(1.2);
    const dir = rig.camera.getWorldDirection(new THREE.Vector3());
    const f = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
    expect(dir.dot(f)).toBeGreaterThan(0.85);
    // speed widens the FOV
    expect(rig.camera.fov).toBeGreaterThan(64);
  });

  it('follows a turning bike with a slight yaw lag and stays above the ground', () => {
    const rig = new CameraRig(16 / 9);
    const p = makePlayer(0, 15);
    const ctx = ctxFor(p);
    drive(rig, ctx, 30);
    const dt = 1 / 60;
    for (let i = 0; i < 90; i++) {
      p.heading -= 1.2 * dt; // turning right
      p.velocity.set(Math.sin(p.heading) * 15, 0, Math.cos(p.heading) * 15);
      p.position.addScaledVector(p.velocity, dt);
      rig.update(dt, ctx);
      expect(rig.camera.position.y).toBeGreaterThanOrEqual(0.5);
    }
    const b = behindAmount(rig, p);
    expect(b.back).toBeGreaterThan(3);
    // yaw lags the heading: the camera trails along the earlier (more leftward) heading,
    // which puts it slightly to the bike's right during a right turn – but only slightly
    expect(b.side).toBeGreaterThan(0.1);
    expect(b.side).toBeLessThan(2.5);
  });

  it('cycles chase presets (near → far → hood)', () => {
    const rig = new CameraRig(16 / 9);
    const p = makePlayer(0, 0);
    const ctx = ctxFor(p);
    drive(rig, ctx, 120);
    const near = behindAmount(rig, p).back;
    rig.cycleChaseView();
    expect(rig.chaseView).toBe('far');
    drive(rig, ctx, 240);
    const far = behindAmount(rig, p).back;
    rig.cycleChaseView();
    drive(rig, ctx, 240);
    const hood = behindAmount(rig, p).back;
    expect(near).toBeCloseTo(CHASE_PRESETS[0].back, 0);
    expect(far).toBeGreaterThan(near + 2);
    expect(hood).toBeLessThan(1.5);
  });

  it('blends smoothly between modes and cut() snaps', () => {
    const rig = new CameraRig(16 / 9);
    const p = makePlayer(0, 0);
    const ctx = ctxFor(p);
    drive(rig, ctx, 60);
    const before = rig.camera.position.clone();
    rig.setMode('introDog');
    rig.update(1 / 60, ctx);
    expect(rig.camera.position.distanceTo(before)).toBeLessThan(0.5);
    drive(rig, ctx, 60);
    // close, low shot of the dog
    expect(rig.camera.position.distanceTo(ctx.dogPosition)).toBeLessThan(3);
    expect(rig.camera.position.y).toBeLessThan(1);

    rig.setMode('orbit');
    rig.cut();
    const d = rig.camera.position.clone().sub(p.position);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(7, 1);
    expect(d.y).toBeCloseTo(3, 1);

    for (const mode of ['introBiker', 'caught', 'chase'] as const) {
      rig.setMode(mode);
      drive(rig, ctx, 60);
      const c = rig.camera.position;
      expect(Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z)).toBe(true);
      expect(c.y).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('intro + menu shots frame dog and biker and stay over the road (game layout)', () => {
    // Route along +Z (right = -X). Biker at lateral -3.5, dog 7.5 m ahead at lateral -5.2 facing back.
    const p = makePlayer(0, 0);
    p.position.set(3.5, 0, 40);
    p.lateral = -3.5;
    const ctx: CameraContext = { player: p, dogPosition: new THREE.Vector3(5.2, 0, 47.5), dogHeading: Math.PI };
    const lateralOf = (v: THREE.Vector3) => -v.x;
    const inView = (rig: CameraRig, pt: THREE.Vector3) => {
      rig.camera.updateMatrixWorld();
      const ndc = pt.clone().project(rig.camera);
      return Math.abs(ndc.x) < 0.95 && Math.abs(ndc.y) < 0.95 && ndc.z < 1;
    };
    for (const aspect of [16 / 9, 4 / 3]) {
      const rig = new CameraRig(aspect);
      rig.setMode('introDog');
      rig.cut();
      drive(rig, ctx, 60);
      expect(rig.camera.position.distanceTo(ctx.dogPosition)).toBeLessThan(2.8);
      expect(Math.abs(lateralOf(rig.camera.position))).toBeLessThan(7);
      expect(inView(rig, ctx.dogPosition.clone().add(new THREE.Vector3(0, 0.5, -0.35)))).toBe(true);
      expect(inView(rig, p.position.clone().add(new THREE.Vector3(0, 1.2, 0)))).toBe(true);

      rig.setMode('introBiker');
      rig.cut();
      expect(Math.abs(lateralOf(rig.camera.position))).toBeLessThan(7);
      expect(rig.camera.position.z).toBeGreaterThan(p.position.z + 1.5); // in front of the rider
      expect(inView(rig, p.position.clone().add(new THREE.Vector3(0, 1.3, 0)))).toBe(true);

      rig.setMode('orbit');
      rig.cut();
      for (let i = 0; i < 60 * 40; i++) {
        rig.update(1 / 60, ctx);
        expect(Math.abs(lateralOf(rig.camera.position))).toBeLessThan(7.2);
      }
    }
  });

  it('shake decays and resize updates the aspect', () => {
    const rig = new CameraRig(16 / 9);
    const p = makePlayer(0, 0);
    const ctx = ctxFor(p);
    drive(rig, ctx, 60);
    const rest = rig.camera.position.clone();
    rig.shake(1);
    drive(rig, ctx, 3);
    expect(rig.camera.position.distanceTo(rest)).toBeGreaterThan(0.005);
    drive(rig, ctx, 120);
    expect(rig.camera.position.distanceTo(rest)).toBeLessThan(0.01);
    rig.resize(800, 600);
    expect(rig.camera.aspect).toBeCloseTo(800 / 600);
  });
});
