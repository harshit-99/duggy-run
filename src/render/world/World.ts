import * as THREE from 'three';
import type { Quality, ThemeId } from '../../core/contracts';
import { Rng } from '../../core/rng';
import type { Track, TrackPiece } from '../../sim/track/Track';
import { buildBackdrop } from './backdrop';
import { GeoBuilder } from './GeoBuilder';
import { InstancePool } from './InstancePool';
import {
  Kit,
  ashokaTreeGeometry,
  bushGeometry,
  lampBulbGeometry,
  lampPostGeometry,
  neemTreeGeometry,
  palmTreeGeometry,
  poolGeometry,
} from './props';
import { buildRoad } from './roads';
import { Occupancy, SceneryBuilder, type SceneryHost, type TreeKind } from './scenery';
import { Sky } from './Sky';
import {
  GROUND_TEX_SIZE,
  SignAtlas,
  makeGlowTexture,
  makeGroundTexture,
  makePlainAsphaltTexture,
  makeRoadTexture,
} from './textures';
import { THEMES, type ThemeStyle } from './themes';

/** Scenery of a piece is built once the route extends this far past its end (neighbours exist). */
const SCENERY_LOOKAHEAD = 90;
/** Per-frame time budget for building scenery (ms); at least one piece is built per frame. */
const BUILD_BUDGET_MS = 6;
const SHADOW_EXTENT = 60;
const SUN_DISTANCE = 150;
const GROUND_SIZE = GROUND_TEX_SIZE * 90;

interface PieceVisual {
  readonly piece: TrackPiece;
  readonly prevIsJunction: boolean;
  readonly meshes: THREE.Mesh[];
  readonly instances: Array<[InstancePool, number]>;
  sceneryBuilt: boolean;
}

type PoolId = TreeKind | 'lamp' | 'bulb' | 'pool';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

function hashSeed(a: number, b: number, c = 0): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b + 0x7f4a7c15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (c + 0x165667b1), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Renders the environment: sky, fog, lights, ground, distant backdrop, and per track piece the
 * road surface, curbs, sidewalks, markings, barricades and themed scenery.
 */
export class World {
  private readonly root = new THREE.Group();
  private readonly style: ThemeStyle;
  private readonly sunDir: THREE.Vector3;
  private quality: Quality;

  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private readonly sky: Sky;
  private readonly ground: THREE.Mesh;
  private readonly backdrop: THREE.Mesh;
  private readonly prevFog: THREE.Fog | THREE.FogExp2 | null;
  private readonly prevBackground: THREE.Scene['background'];

  private readonly textures: THREE.Texture[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly atlas: SignAtlas;
  private readonly mat: {
    road: THREE.Material;
    plain: THREE.Material;
    vc: THREE.Material;
    glow: THREE.Material;
    sign: THREE.Material;
  };
  private readonly pools: Record<PoolId, InstancePool>;

  private readonly visuals = new Map<number, PieceVisual>();
  private readonly order: PieceVisual[] = [];
  private readonly occupancy = new Occupancy();
  private readonly unsubs: Array<() => void> = [];
  private readonly host: SceneryHost & { current: PieceVisual | null };

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    private readonly track: Track,
    readonly theme: ThemeId,
    quality: Quality,
  ) {
    this.quality = quality;
    this.style = THEMES[theme];
    const s = this.style;
    this.sunDir = new THREE.Vector3(...s.sunDir).normalize();
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    this.root.name = 'world';
    scene.add(this.root);

    // --- environment ---
    this.prevFog = scene.fog;
    this.prevBackground = scene.background;
    scene.fog = new THREE.Fog(s.sky.horizon, s.fogNear, s.fogFar);
    scene.background = new THREE.Color(s.sky.horizon);

    this.hemi = new THREE.HemisphereLight(s.hemiSky, s.hemiGround, s.hemiIntensity);
    this.root.add(this.hemi);
    this.sun = new THREE.DirectionalLight(s.sunColor, s.sunIntensity);
    const cam = this.sun.shadow.camera;
    cam.left = -SHADOW_EXTENT;
    cam.right = SHADOW_EXTENT;
    cam.top = SHADOW_EXTENT;
    cam.bottom = -SHADOW_EXTENT;
    cam.near = 1;
    cam.far = SUN_DISTANCE * 2.5;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.root.add(this.sun, this.sun.target);
    this.applyShadowQuality();

    this.sky = new Sky(s, this.sunDir);
    this.root.add(this.sky.mesh);

    const groundTex = this.tex(makeGroundTexture(s.ground, aniso));
    groundTex.repeat.set(GROUND_SIZE / GROUND_TEX_SIZE, GROUND_SIZE / GROUND_TEX_SIZE);
    const groundGeo = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE);
    groundGeo.rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(
      groundGeo,
      this.material(
        new THREE.MeshLambertMaterial({ map: groundTex, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 }),
      ),
    );
    this.ground.position.y = -0.06;
    this.ground.receiveShadow = true;
    this.ground.name = 'ground';
    this.root.add(this.ground);

    this.backdrop = new THREE.Mesh(
      buildBackdrop(s, this.sunDir, track.seed),
      this.material(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })),
    );
    this.backdrop.frustumCulled = false;
    this.backdrop.name = 'backdrop';
    this.root.add(this.backdrop);

    // --- shared materials ---
    const roadTex = this.tex(makeRoadTexture(track.pieces[0]?.halfWidth ?? 7, s.asphalt, aniso));
    const plainTex = this.tex(makePlainAsphaltTexture(s.asphalt, aniso));
    this.atlas = new SignAtlas(aniso);
    this.mat = {
      road: this.material(new THREE.MeshLambertMaterial({ map: roadTex })),
      plain: this.material(new THREE.MeshLambertMaterial({ map: plainTex })),
      vc: this.material(new THREE.MeshLambertMaterial({ vertexColors: true })),
      glow: this.material(new THREE.MeshBasicMaterial({ vertexColors: true })),
      sign: this.material(
        s.night
          ? new THREE.MeshBasicMaterial({ map: this.atlas.texture, vertexColors: true })
          : new THREE.MeshLambertMaterial({ map: this.atlas.texture, vertexColors: true }),
      ),
    };
    const bulbMat = this.material(new THREE.MeshBasicMaterial({ color: s.lampOn ? s.lampColor : 0xd8d8d8 }));
    const poolMat = this.material(
      new THREE.MeshBasicMaterial({
        map: this.tex(makeGlowTexture()),
        color: new THREE.Color(s.lampColor).multiplyScalar(0.8),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
      }),
    );
    const vc = this.mat.vc;
    this.pools = {
      neem: new InstancePool(neemTreeGeometry(), vc, 700, 'trees-neem'),
      ashoka: new InstancePool(ashokaTreeGeometry(), vc, 700, 'trees-ashoka'),
      palm: new InstancePool(palmTreeGeometry(), vc, 300, 'trees-palm'),
      bush: new InstancePool(bushGeometry(), vc, 400, 'bushes'),
      lamp: new InstancePool(lampPostGeometry(), vc, 400, 'lamps'),
      bulb: new InstancePool(lampBulbGeometry(), bulbMat, 400, 'lamp-bulbs'),
      pool: new InstancePool(poolGeometry(), poolMat, 400, 'lamp-pools'),
    };
    for (const [id, pool] of Object.entries(this.pools) as Array<[PoolId, InstancePool]>) {
      pool.mesh.castShadow = id !== 'bulb' && id !== 'pool';
      pool.mesh.receiveShadow = id !== 'bulb' && id !== 'pool';
      if (id === 'pool') pool.mesh.renderOrder = 1;
      this.root.add(pool.mesh);
    }

    // --- pieces ---
    const self = this;
    this.host = {
      track,
      theme,
      get quality() {
        return self.quality;
      },
      occupancy: this.occupancy,
      current: null,
      addTree: (kind, x, z, scale, rotY) => this.addTree(kind, x, z, scale, rotY),
      addLamp: (x, z, rotY) => this.addLamp(x, z, rotY),
    };
    this.unsubs.push(
      track.onPieceAdded((p) => this.addPiece(p)),
      track.onPieceRemoved((p) => this.removePiece(p)),
    );
    for (const p of track.pieces) this.addPiece(p);
    this.buildPendingScenery(Infinity);
    this.flushPools();
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  update(dt: number, focus: THREE.Vector3): void {
    this.buildPendingScenery(BUILD_BUDGET_MS);
    this.flushPools();
    this.sky.update(dt, focus);
    this.backdrop.position.set(focus.x, 0, focus.z);
    const g = GROUND_TEX_SIZE;
    this.ground.position.x = Math.round(focus.x / g) * g;
    this.ground.position.z = Math.round(focus.z / g) * g;
    this.followSun(focus);
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.applyShadowQuality();
    // Rebuild every piece with the new prop density.
    const pieces = this.order.map((v) => v.piece);
    for (const v of [...this.order]) this.removePiece(v.piece);
    for (const p of pieces) this.addPiece(p);
    this.buildPendingScenery(Infinity);
    this.flushPools();
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
    for (const v of [...this.order]) this.removePiece(v.piece);
    for (const pool of Object.values(this.pools)) pool.dispose();
    this.sky.dispose();
    this.ground.geometry.dispose();
    this.backdrop.geometry.dispose();
    this.sun.shadow.map?.dispose();
    this.sun.dispose();
    this.hemi.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.atlas.dispose();
    this.scene.remove(this.root);
    this.scene.fog = this.prevFog;
    this.scene.background = this.prevBackground;
  }

  /* ------------------------------------------------------------------ */
  /* Pieces                                                              */
  /* ------------------------------------------------------------------ */

  private addPiece(piece: TrackPiece): void {
    if (this.visuals.has(piece.id)) return;
    const prev = this.order.length ? this.order[this.order.length - 1].piece : null;
    const prevIsJunction = !!prev && prev.junction !== null && Math.abs(prev.end - piece.start) < 1e-6;
    const v: PieceVisual = { piece, prevIsJunction, meshes: [], instances: [], sceneryBuilt: false };
    this.visuals.set(piece.id, v);
    this.order.push(v);

    const kit = new Kit(this.atlas, this.style, new Rng(hashSeed(this.track.seed, piece.id, 1)));
    const road = new GeoBuilder(true);
    const plain = new GeoBuilder(true);
    buildRoad(piece, prevIsJunction, { road, plain }, kit);
    this.addMesh(v, road, this.mat.road, false, true);
    this.addMesh(v, plain, this.mat.plain, false, true);
    this.addMesh(v, kit.main, this.mat.vc, false, true);
    this.addMesh(v, kit.sign, this.mat.sign, false, false);
  }

  private removePiece(piece: TrackPiece): void {
    const v = this.visuals.get(piece.id);
    if (!v) return;
    for (const m of v.meshes) {
      this.root.remove(m);
      m.geometry.dispose();
    }
    for (const [pool, id] of v.instances) pool.remove(id);
    this.occupancy.release(piece.id);
    this.visuals.delete(piece.id);
    const i = this.order.indexOf(v);
    if (i >= 0) this.order.splice(i, 1);
  }

  private buildPendingScenery(budgetMs: number): void {
    const t0 = performance.now();
    const limit = this.track.generatedDistance - SCENERY_LOOKAHEAD;
    let built = 0;
    for (const v of this.order) {
      if (v.sceneryBuilt) continue;
      if (v.piece.end > limit) break;
      if (built > 0 && performance.now() - t0 > budgetMs) break;
      this.buildScenery(v);
      built++;
    }
  }

  private buildScenery(v: PieceVisual): void {
    v.sceneryBuilt = true;
    const kit = new Kit(this.atlas, this.style, new Rng(hashSeed(this.track.seed, v.piece.id, 2)));
    this.host.current = v;
    new SceneryBuilder(this.host, v.piece, kit).build();
    this.host.current = null;
    this.addMesh(v, kit.main, this.mat.vc, true, true);
    this.addMesh(v, kit.glow, this.mat.glow, false, false);
    this.addMesh(v, kit.sign, this.mat.sign, true, false);
  }

  private addMesh(v: PieceVisual, b: GeoBuilder, material: THREE.Material, cast: boolean, receive: boolean): void {
    if (b.empty) return;
    const mesh = new THREE.Mesh(b.build(), material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.root.add(mesh);
    v.meshes.push(mesh);
  }

  private addInstance(id: PoolId, matrix: THREE.Matrix4, color?: THREE.Color): void {
    const v = this.host.current;
    if (!v) return;
    const pool = this.pools[id];
    const slot = pool.add(matrix, color);
    if (slot >= 0) v.instances.push([pool, slot]);
  }

  private addTree(kind: TreeKind, x: number, z: number, scale: number, rotY: number): void {
    const rng = new Rng(hashSeed(Math.round(x * 10), Math.round(z * 10)));
    _m.compose(_p.set(x, 0, z), _q.setFromAxisAngle(_up, rotY), _s.set(scale, scale * rng.range(0.9, 1.15), scale));
    _c.setRGB(rng.range(0.85, 1.08), rng.range(0.9, 1.1), rng.range(0.8, 1.0));
    this.addInstance(kind, _m, _c);
  }

  private addLamp(x: number, z: number, rotY: number): void {
    _m.compose(_p.set(x, 0, z), _q.setFromAxisAngle(_up, rotY), _s.set(1, 1, 1));
    this.addInstance('lamp', _m);
    this.addInstance('bulb', _m);
    if (this.style.lampOn) {
      const hx = x + Math.sin(rotY) * 2.25;
      const hz = z + Math.cos(rotY) * 2.25;
      _m.compose(_p.set(hx, 0.05, hz), _q.identity(), _s.set(9, 1, 9));
      this.addInstance('pool', _m);
    }
  }

  private flushPools(): void {
    for (const pool of Object.values(this.pools)) pool.flush();
  }

  /* ------------------------------------------------------------------ */
  /* Environment                                                         */
  /* ------------------------------------------------------------------ */

  private applyShadowQuality(): void {
    const high = this.quality === 'high';
    this.sun.castShadow = high;
    const size = high ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      (this.sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
  }

  /** Centre the shadow frustum on the focus, snapped to whole shadow-map texels. */
  private followSun(focus: THREE.Vector3): void {
    const d = this.sunDir;
    const zAxis = d;
    const xAxis = _p.crossVectors(_up, zAxis).normalize();
    const yAxis = _s.crossVectors(zAxis, xAxis);
    const texel = (SHADOW_EXTENT * 2) / this.sun.shadow.mapSize.x;
    const fx = Math.round(focus.dot(xAxis) / texel) * texel;
    const fy = Math.round(focus.dot(yAxis) / texel) * texel;
    const fz = focus.dot(zAxis);
    const tx = xAxis.x * fx + yAxis.x * fy + zAxis.x * fz;
    const ty = xAxis.y * fx + yAxis.y * fy + zAxis.y * fz;
    const tz = xAxis.z * fx + yAxis.z * fy + zAxis.z * fz;
    this.sun.target.position.set(tx, ty, tz);
    this.sun.position.set(tx + d.x * SUN_DISTANCE, ty + d.y * SUN_DISTANCE, tz + d.z * SUN_DISTANCE);
    this.sun.target.updateMatrixWorld();
  }

  private tex<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  private material<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }
}
