import * as THREE from 'three';
import type { BikeModelId, BikeViewState, IBikeView } from '../../core/contracts';
import { clamp, damp, lerp, smoothstep, TAU } from '../../core/math';
import { getMaterial, getStarTexture } from './builder';
import { getBikeTemplate, getFlameGeometry, type BikeTemplate } from './bikeModels';
import {
  ARM_L1, ARM_L2, LEG_L1, LEG_L2, NECK, SHOULDER,
  getHelmetGeo, getRiderGeos, makeLimb, solveLimb, type Limb,
} from './rider';

const CRASH_TIME = 1.2;
const BRAKE_ON = new THREE.Color(0xff1a1a).multiplyScalar(2.2);
const BRAKE_OFF = new THREE.Color(0x4a0c0c);

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t) * (1 - t);

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _sh = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _foot = new THREE.Vector3();
const _hj = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _t2 = new THREE.Vector3();

/**
 * Player bike + rider. The controller moves `root` (position + rotation.y) only.
 * Internal hierarchy: root → visual (blink) → leanPivot (lean around the ground contact line)
 * → pitchPivot → { bikePivot → bikeModel, riderPivot → riderBody }.
 */
export class BikeView implements IBikeView {
  readonly root = new THREE.Group();
  private readonly visual = new THREE.Group();
  private readonly leanPivot = new THREE.Group();
  private readonly pitchPivot = new THREE.Group();
  private readonly bikePivot = new THREE.Group();
  private readonly bikeModel = new THREE.Group();
  private readonly riderPivot = new THREE.Group();
  private readonly riderBody = new THREE.Group();

  private readonly frameMesh: THREE.Mesh;
  private readonly frameGlowMesh: THREE.Mesh;
  private readonly brakeMesh: THREE.Mesh;
  private readonly brakeMat = new THREE.MeshBasicMaterial({ color: BRAKE_OFF.clone(), toneMapped: false });
  private readonly rearWheel: THREE.Mesh;
  private readonly frontWheel: THREE.Mesh;
  private readonly steerFrame = new THREE.Group();
  private readonly steerYaw = new THREE.Group();
  private readonly steerMesh: THREE.Mesh;
  private readonly steerGlowMesh: THREE.Mesh;
  private readonly flame: THREE.Mesh;

  private readonly torso = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly helmet: THREE.Mesh;
  private readonly arms: [Limb, Limb];
  private readonly legs: [Limb, Limb];
  private readonly shoes: [THREE.Mesh, THREE.Mesh];
  private readonly starGroup = new THREE.Group();
  private readonly stars: THREE.Sprite[] = [];

  private tpl!: BikeTemplate;
  private model: BikeModelId | null = null;
  private color = -1;

  private time = 0;
  private spinF = 0;
  private spinR = 0;
  private steerVis = 0;
  private pitch = 0;
  private bobPhase = 0;
  private land = 0;
  private wasAir = false;
  private tuck = 0;
  private stand = 0;
  private footDown = 1;
  private wave = 0;
  private headYaw = 0;
  private headPitch = 0;
  private lookTarget: THREE.Vector3 | null = null;
  private blinking = false;
  private lastSpeed = 0;

  private crashed = false;
  private crashT = 0;
  private readonly crashDir = new THREE.Vector3(0, 0, 1);
  private crashLean0 = 0;
  private tipSign = 1;
  private wheelSpinCrash = 0;

  constructor() {
    this.root.name = 'BikeView';
    this.root.add(this.visual);
    this.visual.add(this.leanPivot);
    this.leanPivot.add(this.pitchPivot);
    this.pitchPivot.add(this.bikePivot, this.riderPivot);
    this.bikePivot.add(this.bikeModel);
    this.riderPivot.add(this.riderBody);
    this.bikePivot.rotation.order = 'YXZ';
    this.riderPivot.rotation.order = 'YXZ';
    this.head.rotation.order = 'YXZ';

    const gloss = getMaterial('gloss');
    const glow = getMaterial('glow');
    const empty = new THREE.BufferGeometry();
    const mk = (mat: THREE.Material, cast: boolean): THREE.Mesh => {
      const m = new THREE.Mesh(empty, mat);
      m.castShadow = cast;
      return m;
    };
    this.frameMesh = mk(gloss, true);
    this.frameGlowMesh = mk(glow, false);
    this.brakeMesh = mk(this.brakeMat, false);
    this.rearWheel = mk(getMaterial('flat'), true);
    this.frontWheel = mk(getMaterial('flat'), true);
    this.steerMesh = mk(gloss, true);
    this.steerGlowMesh = mk(glow, false);
    this.flame = new THREE.Mesh(getFlameGeometry(), getMaterial('additive'));
    this.flame.visible = false;
    this.flame.renderOrder = 5;
    this.bikeModel.add(this.frameMesh, this.frameGlowMesh, this.brakeMesh, this.rearWheel, this.steerFrame, this.flame);
    this.steerFrame.add(this.steerYaw);
    this.steerYaw.add(this.steerMesh, this.steerGlowMesh, this.frontWheel);

    // rider
    const g = getRiderGeos();
    const smooth = getMaterial('smooth');
    const torsoMesh = new THREE.Mesh(g.torso, smooth);
    torsoMesh.castShadow = true;
    this.torso.add(torsoMesh);
    this.torso.add(this.head);
    this.head.position.set(NECK[0], NECK[1], NECK[2]);
    this.helmet = new THREE.Mesh(getHelmetGeo(0xffffff), gloss);
    this.helmet.castShadow = true;
    this.head.add(this.helmet);
    this.arms = [makeLimb(g.upperArm, g.foreArm, ARM_L1, ARM_L2), makeLimb(g.upperArm, g.foreArm, ARM_L1, ARM_L2)];
    this.legs = [makeLimb(g.thigh, g.shin, LEG_L1, LEG_L2), makeLimb(g.thigh, g.shin, LEG_L1, LEG_L2)];
    this.shoes = [new THREE.Mesh(g.shoe, smooth), new THREE.Mesh(g.shoe, smooth)];
    this.shoes[0].castShadow = this.shoes[1].castShadow = true;
    this.riderBody.add(this.torso, this.arms[0].upper, this.arms[1].upper, this.legs[0].upper, this.legs[1].upper, this.shoes[0], this.shoes[1]);

    // dazed stars
    const starTex = getStarTexture();
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.SpriteMaterial({ map: starTex, color: starTex ? 0xffffff : 0xffe14d, depthWrite: false, transparent: true });
      const sp = new THREE.Sprite(mat);
      sp.scale.setScalar(0.16);
      this.stars.push(sp);
      this.starGroup.add(sp);
    }
    this.starGroup.position.set(0, 0.42, 0);
    this.starGroup.visible = false;
    this.head.add(this.starGroup);

    this.setModel('street', 0x1e88e5);
    this.resetPose();
    this.update(0, { speed: 0, steer: 0, lean: 0, braking: false, nitro: false, airborne: false });
  }

  setModel(model: BikeModelId, color: number): void {
    if (model === this.model && color === this.color) return;
    this.model = model;
    this.color = color;
    const t = getBikeTemplate(model, color);
    this.tpl = t;
    const rig = t.rig;
    this.frameMesh.geometry = t.frame;
    this.frameGlowMesh.geometry = t.frameGlow;
    this.frameGlowMesh.visible = t.frameGlow.attributes.position.count > 0;
    this.brakeMesh.geometry = t.brake;
    this.rearWheel.geometry = t.wheelR;
    this.rearWheel.position.set(0, rig.rR, -rig.wb / 2);
    this.steerFrame.position.set(0, rig.headY, rig.headZ);
    this.steerFrame.rotation.set(-t.rake, 0, 0);
    this.steerMesh.geometry = t.steer;
    this.steerGlowMesh.geometry = t.steerGlow;
    this.steerGlowMesh.visible = t.steerGlow.attributes.position.count > 0;
    this.frontWheel.geometry = t.wheelF;
    this.frontWheel.position.set(0, -t.forkLen, 0);
    this.flame.position.set(rig.exhaust[0], rig.exhaust[1], rig.exhaust[2]);
    this.helmet.geometry = getHelmetGeo(color);
    if (!this.crashed) {
      this.riderPivot.position.set(rig.hip[0], rig.hip[1], rig.hip[2]);
      this.riderBody.position.set(-rig.hip[0], -rig.hip[1], -rig.hip[2]);
    }
  }

  update(dt: number, s: BikeViewState): void {
    this.time += dt;
    this.visual.visible = !this.blinking || Math.floor(this.time * 12) % 2 === 0;
    if (this.crashed) {
      this.updateCrash(dt);
      return;
    }
    const rig = this.tpl.rig;
    const speed = s.speed;
    const aSpeed = Math.abs(speed);
    this.lastSpeed = speed;

    // wheels
    this.spinR += (speed * dt) / rig.rR;
    this.spinF += (speed * dt) / rig.rF;
    this.spinR %= TAU;
    this.spinF %= TAU;
    this.rearWheel.rotation.x = this.spinR;
    this.frontWheel.rotation.x = this.spinF;

    // steering (positive steer = right = negative yaw)
    const steerMax = lerp(0.5, 0.1, clamp(aSpeed / 25, 0, 1));
    this.steerVis = damp(this.steerVis, -clamp(s.steer, -1, 1) * steerMax, 14, dt);
    this.steerYaw.rotation.y = this.steerVis;

    // foot down when stopped
    this.footDown = damp(this.footDown, aSpeed < 0.6 && !s.airborne ? 1 : 0, 8, dt);
    this.leanPivot.rotation.z = s.lean - 0.07 * this.footDown;

    // air pitch + landing squash
    if (this.wasAir && !s.airborne) this.land = 1;
    this.wasAir = s.airborne;
    this.land = Math.max(0, this.land - dt * 4);
    this.pitch = damp(this.pitch, s.airborne ? -0.1 : 0, 5, dt);
    this.pitchPivot.rotation.x = this.pitch;

    // suspension bob
    this.bobPhase += dt * (7 + aSpeed * 0.35);
    const k = clamp(aSpeed / 8, 0, 1);
    const bob = s.airborne ? 0 : (Math.sin(this.bobPhase) * 0.006 + Math.sin(this.bobPhase * 2.31) * 0.004) * k - Math.sin(this.land * Math.PI) * 0.05;
    this.bikeModel.position.y = bob;
    this.rearWheel.position.y = rig.rR - bob;
    this.frontWheel.position.y = -this.tpl.forkLen - bob;

    // brake light + nitro flame
    this.brakeMat.color.copy(s.braking ? BRAKE_ON : BRAKE_OFF);
    this.flame.visible = s.nitro;
    if (s.nitro) {
      const f = 0.8 + Math.random() * 0.45;
      this.flame.scale.set(0.85 + Math.random() * 0.3, 0.85 + Math.random() * 0.3, f * (1 + k * 0.4));
    }

    // rider
    if (s.horn && this.wave <= 0.3) this.wave = 1;
    this.wave = Math.max(0, this.wave - dt / 1.1);
    this.tuck = damp(this.tuck, s.nitro ? 1 : 0, 6, dt);
    this.stand = damp(this.stand, s.airborne ? 1 : 0, 8, dt);
    this.riderPivot.position.set(rig.hip[0], rig.hip[1], rig.hip[2]);
    this.riderPivot.rotation.set(0, 0, 0);
    this.riderBody.position.set(-rig.hip[0], -rig.hip[1] + bob, -rig.hip[2]);
    this.bikePivot.position.set(0, 0, 0);
    this.bikePivot.rotation.set(0, 0, 0);
    this.starGroup.visible = false;

    _hip.set(rig.hip[0], rig.hip[1] + 0.16 * this.stand - 0.02 * this.tuck, rig.hip[2] + 0.08 * this.stand - 0.05 * this.tuck);
    const lean = Math.min(1.05, rig.torsoLean + 0.32 * this.tuck + 0.12 * this.stand);
    this.poseTorso(_hip, lean, dt);

    // arms → grips
    this.steerFrame.updateMatrix();
    this.steerYaw.updateMatrix();
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      this.shoulder(side, _sh);
      _hand.copy(this.tpl.gripLocal);
      _hand.x *= side;
      _hand.applyMatrix4(this.steerYaw.matrix).applyMatrix4(this.steerFrame.matrix);
      if (side === 1 && this.wave > 0) {
        const w = smoothstep(0, 0.2, this.wave) * smoothstep(1, 0.8, this.wave);
        _t2.set(_sh.x + 0.2 + Math.sin(this.time * 18) * 0.08, _sh.y + 0.34, _sh.z + 0.12);
        _hand.lerp(_t2, w);
      }
      _pole.set(side * 0.8, -0.6, -0.3);
      solveLimb(this.arms[i], _sh, _hand, _pole);
    }

    // legs → pegs (left foot goes down when stopped)
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      _hj.set(_hip.x + side * 0.11, _hip.y - 0.02, _hip.z);
      _foot.set(side * rig.foot[0], rig.foot[1], rig.foot[2]);
      if (side === 1 && this.footDown > 0.001) {
        _t2.set(0.36, 0.07, rig.foot[2] + 0.06);
        _foot.lerp(_t2, this.footDown);
      }
      this.placeLeg(i, _hj, _foot, _pole.set(side * 0.1, 0, 1));
    }
  }

  crash(dir: THREE.Vector3): void {
    if (this.crashed) return;
    this.crashed = true;
    this.crashT = 0;
    const yaw = this.root.rotation.y;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const lx = dir.x * c - dir.z * sn;
    const lz = dir.x * sn + dir.z * c;
    const len = Math.hypot(lx, lz);
    if (len > 1e-4) this.crashDir.set(lx / len, 0, lz / len);
    else this.crashDir.set(0, 0, 1);
    this.crashLean0 = this.leanPivot.rotation.z;
    this.tipSign = Math.abs(this.crashLean0) > 0.05 ? Math.sign(this.crashLean0) : Math.random() < 0.5 ? -1 : 1;
    this.wheelSpinCrash = this.lastSpeed;
    this.flame.visible = false;
    this.brakeMat.color.copy(BRAKE_OFF);
    this.wave = 0;
  }

  resetPose(): void {
    this.crashed = false;
    this.crashT = 0;
    this.leanPivot.rotation.set(0, 0, 0);
    this.pitchPivot.rotation.set(0, 0, 0);
    this.pitch = 0;
    this.bikePivot.position.set(0, 0, 0);
    this.bikePivot.rotation.set(0, 0, 0);
    const rig = this.tpl.rig;
    this.riderPivot.position.set(rig.hip[0], rig.hip[1], rig.hip[2]);
    this.riderPivot.rotation.set(0, 0, 0);
    this.riderBody.position.set(-rig.hip[0], -rig.hip[1], -rig.hip[2]);
    this.head.rotation.set(0, 0, 0);
    this.headYaw = 0;
    this.headPitch = 0;
    this.starGroup.visible = false;
    this.flame.visible = false;
    this.wave = 0;
    this.land = 0;
    this.visual.visible = true;
  }

  setBlink(on: boolean): void {
    this.blinking = on;
    if (!on) this.visual.visible = true;
  }

  lookAt(target: THREE.Vector3 | null): void {
    if (target) (this.lookTarget ??= new THREE.Vector3()).copy(target);
    else this.lookTarget = null;
  }

  /* ---------------------------------------------------------------- */

  private poseTorso(hip: THREE.Vector3, lean: number, dt: number): void {
    let yaw = 0;
    let pitch = 0;
    if (this.lookTarget && !this.crashed) {
      this.riderBody.updateWorldMatrix(true, false);
      _v.copy(this.lookTarget);
      this.riderBody.worldToLocal(_v);
      const dx = _v.x - hip.x;
      const dz = _v.z - hip.z;
      const dy = _v.y - (hip.y + 0.75);
      yaw = clamp(Math.atan2(dx, dz), -1.35, 1.35);
      pitch = clamp(-Math.atan2(dy, Math.hypot(dx, dz)), -0.4, 0.4);
    }
    this.headYaw = damp(this.headYaw, yaw, 6, dt);
    this.headPitch = damp(this.headPitch, pitch, 6, dt);
    this.torso.position.copy(hip);
    this.torso.rotation.set(lean, this.headYaw * 0.25, 0);
    this.head.rotation.set(-lean * 0.8 + this.headPitch, this.headYaw * 0.75, 0);
  }

  private shoulder(side: number, out: THREE.Vector3): THREE.Vector3 {
    this.torso.updateMatrix();
    return out.set(SHOULDER[0] * side, SHOULDER[1], SHOULDER[2]).applyMatrix4(this.torso.matrix);
  }

  private placeLeg(i: number, hipJoint: THREE.Vector3, foot: THREE.Vector3, pole: THREE.Vector3): void {
    _w.set(foot.x, foot.y + 0.085, foot.z - 0.03);
    solveLimb(this.legs[i], hipJoint, _w, pole);
    // shoe sits at the end of the shin
    const shoe = this.shoes[i];
    this.legs[i].lower.updateMatrix();
    this.legs[i].upper.updateMatrix();
    _v.set(0, -LEG_L2, 0).applyMatrix4(this.legs[i].lower.matrix).applyMatrix4(this.legs[i].upper.matrix);
    shoe.position.copy(_v);
  }

  private updateCrash(dt: number): void {
    const t = (this.crashT += dt);
    const rig = this.tpl.rig;
    const d = this.crashDir;
    this.leanPivot.rotation.z = 0;
    this.pitch = damp(this.pitch, 0, 8, dt);
    this.pitchPivot.rotation.x = this.pitch;

    // bike slides and tips onto its side
    const kb = easeOut(Math.min(t / 1.0, 1));
    const tilt = lerp(this.crashLean0, this.tipSign * 1.32, smoothstep(0, 0.45, t));
    this.bikePivot.position.set(d.x * 2.2 * kb, 0.17 * Math.abs(Math.sin(tilt)), d.z * 2.2 * kb);
    this.bikePivot.rotation.set(0, this.tipSign * 0.6 * kb, tilt);
    this.bikeModel.position.y = 0;
    this.wheelSpinCrash = damp(this.wheelSpinCrash, 0, 1.5, dt);
    this.spinR += (this.wheelSpinCrash * dt) / rig.rR;
    this.spinF += (this.wheelSpinCrash * dt * 0.6) / rig.rF;
    this.rearWheel.rotation.x = this.spinR;
    this.frontWheel.rotation.x = this.spinF;
    this.steerYaw.rotation.y = damp(this.steerYaw.rotation.y, this.tipSign * 0.45, 6, dt);

    // rider flung forward, rolls, sits up
    const kr = Math.min(t / 0.95, 1);
    const dist = 3.2 * (1 - (1 - kr) * (1 - kr));
    let y: number;
    if (t < 0.45) {
      const u = t / 0.45;
      y = lerp(rig.hip[1], 0.32, u) + 3.2 * u * (1 - u) * 0.75;
    } else if (t < 0.95) {
      y = 0.32 + 0.06 * Math.abs(Math.sin((t - 0.45) * 12));
    } else {
      y = lerp(0.32, 0.17, smoothstep(0.95, 1.2, t));
    }
    const roll = TAU * smoothstep(0.02, 0.95, t);
    const yawDir = Math.atan2(d.x, d.z) * smoothstep(0, 0.3, t);
    this.riderPivot.position.set(rig.hip[0] + d.x * dist, y, rig.hip[2] + d.z * dist);
    this.riderPivot.rotation.set(roll, yawDir, 0);
    this.riderBody.position.set(-rig.hip[0], -rig.hip[1], -rig.hip[2]);

    // limb poses (riderBody space, hip fixed at rig.hip)
    const wStar = 1 - smoothstep(0.3, 0.45, t);
    const wSit = smoothstep(0.9, CRASH_TIME, t);
    const wTuck = Math.max(0, 1 - wStar - wSit);
    _hip.set(rig.hip[0], rig.hip[1], rig.hip[2]);
    const lean = 0.1 * wStar + 1.0 * wTuck - 0.25 * wSit;
    this.torso.position.copy(_hip);
    this.torso.rotation.set(lean, 0, 0);
    const dazed = t > 1.0;
    if (dazed) {
      this.head.rotation.set(0.12 * Math.sin(t * 2.3) - lean * 0.5, 0.25 * Math.sin(t * 1.7), 0.18 * Math.sin(t * 3.1));
    } else {
      this.head.rotation.set(-lean * 0.6, 0, 0);
    }
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? 1 : -1;
      this.shoulder(side, _sh);
      _hand.set(_sh.x + side * 0.45, _sh.y + 0.25, _sh.z + 0.1).multiplyScalar(wStar);
      _hand.addScaledVector(_t2.set(_hip.x + side * 0.16, _hip.y + 0.15, _hip.z + 0.32), wTuck);
      _hand.addScaledVector(_t2.set(_hip.x + side * 0.26, _hip.y - 0.13, _hip.z - 0.3), wSit);
      _pole.set(side * 0.6, -0.2 * wStar + 0.2 * wSit, -0.5);
      solveLimb(this.arms[i], _sh, _hand, _pole);

      _hj.set(_hip.x + side * 0.11, _hip.y - 0.02, _hip.z);
      _foot.set(_hj.x + side * 0.3, _hj.y - 0.78, _hj.z - 0.15).multiplyScalar(wStar);
      _foot.addScaledVector(_t2.set(_hj.x + side * 0.04, _hj.y - 0.22, _hj.z + 0.3), wTuck);
      _foot.addScaledVector(_t2.set(_hj.x + side * 0.12, _hj.y - 0.16, _hj.z + 0.76), wSit);
      _pole.set(side * 0.3, 0.3 + 0.7 * wSit, 1 - 0.6 * wSit);
      this.placeLeg(i, _hj, _foot, _pole);
    }

    // stars circle the head once dazed
    this.starGroup.visible = dazed;
    if (dazed) {
      const pop = Math.min(1, (t - 1.0) / 0.2);
      for (let i = 0; i < this.stars.length; i++) {
        const a = this.time * 4 + (i / this.stars.length) * TAU;
        const sp = this.stars[i];
        sp.position.set(Math.cos(a) * 0.24, Math.sin(a * 2) * 0.03, Math.sin(a) * 0.24);
        sp.scale.setScalar(0.16 * pop);
        sp.material.rotation = a;
      }
    }
  }
}
