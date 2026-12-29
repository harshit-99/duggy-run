import * as THREE from 'three';
import type {
  GameEvent,
  HudData,
  LevelConfig,
  Quality,
  RunResult,
  TurnDir,
  UIHandlers,
} from '../core/contracts';
import { events } from '../core/events';
import { clamp } from '../core/math';
import { getLevelConfig } from './levels';
import { Track } from '../sim/track/Track';
import { World } from '../render/world/World';
import { BikeView, DogView } from '../render/entities';
import { PlayerController } from '../sim/player/PlayerController';
import { DogController } from '../sim/dog/DogController';
import { ObstacleManager } from '../sim/obstacles/ObstacleManager';
import { CameraRig } from '../render/camera/CameraRig';
import { Input } from '../input/Input';
import { UI } from '../ui/UI';
import { AudioManager } from '../audio/audio';
import { platform } from '../platform';
import { progress } from '../sim/progress/progress';
import { DogMarker } from './DogMarker';

/** 'transition' = waiting for a midgame ad before the next run (input ignored). */
type State = 'menu' | 'intro' | 'playing' | 'ending' | 'paused' | 'result' | 'transition';

/** Route distance where the biker starts; the dog waits a few meters ahead to bark at him. */
const PLAYER_START = 40;
const DOG_INTRO_OFFSET = 7.5;
const INTRO_DOG_SHOT = 1.9;
const INTRO_HORN = 2.5;
const INTRO_GO = 3.1;
/** Catching only counts after this many seconds of chase (avoids instant catches). */
const CATCH_GRACE = 2;

interface LevelRuntime {
  config: LevelConfig;
  track: Track;
  world: World;
  player: PlayerController;
  dog: DogController;
  obstacles: ObstacleManager;
}

export interface GameOptions {
  container: HTMLElement;
  uiRoot: HTMLElement;
  touchRoot: HTMLElement;
  debug?: boolean;
}

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly rig: CameraRig;
  private readonly input: Input;
  private readonly ui: UI;
  private readonly audio = new AudioManager();
  private readonly bikeView = new BikeView();
  private readonly dogView = new DogView();
  private readonly dogMarker = new DogMarker();
  private lastTime = 0;

  private lvl: LevelRuntime | null = null;
  /** False once a chase has started: the track behind the player is released, so replays must rebuild. */
  private levelFresh = false;
  private state: State = 'menu';
  private stateBeforePause: State = 'playing';
  private quality: Quality;

  // per-run state
  private introTime = 0;
  private introHornDone = false;
  private chaseTime = 0;
  private catchProgress = 0;
  private endTimer = 0;
  private outcome: RunResult['outcome'] = 'caught';
  private runCoins = 0;
  private nearMisses = 0;
  private jumps = 0;
  private crashes = 0;
  private lastResult: RunResult | null = null;
  private readonly doubledResults = new WeakSet<RunResult>();
  private rewardPending: RunResult | null = null;
  private tutorialStep = 0;
  private lastNudge = -99;
  private hud!: HudData;

  private adPlaying = false;
  /** An ad break was requested before resuming from pause (Poki). */
  private resumeBreakPending = false;
  /** Touch device held in portrait: the rotate overlay is shown and the game is frozen. */
  private portrait = false;
  private debugEl: HTMLDivElement | null = null;
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor(private readonly opts: GameOptions) {
    this.quality = progress.data.settings.quality;
    this.renderer = new THREE.WebGLRenderer({
      antialias: this.quality === 'high',
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    opts.container.appendChild(this.renderer.domElement);

    this.rig = new CameraRig(window.innerWidth / Math.max(1, window.innerHeight));
    this.input = new Input(opts.touchRoot);
    this.ui = new UI(opts.uiRoot, this.createHandlers());

    this.scene.add(this.bikeView.root, this.dogView.root, this.dogMarker.sprite);
    this.applyQuality(this.quality);
    this.applyBike();
    this.applyAudioSettings();

    events.on((e) => this.onGameEvent(e));
    platform.onAdStart(() => {
      this.adPlaying = true;
      this.input.reset();
      this.audio.setMuted(true);
    });
    platform.onAdEnd(() => {
      this.adPlaying = false;
      this.applyAudioSettings();
    });
    platform.onSettingsChange(() => this.applyAudioSettings());

    window.addEventListener('resize', () => this.resize());
    const portraitQuery = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
    this.portrait = portraitQuery.matches;
    portraitQuery.addEventListener('change', () => {
      this.portrait = portraitQuery.matches;
      this.input.reset();
      this.lastTime = performance.now();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.autoPause();
    });
    // Losing focus (e.g. clicking the portal page around the iframe) only releases held keys;
    // the game pauses when the tab is actually hidden.
    window.addEventListener('blur', () => this.input.reset());

    if (opts.debug) {
      this.debugEl = document.createElement('div');
      this.debugEl.style.cssText =
        'position:fixed;left:6px;bottom:6px;z-index:99;font:12px monospace;color:#fff;background:#0008;padding:4px 6px;pointer-events:none;white-space:pre';
      document.body.appendChild(this.debugEl);
    }
    this.resize();
  }

  /* ------------------------------------------------------------------ */
  /* Lifecycle                                                           */
  /* ------------------------------------------------------------------ */

  start(opts: { level?: number; skipMenu?: boolean } = {}): void {
    const level = opts.level ?? progress.data.currentLevel;
    this.loadLevel(level);
    if (opts.skipMenu || !progress.data.tutorialDone) this.beginIntro();
    else this.enterMenu();
    this.lastTime = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private loadLevel(levelNumber: number): void {
    this.unloadLevel();
    const config = getLevelConfig(levelNumber);
    const track = new Track(config);
    track.update(0, 420);
    const world = new World(this.scene, this.renderer, track, config.theme, this.quality);
    const player = new PlayerController(track, this.bikeView);
    player.setStats(progress.getSelectedBike().stats);
    player.onRespawn = (d: number) => this.lvl?.obstacles.clearAround(d, 25);
    const dog = new DogController(track, this.dogView);
    dog.setLevel(config);
    const obstacles = new ObstacleManager(track);
    obstacles.reset(config);
    this.scene.add(obstacles.group);
    this.lvl = { config, track, world, player, dog, obstacles };
    this.levelFresh = true;
    this.placeActorsForIntro();
  }

  private unloadLevel(): void {
    if (!this.lvl) return;
    this.scene.remove(this.lvl.obstacles.group);
    this.lvl.world.dispose();
    this.lvl = null;
  }

  private placeActorsForIntro(): void {
    const l = this.lvl!;
    l.player.reset(PLAYER_START, -3.5);
    const s = l.track.sample(PLAYER_START + DOG_INTRO_OFFSET);
    l.dog.reset(PLAYER_START + DOG_INTRO_OFFSET, -5.2, s.heading + Math.PI);
    this.catchProgress = 0;
    this.chaseTime = 0;
    this.runCoins = 0;
    this.nearMisses = 0;
    this.jumps = 0;
    this.crashes = 0;
    this.lastResult = null;
  }

  private enterMenu(): void {
    this.state = 'menu';
    platform.gameplayStop();
    this.input.setTouchControlsVisible(false);
    this.lvl!.dog.reset(PLAYER_START + DOG_INTRO_OFFSET, -5.2, this.lvl!.track.sample(PLAYER_START).heading + Math.PI);
    this.rig.setMode('orbit');
    this.rig.cut();
    this.audio.setMusic('menu');
    this.ui.showMenu();
  }

  private beginIntro(levelOverride?: number): void {
    const level = levelOverride ?? progress.data.currentLevel;
    this.ensureLevel(level);
    this.state = 'intro';
    this.introTime = 0;
    this.introHornDone = false;
    this.lvl!.dog.startIntro();
    this.rig.setMode('introDog');
    this.rig.cut();
    this.ui.hideAll();
    this.ui.showIntroSkip(true);
    this.input.setTouchControlsVisible(false);
    this.audio.setMusic('chase');
    platform.gameplayStart();
  }

  /** Use the loaded level if it is untouched, otherwise rebuild it from scratch. */
  private ensureLevel(level: number): void {
    if (!this.lvl || this.lvl.config.level !== level || !this.levelFresh) this.loadLevel(level);
    else this.placeActorsForIntro();
  }

  private beginChase(): void {
    const l = this.lvl!;
    this.state = 'playing';
    this.levelFresh = false;
    this.chaseTime = 0;
    l.dog.startChase();
    this.bikeView.lookAt(null);
    this.rig.setMode('chase');
    this.ui.showIntroSkip(false);
    this.ui.showHud();
    this.ui.flash('CHASE!', 'info', 1.2);
    this.input.setTouchControlsVisible(true);
    this.tutorialStep = progress.data.tutorialDone ? 99 : 0;
    this.lastNudge = -99;
  }

  private finish(outcome: RunResult['outcome']): void {
    const l = this.lvl!;
    this.state = 'ending';
    this.outcome = outcome;
    this.endTimer = 0;
    this.input.setTouchControlsVisible(false);
    platform.gameplayStop();
    if (outcome === 'caught') {
      l.dog.setCaught();
      this.rig.setMode('caught');
      events.emit({ type: 'caught' });
      this.ui.flash('CAUGHT!', 'good', 2);
      platform.happytime();
    } else {
      events.emit({ type: 'escaped' });
      this.ui.flash('ESCAPED!', 'bad', 2);
    }
  }

  private showResults(): void {
    const l = this.lvl!;
    const caught = this.outcome === 'caught';
    const par = 40 + l.config.level * 4;
    const stars = caught ? ((1 + (this.chaseTime <= par ? 1 : 0) + (this.crashes === 0 ? 1 : 0)) as 1 | 2 | 3) : 0;
    const result: RunResult = {
      outcome: this.outcome,
      level: l.config.level,
      time: this.chaseTime,
      runCoins: this.runCoins,
      bonusCoins: caught ? 50 + 15 * l.config.level : 0,
      stars,
      nearMisses: this.nearMisses,
      jumps: this.jumps,
      crashes: this.crashes,
    };
    this.lastResult = result;
    progress.addCoins(result.runCoins + result.bonusCoins);
    progress.recordRun(result);
    if (!progress.data.tutorialDone) {
      progress.data.tutorialDone = true;
      progress.save();
    }
    this.state = 'result';
    this.audio.setMusic('menu');
    this.ui.showResult(result);
  }

  private pause(): void {
    if (this.state !== 'playing' && this.state !== 'intro') return;
    this.stateBeforePause = this.state;
    this.state = 'paused';
    this.input.reset();
    this.input.setTouchControlsVisible(false);
    platform.gameplayStop();
    this.audio.setMusic('off');
    this.ui.showPause();
  }

  /** Resume from pause, offering an ad break first on portals that want one (Poki). */
  private requestResume(): void {
    if (!platform.adBreakOnResume) return this.resume();
    if (this.resumeBreakPending) return;
    this.resumeBreakPending = true;
    this.ui.hideAll();
    void platform
      .midgameAd()
      .catch(() => undefined)
      .then(() => {
        this.resumeBreakPending = false;
        this.resume();
      });
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    this.state = this.stateBeforePause;
    this.lastTime = performance.now();
    platform.gameplayStart();
    this.audio.setMusic('chase');
    if (this.state === 'playing') {
      this.ui.showHud();
      this.input.setTouchControlsVisible(true);
    } else {
      this.ui.hideAll();
      this.ui.showIntroSkip(true);
    }
  }

  private autoPause(): void {
    this.input.reset();
    if (this.state === 'playing' || this.state === 'intro') this.pause();
  }

  /** Midgame ad between runs (rate limited by the platform wrapper). */
  private async withMidgameAd(next: () => void): Promise<void> {
    this.state = 'transition';
    this.input.setTouchControlsVisible(false);
    platform.gameplayStop();
    try {
      await platform.midgameAd();
    } catch {
      // ads must never block the game
    }
    next();
  }

  private createHandlers(): UIHandlers {
    return {
      onPlay: () => {
        if (!platform.adBreakOnPlay) return this.beginIntro();
        this.ui.hideAll();
        void this.withMidgameAd(() => this.beginIntro());
      },
      onResume: () => this.requestResume(),
      onRestart: () => {
        // Replay the level just played (catching Duggy already advanced currentLevel).
        const level = this.lvl?.config.level;
        this.ui.hideAll();
        void this.withMidgameAd(() => this.beginIntro(level));
      },
      onNextLevel: () => {
        this.ui.hideAll();
        void this.withMidgameAd(() => this.beginIntro());
      },
      onMainMenu: () => {
        this.ensureLevel(progress.data.currentLevel);
        this.enterMenu();
      },
      onPause: () => this.pause(),
      onDoubleCoins: async () => {
        // Bind the reward to this result: the player may navigate away while the ad loads.
        const r = this.lastResult;
        if (!r || this.doubledResults.has(r) || this.rewardPending) return false;
        this.rewardPending = r;
        try {
          const ok = await platform.rewardedAd();
          if (!ok || this.doubledResults.has(r)) return false;
          this.doubledResults.add(r);
          progress.addCoins(r.runCoins + r.bonusCoins);
          return true;
        } finally {
          this.rewardPending = null;
        }
      },
      onProgressChanged: () => {
        this.applyBike();
        this.applyAudioSettings();
        const q = progress.data.settings.quality;
        if (q !== this.quality) this.applyQuality(q);
        if (this.state === 'menu' && this.lvl && this.lvl.config.level !== progress.data.currentLevel) {
          this.loadLevel(progress.data.currentLevel);
          this.rig.cut();
        }
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* Settings                                                            */
  /* ------------------------------------------------------------------ */

  private applyQuality(q: Quality): void {
    this.quality = q;
    this.renderer.shadowMap.enabled = q === 'high';
    this.lvl?.world.setQuality(q);
    // Materials compiled without shadows need a refresh when toggling.
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) mat.needsUpdate = true;
    });
    this.resize();
  }

  private applyBike(): void {
    const sel = progress.getSelectedBike();
    this.bikeView.setModel(sel.def.model, sel.color);
    this.lvl?.player.setStats(sel.stats);
  }

  private applyAudioSettings(): void {
    const s = progress.data.settings;
    this.audio.setVolumes(s.sfx, s.music);
    this.audio.setMuted(this.adPlaying || platform.isMuted());
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    // devicePixelRatio changes when the window moves between displays or the page zooms.
    const maxRatio = this.quality === 'high' ? 2 : 1.25;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio));
    this.renderer.setSize(w, h, false);
    this.rig.resize(w, h);
  }

  /* ------------------------------------------------------------------ */
  /* Events                                                              */
  /* ------------------------------------------------------------------ */

  private onGameEvent(e: GameEvent): void {
    if (this.state !== 'playing' && this.state !== 'intro') return;
    switch (e.type) {
      case 'coin':
        this.runCoins += e.value;
        break;
      case 'nearMiss':
        this.nearMisses++;
        this.runCoins += 2;
        this.ui.toast('NEAR MISS +2');
        break;
      case 'land':
        if (e.airtime > 0.7) {
          this.runCoins += 3;
          this.ui.toast('BIG AIR +3');
        }
        this.rig.shake(0.25);
        break;
      case 'jump':
        this.jumps++;
        break;
      case 'crash':
        this.crashes++;
        this.rig.shake(1);
        break;
      case 'bounce':
        this.rig.shake(0.4);
        break;
      case 'bump':
      case 'coneHit':
        this.rig.shake(0.2);
        break;
      case 'nitroPickup':
        this.ui.toast('NITRO!');
        break;
      case 'dogTired':
        this.ui.toast('DUGGY IS TIRED! GET CLOSE!');
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Frame                                                               */
  /* ------------------------------------------------------------------ */

  private frame(): void {
    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    const l = this.lvl;
    if (!l) return;
    this.input.update(dt);
    const inp = this.input.state;

    if (this.state === 'paused' || this.adPlaying || this.portrait) {
      if (this.state === 'paused' && inp.pausePressed && !this.adPlaying && !this.portrait) this.requestResume();
      this.audio.updateEngine(dt, { active: false, speed: 0, topSpeed: 1, throttle: 0, nitro: false, airborne: false });
      this.input.endFrame();
      this.renderer.render(this.scene, this.rig.camera);
      return;
    }

    switch (this.state) {
      case 'menu':
      case 'result':
      case 'transition':
        l.player.update(dt, inp, false);
        l.dog.update(dt, l.player.state, l.obstacles);
        l.obstacles.update(dt, l.player, l.dog.state, false);
        break;
      case 'intro':
        this.updateIntro(dt);
        break;
      case 'playing':
        this.updatePlaying(dt);
        break;
      case 'ending':
        this.endTimer += dt;
        l.player.update(dt, inp, false);
        l.dog.update(dt, l.player.state, l.obstacles);
        l.obstacles.update(dt, l.player, l.dog.state, false);
        if (this.endTimer > 2.4) this.showResults();
        break;
      default:
        break;
    }

    const p0 = l.player.state.routeDistance;
    const lead = clamp(l.dog.state.routeDistance - p0, 0, l.config.escapeGap + 20);
    l.track.update(p0 - 90, p0 + lead + 320);
    l.world.update(dt, l.player.state.position);
    this.rig.update(dt, {
      player: l.player.state,
      dogPosition: l.dog.state.position,
      dogHeading: l.dog.state.heading,
    });
    this.dogMarker.update(dt, this.state === 'playing', l.dog.state.position, this.rig.camera);
    const active = this.state === 'playing' || this.state === 'intro' || this.state === 'ending';
    this.audio.updateEngine(dt, {
      active,
      speed: l.player.state.speed,
      topSpeed: progress.getSelectedBike().stats.topSpeed,
      throttle: l.player.state.throttle,
      nitro: l.player.state.nitroActive,
      airborne: l.player.state.airborne,
    });

    this.input.endFrame();
    this.renderer.render(this.scene, this.rig.camera);
    this.updateDebug(dt);
  }

  private updateIntro(dt: number): void {
    const l = this.lvl!;
    const inp = this.input.state;
    if (inp.pausePressed) {
      this.pause();
      return;
    }
    this.introTime += dt;
    if (inp.anyPressed && this.introTime > 0.3 && this.introTime < INTRO_GO) this.introTime = INTRO_GO;
    if (this.introTime >= INTRO_DOG_SHOT && this.introTime - dt < INTRO_DOG_SHOT) {
      this.rig.setMode('introBiker');
      this.bikeView.lookAt(l.dog.state.position);
    }
    if (!this.introHornDone && this.introTime >= INTRO_HORN) {
      this.introHornDone = true;
      events.emit({ type: 'horn' });
    }
    l.player.update(dt, inp, false);
    l.dog.update(dt, l.player.state, l.obstacles);
    l.obstacles.update(dt, l.player, l.dog.state, true);
    if (this.introTime >= INTRO_GO) this.beginChase();
  }

  private updatePlaying(dt: number): void {
    const l = this.lvl!;
    const inp = this.input.state;
    if (inp.pausePressed) {
      this.pause();
      return;
    }
    if (inp.cameraPressed) this.rig.cycleChaseView();

    this.chaseTime += dt;
    l.player.update(dt, inp, true);
    l.dog.update(dt, l.player.state, l.obstacles);
    l.obstacles.update(dt, l.player, l.dog.state, true);

    const p = l.player.state;
    const d = l.dog.state;
    const gap = d.routeDistance - p.routeDistance;
    const dist = Math.hypot(p.position.x - d.position.x, p.position.z - d.position.z);
    const c = l.config;
    // Duggy can only be caught once he is worn out; staying close is what tires him.
    if (this.chaseTime > CATCH_GRACE && d.mode === 'tired' && dist < c.catchRadius && !p.crashed) {
      this.catchProgress = Math.min(1, this.catchProgress + dt / c.catchTime);
    } else {
      this.catchProgress = Math.max(0, this.catchProgress - (dt / c.catchTime) * 0.6);
    }

    this.updateTutorial();
    this.updateHud(gap);

    if (this.catchProgress >= 1) this.finish('caught');
    // Overshooting Duggy by too much also loses him (he slips away behind you).
    else if (gap > c.escapeGap || gap < -c.escapeGap * 0.6) this.finish('escaped');
  }

  private updateTutorial(): void {
    const touch = this.input.isTouch;
    // Nudge anyone who hasn't started riding yet (helps the "first minute" experience).
    const p = this.lvl!.player.state;
    if (this.chaseTime > 2.5 && Math.abs(p.speed) < 1.5 && !p.crashed && this.chaseTime - this.lastNudge > 4) {
      this.lastNudge = this.chaseTime;
      this.ui.flash(touch ? 'HOLD GAS TO RIDE!' : 'HOLD W TO RIDE!', 'info', 1.4);
    }
    if (this.tutorialStep >= 99) return;
    const steps: Array<[number, string]> = touch
      ? [
          [0.4, 'HOLD GAS TO RIDE'],
          [3.5, 'LEFT / RIGHT BUTTONS TO STEER'],
          [7, 'NITRO = SPEED BOOST'],
          [10.5, 'STAY CLOSE: DUGGY GETS TIRED!'],
          [14, 'TIRED DUGGY? RIDE NEXT TO HIM!'],
        ]
      : [
          [0.4, 'HOLD W / ↑ TO ACCELERATE'],
          [3.5, 'A / D OR ← / → TO STEER'],
          [7, 'SHIFT = NITRO BOOST'],
          [10.5, 'STAY CLOSE: DUGGY GETS TIRED!'],
          [14, 'TIRED DUGGY? RIDE NEXT TO HIM!'],
          [18, 'SPACE = DRIFT IN TIGHT TURNS'],
        ];
    const step = steps[this.tutorialStep];
    if (!step) {
      this.tutorialStep = 99;
      return;
    }
    if (this.chaseTime >= step[0]) {
      this.ui.toast(step[1]);
      this.tutorialStep++;
    }
  }

  private turnHint(): TurnDir | null {
    const l = this.lvl!;
    const p = l.player.state.routeDistance;
    const js = l.track.getJunctions(p - 4, l.dog.state.routeDistance + 35);
    for (const j of js) {
      if (j.turn !== 'straight' && j.distance > p - 4) return j.turn;
    }
    return null;
  }

  private updateHud(gap: number): void {
    const l = this.lvl!;
    const p = l.player.state;
    const d = l.dog.state;
    const h: HudData = this.hud ?? {
      level: 0,
      speedKmh: 0,
      gap: 0,
      escapeGap: 0,
      catchProgress: 0,
      nitro: 0,
      nitroActive: false,
      runCoins: 0,
      dogStamina: 0,
      dogTired: false,
      time: 0,
      turnHint: null,
      minimap: { playerX: 0, playerZ: 0, playerHeading: 0, dogX: 0, dogZ: 0, polylines: [] },
    };
    h.level = l.config.level;
    h.speedKmh = Math.abs(p.speed) * 3.6;
    h.gap = Math.max(0, gap);
    h.escapeGap = l.config.escapeGap;
    h.catchProgress = this.catchProgress;
    h.nitro = p.nitro;
    h.nitroActive = p.nitroActive;
    h.runCoins = this.runCoins;
    h.dogStamina = clamp(d.stamina, 0, 1);
    h.dogTired = d.mode === 'tired';
    h.time = this.chaseTime;
    h.turnHint = this.turnHint();
    h.minimap.playerX = p.position.x;
    h.minimap.playerZ = p.position.z;
    h.minimap.playerHeading = p.heading;
    h.minimap.dogX = d.position.x;
    h.minimap.dogZ = d.position.z;
    h.minimap.polylines = l.track.getPolylines();
    this.hud = h;
    this.ui.updateHud(h);
  }

  private updateDebug(dt: number): void {
    if (!this.debugEl) return;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc < 0.5) return;
    const info = this.renderer.info.render;
    const l = this.lvl!;
    this.debugEl.textContent =
      `fps ${(this.fpsFrames / this.fpsAcc).toFixed(0)}  calls ${info.calls}  tris ${(info.triangles / 1000).toFixed(0)}k\n` +
      `state ${this.state}  d ${l.player.state.routeDistance.toFixed(0)}  dog ${l.dog.state.routeDistance.toFixed(0)} ${l.dog.state.mode}  v ${(l.player.state.speed * 3.6).toFixed(0)}km/h`;
    this.fpsAcc = 0;
    this.fpsFrames = 0;
  }

  /** Test hook for automated QA. */
  debugState(): Record<string, unknown> {
    const l = this.lvl;
    return {
      state: this.state,
      level: l?.config.level,
      player: l && { d: l.player.state.routeDistance, lat: l.player.state.lateral, speed: l.player.state.speed, crashed: l.player.state.crashed },
      dog: l && { d: l.dog.state.routeDistance, lat: l.dog.state.lateral, mode: l.dog.state.mode },
      catchProgress: this.catchProgress,
      coins: this.runCoins,
      calls: this.renderer.info.render.calls,
    };
  }
}
