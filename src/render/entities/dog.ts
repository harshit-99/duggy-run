import * as THREE from 'three';
import type { DogMode, DogViewState, IDogView } from '../../core/contracts';
import { clamp, damp, lerp, smoothstep, TAU } from '../../core/math';
import { getHeartTexture, getMaterial, getWoofTexture } from './builder';
import { DOG_RIG, getDogGeos } from './dogModel';

interface Pose {
  bodyY: number;
  bodyPitch: number;
  bodyRoll: number;
  bodyYaw: number;
  stretch: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  jaw: number;
  tongue: number;
  earPitch: number;
  earSpread: number;
  tailBase: number;
  tailCurl: number;
  tailYaw: number;
  /** upper/lower x-rotation for FL, FR, RL, RR. */
  legs: number[];
}

const newPose = (): Pose => ({
  bodyY: DOG_RIG.bodyY,
  bodyPitch: 0,
  bodyRoll: 0,
  bodyYaw: 0,
  stretch: 1,
  headPitch: 0,
  headYaw: 0,
  headRoll: 0,
  jaw: 0.05,
  tongue: 0,
  earPitch: 0,
  earSpread: 0,
  tailBase: -0.5,
  tailCurl: 0.9,
  tailYaw: 0,
  legs: [0, 0, 0, 0, -0.3, 0.5, -0.3, 0.5],
});

const SCALAR_KEYS = [
  'bodyY', 'bodyPitch', 'bodyRoll', 'bodyYaw', 'stretch', 'headPitch', 'headYaw', 'headRoll',
  'jaw', 'tongue', 'earPitch', 'earSpread', 'tailBase', 'tailCurl', 'tailYaw',
] as const;

const easeOutBack = (x: number): number => {
  const c1 = 2.4;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

const BUBBLE_W = 1.4;
const BUBBLE_H = BUBBLE_W * (320 / 512);

interface Heart {
  sprite: THREE.Sprite;
  life: number;
  x: number;
  z: number;
}

/**
 * Duggy, the Indie street dog. Built facing +Z, origin between the paws on the ground.
 * ~0.9 m long, ~0.6 m at the shoulder. All animation is procedural (see update()).
 */
export class DogView implements IDogView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly jaw = new THREE.Group();
  private readonly tongue: THREE.Mesh;
  private readonly ears: [THREE.Group, THREE.Group];
  private readonly legs: { upper: THREE.Group; lower: THREE.Group }[] = [];
  private readonly tail: THREE.Group[] = [];
  private readonly bubble: THREE.Sprite;
  private readonly bubbleMat: THREE.SpriteMaterial;
  private readonly hearts: Heart[] = [];

  private readonly cur = newPose();
  private readonly tgt = newPose();
  private time = 0;
  private phase = 0;
  private modeTime = 0;
  private mode: DogMode = 'idle';
  private bubbleT = -1;
  private bubbleDur = 1;
  private heartTimer = 0;
  private lookBack = 1;

  constructor() {
    this.root.name = 'DogView';
    const g = getDogGeos();
    const fur = getMaterial('fur');
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material = fur, cast = true): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast;
      return m;
    };

    this.root.add(this.body);
    this.body.position.y = DOG_RIG.bodyY;
    this.body.rotation.order = 'YXZ';
    this.body.add(mk(g.body));

    this.head.position.set(...DOG_RIG.neck);
    this.head.rotation.order = 'YXZ';
    this.body.add(this.head);
    this.head.add(mk(g.head), mk(g.headGlow, getMaterial('glow'), false));
    this.jaw.position.set(...DOG_RIG.jaw);
    this.head.add(this.jaw);
    this.jaw.add(mk(g.jaw));
    this.tongue = mk(g.tongue, getMaterial('smooth'), false);
    this.tongue.position.set(0, 0.012, 0.09);
    this.tongue.rotation.x = 0.55;
    this.jaw.add(this.tongue);

    const earL = new THREE.Group();
    const earR = new THREE.Group();
    earL.position.set(DOG_RIG.earL[0], DOG_RIG.earL[1], DOG_RIG.earL[2]);
    earR.position.set(-DOG_RIG.earL[0], DOG_RIG.earL[1], DOG_RIG.earL[2]);
    earL.add(mk(g.ear));
    earR.add(mk(g.ear));
    this.head.add(earL, earR);
    this.ears = [earL, earR];

    for (let i = 0; i < 4; i++) {
      const upper = new THREE.Group();
      const lower = new THREE.Group();
      const p = DOG_RIG.legs[i];
      upper.position.set(p[0], p[1], p[2]);
      upper.add(mk(i < 2 ? g.frontUpper : g.rearUpper));
      lower.position.set(0, -DOG_RIG.upperLen, 0);
      lower.add(mk(g.lower));
      upper.add(lower);
      this.body.add(upper);
      this.legs.push({ upper, lower });
    }

    const tailGeos = [g.tail0, g.tail1, g.tail2];
    let parent: THREE.Object3D = this.body;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      if (i === 0) {
        seg.position.set(...DOG_RIG.tail);
        seg.rotation.order = 'YXZ';
      } else {
        seg.position.set(0, DOG_RIG.tailSeg, 0);
      }
      seg.add(mk(tailGeos[i]));
      parent.add(seg);
      this.tail.push(seg);
      parent = seg;
    }

    const woof = getWoofTexture();
    this.bubbleMat = new THREE.SpriteMaterial({
      map: woof,
      color: 0xffffff,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.bubble = new THREE.Sprite(this.bubbleMat);
    this.bubble.center.set(0.35, 0.0);
    this.bubble.position.set(0, 1.12, 0.3);
    this.bubble.renderOrder = 20;
    this.bubble.visible = false;
    this.root.add(this.bubble);

    const heartTex = getHeartTexture();
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.SpriteMaterial({ map: heartTex, color: heartTex ? 0xffffff : 0xff3b6b, transparent: true, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 19;
      this.root.add(sprite);
      this.hearts.push({ sprite, life: -1, x: 0, z: 0 });
    }

    this.update(0, { speed: 0, turn: 0, mode: 'idle' });
  }

  bark(duration = 1.0): void {
    this.bubbleT = 0;
    this.bubbleDur = Math.max(0.35, duration);
    this.bubble.visible = true;
  }

  update(dt: number, s: DogViewState): void {
    this.time += dt;
    if (s.mode !== this.mode) {
      this.mode = s.mode;
      this.modeTime = 0;
    } else {
      this.modeTime += dt;
    }
    this.computeTarget(dt, s);
    this.blend(dt);
    this.apply();
    this.updateBubble(dt);
    this.updateHearts(dt, s.mode === 'caught');
  }

  /* ---------------------------------------------------------------- */

  private computeTarget(dt: number, s: DogViewState): void {
    const T = this.tgt;
    const t = this.time;
    const speed = Math.max(0, s.speed);
    const turn = clamp(s.turn, -1, 1);
    // defaults: standing
    T.bodyY = DOG_RIG.bodyY;
    T.bodyPitch = 0;
    T.bodyRoll = 0;
    T.bodyYaw = 0;
    T.stretch = 1;
    T.headPitch = 0;
    T.headYaw = 0;
    T.headRoll = 0;
    T.jaw = 0.05;
    T.tongue = 0;
    T.earPitch = 0.05;
    T.earSpread = 0;
    T.tailBase = -0.5;
    T.tailCurl = 0.9;
    T.tailYaw = 0;
    const L = T.legs;
    L[0] = L[1] = L[2] = L[3] = 0;
    L[4] = L[6] = -0.3;
    L[5] = L[7] = 0.5;

    switch (s.mode) {
      case 'run':
      case 'sprint':
      case 'escaped': {
        const sprint = s.mode === 'sprint';
        const stride = clamp(speed / 16, 0.45, 1.15) * (sprint ? 1.15 : 1);
        const freq = clamp(1.6 + speed * 0.1, 1.8, 4.6) * (sprint ? 1.08 : 1);
        this.phase = (this.phase + freq * dt) % 1;
        const off = [0, 0.1, 0.55, 0.65];
        for (let i = 0; i < 4; i++) {
          const a = TAU * (this.phase + off[i]);
          const fold = Math.max(0, -Math.cos(a));
          if (i < 2) {
            L[i * 2] = 0.75 * stride * Math.sin(a);
            L[i * 2 + 1] = fold * 1.35 * stride;
          } else {
            L[i * 2] = -0.3 + 0.72 * stride * Math.sin(a);
            L[i * 2 + 1] = 0.5 + fold * 0.9 * stride;
          }
        }
        const gph = TAU * this.phase;
        T.bodyY = DOG_RIG.bodyY + 0.04 * stride * (0.5 + 0.5 * Math.sin(gph + 1.0));
        T.bodyPitch = 0.09 * stride * Math.sin(gph + 2.4);
        T.stretch = sprint ? 1.07 : 1 + 0.03 * Math.sin(gph);
        T.headPitch = -T.bodyPitch * 0.8 + (sprint ? 0.14 : 0.03);
        T.earPitch = -0.35 * stride - 0.14 * Math.sin(gph) - (sprint ? 0.45 : 0);
        T.earSpread = sprint ? 0.15 : 0;
        T.tailCurl = sprint ? 0.12 : lerp(0.8, 0.3, clamp(stride, 0, 1));
        T.tailBase = -0.6 - (1 - T.tailCurl) * 0.6;
        T.tailYaw = 0.25 * Math.sin(gph);
        T.tongue = sprint ? 1 : 0;
        T.jaw = sprint ? 0.28 + 0.05 * Math.sin(gph * 2) : 0.06;
        if (s.mode === 'escaped') {
          if (Math.sin(t * 0.9) > 0.6) this.lookBack = -1;
          else if (Math.sin(t * 0.9) < -0.6) this.lookBack = 1;
          T.headYaw = 1.15 * this.lookBack;
          T.headPitch -= 0.15;
          T.headRoll = 0.15 * this.lookBack;
          T.tongue = 1;
          T.jaw = 0.25;
        }
        break;
      }
      case 'tired': {
        const stride = clamp(speed / 12, 0.3, 0.7);
        const freq = clamp(1.4 + speed * 0.12, 1.6, 2.8);
        this.phase = (this.phase + freq * dt) % 1;
        const off = [0, 0.5, 0.5, 0];
        for (let i = 0; i < 4; i++) {
          const a = TAU * (this.phase + off[i]);
          const fold = Math.max(0, -Math.cos(a));
          if (i < 2) {
            L[i * 2] = 0.5 * stride * Math.sin(a);
            L[i * 2 + 1] = fold * 0.9 * stride;
          } else {
            L[i * 2] = -0.3 + 0.5 * stride * Math.sin(a);
            L[i * 2 + 1] = 0.5 + fold * 0.6 * stride;
          }
        }
        const gph = TAU * this.phase;
        T.bodyY = DOG_RIG.bodyY + 0.015 * (0.5 + 0.5 * Math.sin(2 * gph));
        T.bodyPitch = 0.02 * Math.sin(2 * gph);
        T.headPitch = 0.38 + 0.04 * Math.sin(2 * gph);
        T.jaw = 0.36 + 0.08 * Math.sin(t * 14);
        T.tongue = 1.15;
        T.earPitch = -0.3;
        T.earSpread = 0.25;
        T.tailCurl = 0.45;
        T.tailBase = -1.2;
        T.tailYaw = 0.1 * Math.sin(gph);
        break;
      }
      case 'bark': {
        const u = (this.modeTime * 2.2) % 1;
        const jolt = u < 0.25 ? Math.sin((u / 0.25) * Math.PI) : 0;
        L[0] = L[2] = -0.28;
        L[1] = L[3] = 0.12;
        L[4] = L[6] = -0.15;
        L[5] = L[7] = 0.45;
        T.bodyY = DOG_RIG.bodyY + 0.005 + 0.025 * jolt;
        T.bodyPitch = -0.08 - 0.06 * jolt;
        T.headPitch = -0.22 - 0.38 * jolt;
        T.jaw = 0.08 + 0.7 * jolt;
        T.earPitch = 0.18 - 0.25 * jolt;
        T.tailCurl = 1.0;
        T.tailBase = -0.4;
        T.tailYaw = 0.15 * Math.sin(t * 12);
        break;
      }
      case 'jump': {
        L[0] = L[2] = -1.0;
        L[1] = L[3] = 1.7;
        L[4] = L[6] = 0.95;
        L[5] = L[7] = 0.2;
        T.bodyPitch = -0.12;
        T.earPitch = -0.7;
        T.tailCurl = 0.2;
        T.tailBase = -1.1;
        T.jaw = 0.15;
        T.tongue = 0.6;
        break;
      }
      case 'caught': {
        L[0] = L[2] = 0.08;
        L[1] = L[3] = -0.1;
        L[4] = L[6] = -0.4;
        L[5] = L[7] = 2.5;
        T.bodyY = 0.32;
        T.bodyPitch = -0.6;
        T.headPitch = 0.42;
        T.headYaw = 0.15 * Math.sin(t * 1.3);
        T.headRoll = 0.12 * Math.sin(t * 0.9);
        T.jaw = 0.3 + 0.05 * Math.sin(t * 12);
        T.tongue = 1;
        T.earPitch = -0.2;
        T.earSpread = 0.1;
        T.tailCurl = 0.7;
        T.tailBase = -1.25;
        T.tailYaw = 0.65 * Math.sin(t * TAU * 4.5);
        break;
      }
      case 'idle':
      default: {
        T.bodyY = DOG_RIG.bodyY + 0.004 * Math.sin(t * 2.2);
        T.headYaw = 0.55 * Math.sin(t * 0.7) + 0.15 * Math.sin(t * 1.9);
        T.headPitch = -0.05 + 0.08 * Math.sin(t * 0.5);
        T.headRoll = 0.1 * Math.sin(t * 0.6);
        T.earPitch = 0.12;
        T.tailYaw = 0.45 * Math.sin(t * TAU * 1.6);
        T.tailCurl = 0.95;
        T.jaw = 0.14 + 0.03 * Math.sin(t * 9);
        T.tongue = 0.7;
        break;
      }
    }

    // bend the spine / head / tail into turns, lean like a runner
    const moving = s.mode === 'run' || s.mode === 'sprint' || s.mode === 'tired' || s.mode === 'escaped' || s.mode === 'jump';
    if (moving) {
      T.bodyYaw += -turn * 0.16;
      T.bodyRoll += turn * 0.12;
      T.headYaw += -turn * 0.4;
      T.tailYaw += turn * 0.35;
    }
  }

  private blend(dt: number): void {
    const c = this.cur as unknown as Record<string, number>;
    const t = this.tgt as unknown as Record<string, number>;
    const k = dt <= 0 ? 1 : 1 - Math.exp(-12 * dt);
    for (const key of SCALAR_KEYS) c[key] += (t[key] - c[key]) * k;
    const kl = dt <= 0 ? 1 : 1 - Math.exp(-32 * dt);
    for (let i = 0; i < 8; i++) this.cur.legs[i] += (this.tgt.legs[i] - this.cur.legs[i]) * kl;
  }

  private apply(): void {
    const P = this.cur;
    this.body.position.y = P.bodyY;
    this.body.rotation.set(P.bodyPitch, P.bodyYaw, P.bodyRoll);
    this.body.scale.set(1, 1, P.stretch);
    this.head.rotation.set(P.headPitch, P.headYaw, P.headRoll);
    this.jaw.rotation.x = P.jaw;
    this.tongue.visible = P.tongue > 0.05;
    this.tongue.scale.set(1, 1, Math.max(0.01, P.tongue * (1 + 0.1 * Math.sin(this.time * 14))));
    this.ears[0].rotation.set(P.earPitch, 0.3, -0.28 - P.earSpread);
    this.ears[1].rotation.set(P.earPitch, -0.3, 0.28 + P.earSpread);
    for (let i = 0; i < 4; i++) {
      this.legs[i].upper.rotation.x = P.legs[i * 2];
      this.legs[i].lower.rotation.x = P.legs[i * 2 + 1];
    }
    this.tail[0].rotation.set(P.tailBase, P.tailYaw, 0);
    this.tail[1].rotation.set(P.tailCurl * 0.95, 0, -P.tailYaw * 0.3);
    this.tail[2].rotation.set(P.tailCurl * 0.95, 0, -P.tailYaw * 0.3);
  }

  private updateBubble(dt: number): void {
    if (this.bubbleT < 0) return;
    this.bubbleT += dt;
    const k = this.bubbleT;
    if (k >= this.bubbleDur) {
      this.bubbleT = -1;
      this.bubble.visible = false;
      return;
    }
    const pop = easeOutBack(Math.min(1, k / 0.22));
    const wobble = 1 + 0.05 * Math.sin(k * 22) * Math.max(0, 1 - k / 0.6);
    const sc = Math.max(0.001, pop * wobble);
    this.bubble.scale.set(BUBBLE_W * sc, BUBBLE_H * sc, 1);
    this.bubbleMat.opacity = smoothstep(this.bubbleDur, this.bubbleDur - 0.18, k);
    this.bubbleMat.rotation = 0.06 * Math.sin(k * 9);
    this.bubble.position.y = 1.12 + 0.05 * Math.min(1, k * 4) + Math.max(0, this.cur.bodyY - DOG_RIG.bodyY);
  }

  private updateHearts(dt: number, spawn: boolean): void {
    if (spawn) {
      this.heartTimer -= dt;
      if (this.heartTimer <= 0) {
        this.heartTimer = 0.38;
        const h = this.hearts.find((x) => x.life < 0);
        if (h) {
          h.life = 0;
          h.x = (Math.random() - 0.5) * 0.35;
          h.z = 0.3 + (Math.random() - 0.5) * 0.2;
          h.sprite.visible = true;
        }
      }
    }
    for (const h of this.hearts) {
      if (h.life < 0) continue;
      if (!spawn) {
        // Left the caught pose (new run): drop leftover hearts instead of floating into the intro.
        h.life = -1;
        h.sprite.visible = false;
        continue;
      }
      h.life += dt;
      const life = 1.4;
      if (h.life >= life) {
        h.life = -1;
        h.sprite.visible = false;
        continue;
      }
      const u = h.life / life;
      const sc = 0.22 * easeOutBack(Math.min(1, h.life / 0.25));
      h.sprite.scale.set(Math.max(0.001, sc), Math.max(0.001, sc), 1);
      h.sprite.position.set(h.x + Math.sin(h.life * 6) * 0.05, 1.0 + u * 0.9, h.z);
      h.sprite.material.opacity = 1 - smoothstep(0.6, 1, u);
    }
  }
}
