import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import gsap from "gsap";
import { Sound } from "../sound/sounds";
import {
  GRID,
  TRACK,
  HOME_ARMS,
  BASE_ARMS,
  CENTER,
  COLOR_HEX,
  ACTOR_COLORS,
  progressToCell,
  armColorForActor,
  startOffset,
} from "../pixi/boardLayout";
import type { LudoState } from "../game/codec";

export interface RenderCtx {
  yourActor: number;
  yourTurn: boolean;
  legalPieces: number[];
  onPieceClick: (pieceId: number) => void;
}

const CELL = 1.0; // world units per board square
const TILE = 0.84; // tile footprint (gap reveals the green plateau → grid look)
const TILE_H = 0.12; // tile thickness
const SURFACE_Y = 0; // top of the green plateau; tiles rest on it
const TILE_TOP = SURFACE_Y + TILE_H;

const ASSET = (n: string) => `/assets/3d/${n}.glb`;

// Die landing spot (clear diagonal grass between two arms) and the (x,z) tilt that puts face N up.
// Texture order below: 1/6 on ±Y, 2/5 on ±Z, 3/4 on ±X.
const DIE_LAND = { x: 2.2, z: 2.2 };
const DIE_FACE_EULER: Record<number, [number, number]> = {
  1: [0, 0],
  6: [Math.PI, 0],
  2: [-Math.PI / 2, 0],
  5: [Math.PI / 2, 0],
  3: [0, Math.PI / 2],
  4: [0, -Math.PI / 2],
};

const DIE_PIPS: Record<number, Array<[number, number]>> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]],
};

/** A floating "digital glitch" name plate (RGB-split text + scanlines) that always faces the camera. */
function makeNameSprite(name: string): THREE.Sprite {
  const W = 256;
  const H = 72;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, W, H);
  g.font = "bold 40px ui-monospace, 'Courier New', monospace";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const x = W / 2;
  const y = H / 2;
  g.globalAlpha = 0.85; // chromatic-aberration ghosts
  g.fillStyle = "#ff2d6b";
  g.fillText(name, x - 3, y);
  g.fillStyle = "#22e0ff";
  g.fillText(name, x + 3, y);
  g.globalAlpha = 1;
  g.fillStyle = "#eaffd0";
  g.fillText(name, x, y);
  g.globalAlpha = 0.16; // scanlines
  g.fillStyle = "#000";
  for (let i = 0; i < H; i += 3) g.fillRect(0, i, W, 1);
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(2.0, 0.56, 1);
  sp.renderOrder = 20;
  return sp;
}

/** A white die-face texture with black pips for value n (1..6). */
function makeDieFaceTexture(n: number): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f5f5ef";
  g.beginPath();
  (g.roundRect ? g.roundRect(6, 6, S - 12, S - 12, 20) : g.rect(6, 6, S - 12, S - 12));
  g.fill();
  g.fillStyle = "#16181c";
  const at = [S * 0.27, S * 0.5, S * 0.73];
  for (const [gx, gy] of DIE_PIPS[n]) {
    g.beginPath();
    g.arc(at[gx], at[gy], S * 0.082, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

/** Board (col,row) on the 11×11 grid → world position, board centred at the origin. */
function cellToWorld(col: number, row: number): THREE.Vector3 {
  const half = (GRID - 1) / 2;
  return new THREE.Vector3((col - half) * CELL, SURFACE_Y, (row - half) * CELL);
}

// ── Map themes ───────────────────────────────────────────────────────────────
// A theme only swaps the plateau colours, lighting, fog and the ringed props (with tints). The
// board geometry + the ring positions/sizes are SHARED across all themes, so proportions stay
// identical and nothing ever occludes the board or the home areas.
type Prop = { name: string; tint?: number; emissive?: number; sway?: boolean };
export interface Theme {
  grass: number;
  dirt: number;
  rock: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiInt: number;
  key: number;
  keyInt: number;
  rim: number;
  peak: Prop; // 8 big outer formations
  mid: Prop[]; // 8 mid formations (cycled)
  flora: Prop[]; // 8 inner plants/details (cycled, sit on the surface)
  water?: boolean;
  seaColor?: number;
  iceFloes?: boolean; // floating ice chunks (with penguins) in the surrounding water
  weather?: "snow" | "sand"; // ambient weather particles
}

export const THEMES: Record<string, Theme> = {
  meadow: {
    grass: 0x4caf50, dirt: 0x6b4a2f, rock: 0x4a4f5a, fog: 0x0c0e12, fogNear: 31, fogFar: 54,
    hemiSky: 0xbfd4ff, hemiGround: 0x3a2f25, hemiInt: 1.05, key: 0xfff4e0, keyInt: 2.0, rim: 0x88aaff,
    peak: { name: "hex/mountain" },
    mid: [{ name: "hex/stone-hill" }, { name: "hex/stone-rocks" }, { name: "hex/grass-forest" }],
    flora: [{ name: "tree/pine-tall", sway: true }, { name: "tree/pine-round", sway: true }, { name: "tree/cone", sway: true }],
  },
  snow: {
    grass: 0xeef4fb, dirt: 0xaebccb, rock: 0x7c8b9a, fog: 0xcdd9e8, fogNear: 30, fogFar: 58,
    hemiSky: 0xeaf3ff, hemiGround: 0xaebccb, hemiInt: 1.15, key: 0xffffff, keyInt: 1.9, rim: 0xaac4ff,
    water: true, seaColor: 0x9fc4d8, iceFloes: true, weather: "snow",
    peak: { name: "hex/mountain", tint: 0xeaf2ff },
    mid: [{ name: "hex/stone-hill", tint: 0xdfe8f0 }, { name: "hex/stone-rocks", tint: 0xd0dae6 }, { name: "snow/pine-snow" }],
    flora: [{ name: "snow/pine-snow", sway: true }, { name: "snow/pine-snow-small", sway: true }],
  },
  desert: {
    grass: 0xe3c486, dirt: 0xc59b5a, rock: 0x8a6a3a, fog: 0x241c12, fogNear: 31, fogFar: 56,
    hemiSky: 0xffe6b0, hemiGround: 0x5a4020, hemiInt: 1.05, key: 0xfff0c8, keyInt: 2.1, rim: 0xffcaa0,
    weather: "sand",
    peak: { name: "hex/mountain", tint: 0xdcc08a },
    mid: [{ name: "hex/sand-rocks" }, { name: "hex/stone-rocks", tint: 0xcdab70 }, { name: "hex/sand" }],
    flora: [{ name: "nature/cactus-tall", sway: true }, { name: "nature/cactus-short", sway: true }, { name: "nature/palm", sway: true }],
  },
  autumn: {
    grass: 0x7c8a3c, dirt: 0x6b4a2f, rock: 0x5a5048, fog: 0x1a140d, fogNear: 31, fogFar: 56,
    hemiSky: 0xffe0b0, hemiGround: 0x4a3520, hemiInt: 1.05, key: 0xffe6c0, keyInt: 2.0, rim: 0xffb060,
    peak: { name: "hex/mountain", tint: 0x9a8a6a },
    mid: [{ name: "hex/grass-forest", tint: 0xc08a3a }, { name: "hex/stone-hill", tint: 0x9a8a5a }, { name: "hex/stone-rocks" }],
    flora: [{ name: "nature/oak-fall", sway: true }, { name: "nature/cone-fall", sway: true }, { name: "nature/tree-fall", sway: true }, { name: "nature/mushroom-red" }, { name: "nature/mushroom-tan" }],
  },
  graveyard: {
    grass: 0x3a4038, dirt: 0x2e2a26, rock: 0x33302c, fog: 0x0a0c0a, fogNear: 28, fogFar: 50,
    hemiSky: 0x6a7a8a, hemiGround: 0x14160f, hemiInt: 0.8, key: 0xc0c8dc, keyInt: 1.35, rim: 0x6a80ff,
    peak: { name: "hex/mountain", tint: 0x3a3a42 },
    mid: [{ name: "grave/crypt" }, { name: "hex/stone-rocks", tint: 0x33302c }, { name: "grave/rocks" }],
    flora: [{ name: "grave/dead-pine", sway: true }, { name: "grave/gravestone-round" }, { name: "grave/gravestone-cross" }, { name: "grave/dead-pine2", sway: true }, { name: "grave/pumpkin" }],
  },
  tropical: {
    grass: 0xe8d29a, dirt: 0xc9a86a, rock: 0x8a6a3a, fog: 0x2a4a66, fogNear: 34, fogFar: 62,
    hemiSky: 0xaee0ff, hemiGround: 0x3a5a4a, hemiInt: 1.1, key: 0xfff4e0, keyInt: 2.0, rim: 0x66c0ff,
    water: true,
    peak: { name: "hex/stone-hill", tint: 0xa8b0b8 },
    mid: [{ name: "hex/sand-rocks" }, { name: "nature/palm", sway: true }, { name: "hex/sand" }],
    flora: [{ name: "nature/palm", sway: true }, { name: "nature/palm-short", sway: true }],
  },
};

/**
 * Three.js mirror of PixiBoard: same init/update/destroy + RenderCtx contract, so the React
 * canvas wrapper is unchanged. Renders the cross board on a hex-style mesa ringed by Kenney
 * mountain/tree GLBs; pawns are procedural, tinted to the four player colours.
 */
export class ThreeBoard {
  private theme: Theme;
  private swayProps: Array<{ obj: THREE.Object3D; phase: number }> = [];
  private bobbers: Array<{ obj: THREE.Object3D; baseY: number; phase: number; amp: number }> = [];
  private weatherSprites: Array<{ s: THREE.Sprite; vx: number; vy: number; vz: number }> = [];
  constructor(themeKey = "meadow") {
    this.theme = THEMES[themeKey] ?? THEMES.meadow;
  }

  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera!: THREE.PerspectiveCamera;
  private controls!: OrbitControls;
  private host!: HTMLDivElement;
  private raf = 0;
  private ro?: ResizeObserver;
  private clock = new THREE.Clock();
  private inited = false;

  private pawnLayer = new THREE.Group();
  private charLayer = new THREE.Group(); // skin avatars beside each base
  private skinsBuilt = false;
  private nameSprites: Array<{ sprite: THREE.Sprite; bx: number; by: number; bz: number }> = [];
  private pawns = new Map<number, THREE.Group>(); // key = actor*4 + pieceId
  private pawnProgress = new Map<number, number>(); // last rendered progress per pawn
  private pawnTimelines = new Map<number, gsap.core.Timeline>();
  private numPlayers = 4;
  private sceneryClip: THREE.Plane[] = []; // cut props at the round island edge + below the disk

  private arrows: THREE.Object3D[] = []; // pool of turn indicators — one parked over each legal pawn
  private die: THREE.Mesh | null = null; // 3D die that rolls onto the board
  private shownRoll = 0; // last roll value we animated
  private introActive = false;
  private introLook = new THREE.Vector3(0, 9, 0);
  private introT0 = 0;
  private readonly introDur = 3.6;
  private camFrom = new THREE.Vector3(0, 34, 5);
  private camTo = new THREE.Vector3(0, 16.5, 18);
  private lookFrom = new THREE.Vector3(0, 9, 0);
  private lookTo = new THREE.Vector3(0, 0.5, 0);
  private gltf = new GLTFLoader(); // shared loader (Draco-enabled)
  private draco: DRACOLoader | null = null;
  private modelCache = new Map<string, Promise<THREE.Object3D>>(); // load each GLB once, clone per use

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private clickable = new Map<THREE.Object3D, number>(); // mesh → pieceId (your legal pawns)
  private onPieceClick: (pieceId: number) => void = () => {};
  private onPointerDown = (e: PointerEvent) => this.handlePointer(e);

  async init(host: HTMLDivElement) {
    this.host = host;
    const w = host.clientWidth || 560;
    const h = host.clientHeight || w;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.localClippingEnabled = true; // per-material clipping for the scenery cut
    this.sceneryClip = this.buildSceneryClip();
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.touchAction = "none";

    // Pull back / widen enough that the avatars (radius ~7) + name plates frame in portrait too.
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.1, 100);
    this.camera.position.set(0, 16.5, 18);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.5, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 10;
    this.controls.maxDistance = 26;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = Math.PI / 2.25; // never go under the board
    this.controls.update();

    // Draco-enabled loader (decoder from the gstatic CDN) so compressed GLBs load without lag.
    this.draco = new DRACOLoader();
    this.draco.setDecoderConfig({ type: "js" });
    this.draco.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.7/");
    this.gltf.setDRACOLoader(this.draco);

    // Fog tinted to the page backdrop: starts past the board (~24 units away) so the board stays
    // crisp while the far peaks/rim fade out softly instead of cutting hard against black.
    this.scene.fog = new THREE.Fog(this.theme.fog, this.theme.fogNear, this.theme.fogFar);

    this.buildLights();
    this.buildMesa();
    this.buildBoard();
    this.buildDie();
    this.scene.add(this.pawnLayer, this.charLayer);

    this.inited = true;
    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);

    // Async scenery (Kenney GLBs) — the board is already interactive without them.
    this.loadScenery();
    if (this.theme.weather) this.buildWeather(this.theme.weather);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);

    this.startIntro();
    this.loop();
  }

  /** Begin the loop-driven camera fly-in (descends from high to the 3/4 view). Pure lerp. */
  private startIntro() {
    this.introActive = true;
    this.controls.enabled = false;
    this.camera.position.copy(this.camFrom);
    this.introLook.copy(this.lookFrom);
    this.introT0 = this.clock.getElapsedTime();
  }

  private finishIntro() {
    if (!this.introActive) return;
    this.introActive = false;
    this.camera.position.copy(this.camTo); // snap to the final framing (clean even if skipped early)
    this.controls.enabled = true;
    this.controls.target.copy(this.lookTo);
    this.controls.update();
  }

  /** Advance the camera fly-in one frame, then hand control back to OrbitControls. */
  private tickIntro(t: number) {
    const p = Math.min(1, (t - this.introT0) / this.introDur);
    const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; // ease in-out
    this.camera.position.lerpVectors(this.camFrom, this.camTo, e);
    this.introLook.lerpVectors(this.lookFrom, this.lookTo, e);
    this.camera.lookAt(this.introLook);
    if (p >= 1) this.finishIntro();
  }

  private buildLights() {
    const th = this.theme;
    this.scene.add(new THREE.HemisphereLight(th.hemiSky, th.hemiGround, th.hemiInt));
    const key = new THREE.DirectionalLight(th.key, th.keyInt);
    key.position.set(8, 16, 9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const d = 14;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 50;
    key.shadow.bias = -0.0004;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(th.rim, 0.5);
    rim.position.set(-9, 7, -8);
    this.scene.add(rim);
  }

  /** A soft round island (not a chopped hex block): rounded grass top with a gentle outward slope,
   * a dirt band, and a rock mound that tapers smoothly to a point below. */
  /** Clip planes that trim scenery to the round island: a 48-sided prism at the grass rim (so props
   * are sliced cleanly at the circle edge) plus a floor just under the disk (no overhang below it). */
  private buildSceneryClip(): THREE.Plane[] {
    const R = 10.0; // inside the grass top (radius 10.4) so every cut lands on green, no rim overhang
    const N = 48; // sides — high enough to read as a smooth circular cut
    const planes: THREE.Plane[] = [];
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      // Inward-facing normal: keep fragments whose radius along this direction is ≤ R.
      planes.push(new THREE.Plane(new THREE.Vector3(-Math.cos(t), 0, -Math.sin(t)), R));
    }
    // Floor: keep y ≥ disk underside so nothing pokes out below the island.
    planes.push(new THREE.Plane(new THREE.Vector3(0, 1, 0), 1.0 - SURFACE_Y));
    return planes;
  }

  private buildMesa() {
    const SEG = 72; // round silhouette, no hard corners
    const th = this.theme;

    // Rock mound — smooth-shaded, tapering to a narrow base so it reads as a floating hill, not a cut cylinder.
    const rock = new THREE.Mesh(
      new THREE.CylinderGeometry(10.2, 3.4, 6.5, SEG, 1),
      new THREE.MeshStandardMaterial({ color: th.rock, roughness: 1 }),
    );
    rock.position.y = SURFACE_Y - 0.2 - 3.25;
    rock.castShadow = true;
    rock.receiveShadow = true;
    this.scene.add(rock);

    // Dirt band sloping inward beneath the grass.
    const dirt = new THREE.Mesh(
      new THREE.CylinderGeometry(10.7, 10.0, 0.8, SEG, 1),
      new THREE.MeshStandardMaterial({ color: th.dirt, roughness: 1 }),
    );
    dirt.position.y = SURFACE_Y - 0.2 - 0.4;
    dirt.receiveShadow = true;
    this.scene.add(dirt);

    // Surface top — slightly wider at the bottom so the rim slopes out instead of a vertical cut.
    const grass = new THREE.Mesh(
      new THREE.CylinderGeometry(10.4, 10.9, 0.5, SEG, 1),
      new THREE.MeshStandardMaterial({ color: th.grass, roughness: 0.95 }),
    );
    grass.position.y = SURFACE_Y - 0.25;
    grass.receiveShadow = true;
    this.scene.add(grass);

    if (th.water) this.buildSea();
    if (th.iceFloes) this.buildIceFloes();
  }

  /** A wide translucent sea around the floating island (tropical / snow). */
  private buildSea() {
    const sea = new THREE.Mesh(
      new THREE.CircleGeometry(60, 64),
      new THREE.MeshStandardMaterial({ color: this.theme.seaColor ?? 0x1f93c4, roughness: 0.3, metalness: 0.1, transparent: true, opacity: 0.88 }),
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = SURFACE_Y - 2.0;
    this.scene.add(sea);
  }

  /** Floating ice floes (with a few penguins) drifting in the surrounding water. */
  private buildIceFloes() {
    const floeMat = new THREE.MeshStandardMaterial({ color: 0xeaf3fb, roughness: 0.7, flatShading: true });
    const N = 9;
    for (let i = 0; i < N; i++) {
      const a = i * 2.399;
      const r = 13 + (i % 4) * 2.6; // out in the water, clear of the island (radius ~10.6)
      const sz = 1.6 + (i % 3) * 0.9;
      const floe = new THREE.Mesh(new THREE.CylinderGeometry(sz, sz * 0.85, 0.4, 6), floeMat);
      const y = SURFACE_Y - 1.8;
      floe.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      floe.rotation.y = a;
      floe.castShadow = true;
      this.scene.add(floe);
      this.bobbers.push({ obj: floe, baseY: y, phase: i * 1.3, amp: 0.18 });
    }
  }

  /** Ambient weather: drifting snow or blowing desert dust (Kenney Particle Pack sprites). */
  private buildWeather(type: "snow" | "sand") {
    const tex = new THREE.TextureLoader().load(`/assets/particles/${type === "snow" ? "snow" : "dust"}.png`);
    const N = type === "snow" ? 160 : 90;
    const scale = type === "snow" ? 0.16 : 0.3;
    const color = type === "snow" ? 0xffffff : 0xd8b87a;
    const opacity = type === "snow" ? 0.9 : 0.5;
    for (let i = 0; i < N; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, fog: false }));
      s.scale.set(scale, scale, 1);
      s.position.set((Math.random() - 0.5) * 26, Math.random() * 16, (Math.random() - 0.5) * 26);
      this.scene.add(s);
      if (type === "snow") {
        this.weatherSprites.push({ s, vx: (Math.random() - 0.5) * 0.6, vy: -(1.2 + Math.random()), vz: (Math.random() - 0.5) * 0.6 });
      } else {
        this.weatherSprites.push({ s, vx: 3 + Math.random() * 2, vy: (Math.random() - 0.5) * 0.4, vz: (Math.random() - 0.5) * 1.5 });
      }
    }
  }

  private buildBoard() {
    const board = new THREE.Group();
    const tileGeo = new THREE.BoxGeometry(TILE, TILE_H, TILE);

    const trackMat = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.85 });
    const tile = (col: number, row: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(tileGeo, mat);
      const p = cellToWorld(col, row);
      m.position.set(p.x, SURFACE_Y + TILE_H / 2, p.z);
      m.castShadow = true;
      m.receiveShadow = true;
      board.add(m);
    };

    for (const c of TRACK) tile(c.col, c.row, trackMat);

    for (let arm = 0; arm < 4; arm++) {
      const hex = COLOR_HEX[ACTOR_COLORS[arm]];
      const homeMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6, emissive: hex, emissiveIntensity: 0.12 });
      for (const c of HOME_ARMS[arm]) tile(c.col, c.row, homeMat);

      // Base cluster: a flat colour dot under each of the player's four idle figures.
      const dotMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.5, emissive: hex, emissiveIntensity: 0.35 });
      const ringMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, emissive: hex, emissiveIntensity: 0.15 });
      for (const c of BASE_ARMS[arm]) {
        const p = cellToWorld(c.col, c.row);
        const halo = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 28), ringMat);
        halo.position.set(p.x, TILE_TOP + 0.015, p.z);
        halo.receiveShadow = true;
        board.add(halo);
        const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.06, 28), dotMat);
        dot.position.set(p.x, TILE_TOP + 0.03, p.z);
        dot.receiveShadow = true;
        board.add(dot);
      }
    }

    // Centre hub — kept small so it never overlaps the home/goal cells (which sit 1 cell away).
    const cc = cellToWorld(CENTER.col, CENTER.row);
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.56, TILE_H + 0.06, 24),
      new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.5, metalness: 0.2 }),
    );
    hub.position.set(cc.x, SURFACE_Y + (TILE_H + 0.06) / 2, cc.z);
    hub.castShadow = true;
    board.add(hub);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.4, 0.05, 12, 40),
      new THREE.MeshStandardMaterial({ color: 0xd7ff3a, emissive: 0xd7ff3a, emissiveIntensity: 0.5, roughness: 0.4 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(cc.x, TILE_TOP + 0.03, cc.z);
    board.add(ring);

    this.scene.add(board);
  }

  // ---- procedural pawn -------------------------------------------------------

  private makePawn(colorHex: number): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45, metalness: 0.05 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.12, 24), mat);
    base.position.y = 0.06;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.32, 0.46, 24), mat);
    body.position.y = 0.12 + 0.23;
    const collar = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 16), mat);
    collar.position.y = 0.12 + 0.46;
    collar.scale.y = 0.5;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 20), mat);
    head.position.y = 0.12 + 0.46 + 0.2;
    for (const m of [base, body, collar, head]) {
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    }
    g.userData.headY = head.position.y + 0.19; // top of head, for the arrow
    g.userData.meshes = [base, body, collar, head];
    return g;
  }

  private pawnFor(actor: number, pieceId: number): THREE.Group {
    const key = actor * 4 + pieceId;
    let p = this.pawns.get(key);
    if (!p) {
      p = this.makePawn(COLOR_HEX[armColorForActor(this.numPlayers, actor)]);
      p.userData.key = key;
      this.pawnLayer.add(p);
      this.pawns.set(key, p);
    }
    return p;
  }

  // ---- scenery + arrow (async) ----------------------------------------------

  /** Load a GLB once (cached) and resolve a fresh clone each call — avoids re-fetch/parse lag. */
  private loadModel(name: string): Promise<THREE.Object3D> {
    let p = this.modelCache.get(name);
    if (!p) {
      p = new Promise<THREE.Object3D>((resolve, reject) =>
        this.gltf.load(ASSET(name), (g) => resolve(g.scene), undefined, reject),
      );
      this.modelCache.set(name, p);
    }
    return p.then((scene) => cloneSkinned(scene));
  }

  private loadScenery() {
    // SHARED positions across all themes (so proportions never change + nothing occludes the board):
    // [deg, radius, footprint]. peaks = 8 big outer; mid = 8; flora = 8 inner. The theme only swaps
    // WHICH model + tint goes in each slot.
    const PEAKS: Array<[number, number, number]> = [
      [35, 9.6, 4.0], [80, 9.9, 4.4], [130, 9.6, 4.0], [175, 10.0, 4.6],
      [218, 9.6, 4.0], [262, 9.9, 4.4], [305, 9.6, 4.2], [350, 10.0, 4.6],
    ];
    const MID: Array<[number, number, number]> = [
      [12, 8.4, 3.0], [57, 8.2, 2.6], [103, 8.5, 3.0], [152, 8.3, 3.0],
      [197, 8.2, 2.6], [240, 8.5, 3.0], [283, 8.3, 3.0], [328, 8.4, 3.0],
    ];
    const FLORA: Array<[number, number, number]> = [
      [25, 8.4, 1.2], [68, 8.3, 1.1], [113, 8.4, 1.0], [158, 8.4, 1.2],
      [205, 8.3, 1.1], [248, 8.4, 1.0], [295, 8.4, 1.2], [338, 8.3, 1.1],
    ];
    const th = this.theme;
    const place = (slots: typeof PEAKS, props: Prop[]) =>
      slots.forEach(([deg, radius, foot], i) => {
        const prop = props[i % props.length];
        // Hex terrain props sink into the ground (hide the block base); plants/details sit on top.
        const sinkFrac = prop.name.startsWith("hex/") ? 0.38 : 0;
        this.loadModel(prop.name)
          .then((obj) => this.placeProp(obj, deg, radius, foot, sinkFrac, prop))
          .catch((e) => console.warn(`scenery load failed: ${prop.name}`, e));
      });
    place(PEAKS, [th.peak]);
    place(MID, th.mid);
    place(FLORA, th.flora);
  }

  private placeProp(obj: THREE.Object3D, deg: number, radius: number, footprint: number, sinkFrac: number, prop: Prop) {
    const box = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3();
    box.getSize(size);
    obj.scale.setScalar(footprint / Math.max(size.x, size.z, 0.001));
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      if (prop.emissive !== undefined) {
        m.material = new THREE.MeshStandardMaterial({
          color: prop.tint ?? prop.emissive,
          emissive: prop.emissive,
          emissiveIntensity: 0.55,
          roughness: 0.4,
          metalness: 0.2,
        });
      } else if (prop.tint !== undefined) {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.color.setHex(prop.tint); // multiplies the colormap → re-tints the model
        m.material = mat;
      }
    });
    // Cut the prop to the island: slice it at the round edge + below the disk (world-space planes).
    // Render DoubleSide so the sliced cross-section reads as solid instead of a see-through hole.
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mm of mats) {
        mm.clippingPlanes = this.sceneryClip;
        mm.clipShadows = true;
        mm.side = THREE.DoubleSide;
      }
    });
    const box2 = new THREE.Box3().setFromObject(obj);
    const sink = (box2.max.y - box2.min.y) * sinkFrac;
    const a = (deg * Math.PI) / 180;
    obj.position.set(Math.cos(a) * radius, SURFACE_Y - box2.min.y - 0.05 - sink, Math.sin(a) * radius);
    obj.rotation.y = a + Math.PI;
    this.scene.add(obj);
    if (prop.sway) this.swayProps.push({ obj, phase: this.swayProps.length * 1.7 });
  }

  /** A bold lime arrow that clearly points DOWN at a pawn's head (bobs in the loop). */
  private makeArrow(): THREE.Group {
    const arrow = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd7ff3a,
      emissive: 0xd7ff3a,
      emissiveIntensity: 0.65,
      roughness: 0.35,
      metalness: 0.1,
    });
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.4, 6), mat);
    head.rotation.x = Math.PI; // tip points down (-Y)
    head.position.y = 0.2;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.32, 12), mat);
    shaft.position.y = 0.55;
    arrow.add(head, shaft);
    return arrow;
  }

  /** Park one arrow over the head of every legal pawn; hide the rest of the pool. */
  private showArrowsOver(targets: THREE.Group[]) {
    for (let i = 0; i < targets.length; i++) {
      let arrow = this.arrows[i];
      if (!arrow) {
        arrow = this.makeArrow();
        this.arrows[i] = arrow;
      }
      const t = targets[i];
      if (arrow.parent !== t) {
        arrow.parent?.remove(arrow);
        t.add(arrow);
      }
      arrow.position.set(0, (t.userData.headY as number) + 0.35, 0);
      arrow.visible = true;
    }
    for (let i = targets.length; i < this.arrows.length; i++) {
      this.arrows[i].parent?.remove(this.arrows[i]);
    }
  }

  /** Place each player's chosen avatar on a coloured podium just OUTSIDE their base (clear of the
   * idle pawns), with a glitchy digital name plate floating above. Runs once. */
  setSkins(skins: string[], names: string[], numPlayers: number) {
    if (this.skinsBuilt || !this.inited) return;
    this.skinsBuilt = true;
    const CHAR_H = 1.2; // avatar height
    const PODIUM_TOP = TILE_TOP + 0.18;
    for (let a = 0; a < numPlayers; a++) {
      const arm = startOffset(numPlayers, a) / 10;
      const cells = BASE_ARMS[arm];
      let cx = 0;
      let cz = 0;
      for (const c of cells) {
        const w = cellToWorld(c.col, c.row);
        cx += w.x;
        cz += w.z;
      }
      cx /= cells.length;
      cz /= cells.length;
      const len = Math.hypot(cx, cz) || 1;
      // Sit at a fixed radius beyond the base cluster so the avatar never overlaps the base pawns.
      const px = (cx / len) * 7.0;
      const pz = (cz / len) * 7.0;
      const colorHex = COLOR_HEX[armColorForActor(numPlayers, a)];

      const podium = new THREE.Mesh(
        new THREE.CylinderGeometry(0.52, 0.62, 0.18, 28),
        new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.6, emissive: colorHex, emissiveIntensity: 0.18 }),
      );
      podium.position.set(px, TILE_TOP + 0.09, pz);
      podium.castShadow = true;
      podium.receiveShadow = true;
      this.charLayer.add(podium);

      // Glitchy digital name plate above the avatar.
      const sprite = makeNameSprite(names[a] ?? `P${a + 1}`);
      const ny = PODIUM_TOP + CHAR_H + 0.55;
      sprite.position.set(px, ny, pz);
      this.charLayer.add(sprite);
      this.nameSprites.push({ sprite, bx: px, by: ny, bz: pz });

      const skin = skins[a] || "male-a";
      this.loadModel(`chars/${skin}`)
        .then((obj) => {
          const box = new THREE.Box3().setFromObject(obj);
          const size = new THREE.Vector3();
          box.getSize(size);
          obj.scale.setScalar(CHAR_H / Math.max(size.y, 0.001));
          obj.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) {
              m.castShadow = true;
              m.receiveShadow = true;
            }
          });
          const b2 = new THREE.Box3().setFromObject(obj);
          obj.position.set(px, PODIUM_TOP - b2.min.y, pz);
          obj.lookAt(0, obj.position.y, 0); // face the board
          this.charLayer.add(obj);
        })
        .catch(() => {});
    }
  }

  // ---- per-state update ------------------------------------------------------

  update(state: LudoState, ctx: RenderCtx) {
    this.numPlayers = state.numPlayers;
    this.onPieceClick = ctx.onPieceClick;
    this.clickable.clear();

    // Dice: animate a roll when the value appears, hide it when blanked between turns.
    if (state.lastRoll !== this.shownRoll) {
      if (state.lastRoll > 0) {
        if (this.introActive) this.finishIntro(); // a roll happened → snap the intro to the end
        // Roll in the active player's own corner so it's obvious whose turn it is.
        this.rollDie(state.lastRoll, this.dieCornerFor(state.numPlayers, state.currentActor));
      } else this.hideDie();
      this.shownRoll = state.lastRoll;
    }

    const arrowTargets: THREE.Group[] = [];
    let baseArrowShown = false; // all base pawns are the same option ("bring one out") → just one arrow

    for (let actor = 0; actor < state.numPlayers; actor++) {
      const isYou = actor === ctx.yourActor;
      for (let i = 0; i < 4; i++) {
        const key = actor * 4 + i;
        const prog = state.progress[key];
        const p = this.pawnFor(actor, i);
        const prev = this.pawnProgress.get(key);

        if (prev === undefined) {
          const cell = progressToCell(state.numPlayers, actor, prog, i);
          const w = cellToWorld(cell.col, cell.row);
          p.position.set(w.x, TILE_TOP, w.z);
        } else if (prev !== prog) {
          this.animatePawn(p, state.numPlayers, actor, i, prev, prog);
          if (prev >= 0 && prog < 0) Sound.play("capture"); // sent back to base
          else if (prev < 40 && prog >= 40) Sound.play("home"); // reached the home column
        }
        this.pawnProgress.set(key, prog);

        const clickable = isYou && ctx.yourTurn && ctx.legalPieces.includes(i);
        this.setPawnHighlight(p, clickable);
        if (clickable) {
          for (const m of p.userData.meshes as THREE.Mesh[]) this.clickable.set(m, i);
          // An arrow over each distinct option: every on-board figure, plus ONE base figure on a 6.
          if (prog >= 0) arrowTargets.push(p);
          else if (!baseArrowShown) {
            arrowTargets.push(p);
            baseArrowShown = true;
          }
        }
      }
    }

    this.showArrowsOver(arrowTargets);
  }

  private setPawnHighlight(p: THREE.Group, on: boolean) {
    gsap.killTweensOf(p.scale);
    if (on) {
      gsap.to(p.scale, { x: 1.12, y: 1.12, z: 1.12, duration: 0.55, yoyo: true, repeat: -1, ease: "sine.inOut" });
    } else {
      gsap.to(p.scale, { x: 1, y: 1, z: 1, duration: 0.2 });
    }
  }

  // ---- 3D die ----------------------------------------------------------------

  private buildDie() {
    // Faces ordered for BoxGeometry [+x,-x,+y,-y,+z,-z] = [3,4,1,6,2,5].
    const faces = [3, 4, 1, 6, 2, 5];
    const mats = faces.map(
      (n) => new THREE.MeshStandardMaterial({ map: makeDieFaceTexture(n), roughness: 0.5, metalness: 0.05 }),
    );
    const die = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.72, 0.72), mats);
    die.castShadow = true;
    die.visible = false;
    this.die = die;
    this.scene.add(die);
  }

  /** The die's resting spot for `actor`: the same inboard diagonal-grass spot as the default
   * DIE_LAND, but rotated into this player's corner (so it never sits on the base figures). The four
   * corners are rotations of one another, so the spot is naturally mirrored per player. */
  private dieCornerFor(numPlayers: number, actor: number): { x: number; z: number } {
    const arm = startOffset(numPlayers, actor) / 10;
    const cells = BASE_ARMS[arm] ?? BASE_ARMS[0];
    // Use the base cluster only to pick the corner DIRECTION, then place the die at the original
    // diagonal grass radius (well inboard of the figures).
    let cx = 0;
    let cz = 0;
    for (const c of cells) {
      const w = cellToWorld(c.col, c.row);
      cx += w.x;
      cz += w.z;
    }
    return { x: Math.sign(cx || 1) * DIE_LAND.x, z: Math.sign(cz || 1) * DIE_LAND.z };
  }

  /** Spin the die energetically IN PLACE (hovering over `at`), decelerating onto `face`. */
  private rollDie(face: number, at: { x: number; z: number } = DIE_LAND) {
    const die = this.die;
    if (!die || !DIE_FACE_EULER[face]) return;
    gsap.killTweensOf(die.position);
    gsap.killTweensOf(die.rotation);
    Sound.play("dice");
    die.visible = true;
    const hoverY = TILE_TOP + 1.4;
    die.position.set(at.x, hoverY + 0.5, at.z);
    die.rotation.set(Math.PI * 0.5, Math.PI * 0.3, Math.PI * 0.25);
    const [ex, ez] = DIE_FACE_EULER[face];
    const tl = gsap.timeline();
    // Drop into the hover spot, then spin in place. End rotation lands exactly on the face:
    // x≡ex, z≡ez and y at a whole number of turns (so the chosen face stays on top).
    tl.to(die.position, { y: hoverY, duration: 0.3, ease: "power2.out" }, 0);
    tl.to(
      die.rotation,
      { x: ex + Math.PI * 10, y: Math.PI * 8, z: ez + Math.PI * 8, duration: 2.0, ease: "power3.out" },
      0,
    );
    // Gentle present-bob once it has settled.
    tl.to(die.position, { y: hoverY + 0.16, duration: 0.22, ease: "sine.inOut" });
    tl.to(die.position, { y: hoverY, duration: 0.22, ease: "sine.inOut" });
  }

  private hideDie() {
    if (!this.die) return;
    gsap.killTweensOf(this.die.position);
    gsap.killTweensOf(this.die.rotation);
    this.die.visible = false;
  }

  /** Walk the pawn cell-by-cell along its path (a hop per field) instead of teleporting. */
  private animatePawn(
    p: THREE.Group,
    numPlayers: number,
    actor: number,
    pieceId: number,
    fromProg: number,
    toProg: number,
  ) {
    const key = actor * 4 + pieceId;
    this.pawnTimelines.get(key)?.kill();

    // Captured: knocked off its field → tumble up, spin, then fly home and land in the base.
    if (fromProg >= 0 && toProg < 0) {
      const cell = progressToCell(numPlayers, actor, toProg, pieceId);
      const b = cellToWorld(cell.col, cell.row);
      const ktl = gsap.timeline({ onComplete: () => this.pawnTimelines.delete(key) });
      ktl.to(p.position, { y: TILE_TOP + 1.9, duration: 0.32, ease: "power2.out" }, 0); // knocked up
      ktl.to(p.rotation, { y: p.rotation.y + Math.PI * 3, x: 0.6, duration: 0.95, ease: "power1.out" }, 0); // tumble
      ktl.to(p.position, { x: b.x, z: b.z, duration: 0.55, ease: "power1.inOut" }, 0.28); // arc home
      ktl.to(p.position, { y: TILE_TOP, duration: 0.38, ease: "bounce.out" }, ">-0.05"); // land in base
      ktl.to(p.rotation, { x: 0, duration: 0.25, ease: "power2.out" }, "<"); // settle upright
      this.pawnTimelines.set(key, ktl);
      return;
    }

    const steps: number[] = [];
    if (toProg > fromProg && fromProg >= 0) {
      for (let s = fromProg + 1; s <= toProg; s++) steps.push(s); // forward, field by field
    } else {
      steps.push(toProg); // leave base / anything else: single move
    }

    const tl = gsap.timeline({ onComplete: () => this.pawnTimelines.delete(key) });
    const perStep = steps.length > 1 ? 0.16 : 0.34;
    for (const s of steps) {
      const cell = progressToCell(numPlayers, actor, s, pieceId);
      const w = cellToWorld(cell.col, cell.row);
      tl.to(p.position, { x: w.x, z: w.z, duration: perStep, ease: "power1.inOut" }, ">");
      // little hop, with a soft step tick per field
      tl.to(p.position, { y: TILE_TOP + 0.32, duration: perStep / 2, ease: "power2.out", onStart: () => Sound.play("step") }, "<");
      tl.to(p.position, { y: TILE_TOP, duration: perStep / 2, ease: "power2.in" }, ">-0.001");
    }
    this.pawnTimelines.set(key, tl);
  }

  // ---- interaction + loop ----------------------------------------------------

  private handlePointer(e: PointerEvent) {
    if (this.introActive) {
      this.finishIntro(); // any interaction skips the intro and hands control back
      return;
    }
    if (this.clickable.size === 0) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...this.clickable.keys()], false);
    if (hits.length) {
      const pieceId = this.clickable.get(hits[0].object);
      if (pieceId !== undefined) this.onPieceClick(pieceId);
    }
  }

  private resize() {
    if (!this.inited) return;
    const w = this.host.clientWidth || 560;
    const h = this.host.clientHeight || w;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const t = this.clock.getElapsedTime();
    if (this.introActive) this.tickIntro(t);
    else this.controls.update();
    for (const arrow of this.arrows) {
      if (!arrow.parent) continue;
      const base = (arrow.parent.userData.headY as number) + 0.35;
      arrow.position.y = base + Math.sin(t * 3) * 0.1;
      arrow.rotation.y = t * 1.6;
    }
    // Trees/plants sway gently in the "wind" (procedural — the GLBs have no wind animation).
    for (const sp of this.swayProps) {
      sp.obj.rotation.z = Math.sin(t * 1.3 + sp.phase) * 0.05 + Math.sin(t * 0.7 + sp.phase) * 0.02;
    }
    // Bobbing ice floes / penguins.
    for (const b of this.bobbers) b.obj.position.y = b.baseY + Math.sin(t * 1.1 + b.phase) * b.amp;
    // Weather particles drift + recycle within a box over the board.
    for (const w of this.weatherSprites) {
      const p = w.s.position;
      p.x += w.vx * 0.016;
      p.y += w.vy * 0.016;
      p.z += w.vz * 0.016;
      if (p.y < SURFACE_Y - 1 || p.x > 14 || p.x < -14) {
        p.set((Math.random() - 0.5) * 26, 15 + Math.random() * 2, (Math.random() - 0.5) * 26);
        if (w.vx > 1) p.x = -14; // sand re-enters from the windward side
      }
    }
    // Glitchy digital name plates: gentle float + rare horizontal jump + opacity flicker.
    for (let i = 0; i < this.nameSprites.length; i++) {
      const n = this.nameSprites[i];
      const jump = Math.sin(t * 47 + i * 5.3) > 0.93 ? 0.07 : 0;
      n.sprite.position.x = n.bx + jump;
      n.sprite.position.y = n.by + Math.sin(t * 1.5 + i) * 0.04;
      (n.sprite.material as THREE.SpriteMaterial).opacity = Math.sin(t * 13 + i * 2.1) < -0.85 ? 0.35 : 1;
    }
    this.renderer.render(this.scene, this.camera);
  };

  destroy() {
    cancelAnimationFrame(this.raf);
    gsap.globalTimeline.clear();
    this.draco?.dispose();
    this.ro?.disconnect();
    this.renderer?.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.controls?.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.renderer?.dispose();
    if (this.inited && this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
