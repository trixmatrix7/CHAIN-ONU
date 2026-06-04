import { Application, Container, Graphics, Sprite, Texture, Assets } from "pixi.js";
import gsap from "gsap";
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
} from "./boardLayout";
import type { LudoState } from "../game/codec";

export interface RenderCtx {
  yourActor: number;
  yourTurn: boolean;
  legalPieces: number[];
  onPieceClick: (pieceId: number) => void;
}

export class PixiBoard {
  app = new Application();
  private boardLayer = new Container();
  private pieceLayer = new Container();
  private diceSprite: Sprite | null = null;
  private cell = 40;
  private pawnTex: Record<string, Texture> = {};
  private diceTex: Texture[] = [];
  private pawns = new Map<number, Sprite>(); // key = actor*4 + pieceId
  private lastDie = 0;

  private inited = false;

  async init(host: HTMLDivElement) {
    const size = Math.min(host.clientWidth, host.clientHeight || host.clientWidth) || 560;
    this.cell = Math.floor(size / GRID);
    const px = this.cell * GRID;
    await this.app.init({
      width: px,
      height: px,
      backgroundAlpha: 0,
      antialias: true,
      preference: "webgl", // more reliable across machines than the WebGPU default
    });
    this.inited = true;
    host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.boardLayer, this.pieceLayer);

    try {
      for (const c of ACTOR_COLORS) this.pawnTex[c] = await Assets.load(`/assets/pawns/pawn_${c}.png`);
      for (let i = 1; i <= 6; i++) this.diceTex[i] = await Assets.load(`/assets/dice/dieWhite_border${i}.png`);
    } catch (e) {
      console.error("Asset load failed (check /assets paths):", e);
    }

    this.drawBoard();
  }

  private xy(col: number, row: number) {
    return { x: col * this.cell + this.cell / 2, y: row * this.cell + this.cell / 2 };
  }

  private drawBoard() {
    const g = new Graphics();
    const s = this.cell;
    const r = Math.max(3, s * 0.18);
    // shared track
    for (const c of TRACK) {
      g.roundRect(c.col * s + 2, c.row * s + 2, s - 4, s - 4, r).fill({ color: 0x1b1d21 }).stroke({ color: 0x2c2f36, width: 1 });
    }
    // home columns + base clusters, tinted per arm
    for (let arm = 0; arm < 4; arm++) {
      const hex = COLOR_HEX[ACTOR_COLORS[arm]];
      for (const c of HOME_ARMS[arm]) {
        g.roundRect(c.col * s + 2, c.row * s + 2, s - 4, s - 4, r).fill({ color: hex, alpha: 0.55 });
      }
      for (const c of BASE_ARMS[arm]) {
        g.circle(c.col * s + s / 2, c.row * s + s / 2, s * 0.34).fill({ color: hex, alpha: 0.28 }).stroke({ color: hex, width: 2, alpha: 0.6 });
      }
    }
    // center
    g.circle(CENTER.col * s + s / 2, CENTER.row * s + s / 2, s * 0.7).fill({ color: 0x121316 }).stroke({ color: 0x3a3d44, width: 2 });
    this.boardLayer.addChild(g);

    const dice = new Sprite(this.diceTex[1]);
    dice.anchor.set(0.5);
    const cc = this.xy(CENTER.col, CENTER.row);
    dice.position.set(cc.x, cc.y);
    if (this.diceTex[1]) dice.width = dice.height = this.cell * 0.9;
    this.diceSprite = dice;
    this.boardLayer.addChild(dice);
  }

  private pawnFor(actor: number, pieceId: number, color: string): Sprite {
    const key = actor * 4 + pieceId;
    let p = this.pawns.get(key);
    if (!p) {
      p = new Sprite(this.pawnTex[color]);
      p.anchor.set(0.5, 0.7);
      p.width = p.height = this.cell * 0.78;
      this.pieceLayer.addChild(p);
      this.pawns.set(key, p);
    }
    return p;
  }

  /** Render the decoded state. Pawns tween to their cells; legal ones pulse and accept taps. */
  update(state: LudoState, ctx: RenderCtx) {
    // dice
    if (this.diceSprite && state.lastRoll >= 1) {
      if (state.lastRoll !== this.lastDie) this.animateRoll(state.lastRoll);
      else this.diceSprite.texture = this.diceTex[state.lastRoll];
    }

    for (let actor = 0; actor < state.numPlayers; actor++) {
      const color = armColorForActor(state.numPlayers, actor);
      const isYou = actor === ctx.yourActor;
      for (let i = 0; i < 4; i++) {
        const prog = state.progress[actor * 4 + i];
        const cellPos = progressToCell(state.numPlayers, actor, prog, i);
        const { x, y } = this.xy(cellPos.col, cellPos.row);
        const p = this.pawnFor(actor, i, color);
        if (p.x === 0 && p.y === 0) p.position.set(x, y);
        else gsap.to(p, { x, y, duration: 0.35, ease: "power2.inOut" });

        const clickable = isYou && ctx.yourTurn && ctx.legalPieces.includes(i);
        p.eventMode = clickable ? "static" : "none";
        p.cursor = clickable ? "pointer" : "default";
        (p as Sprite).removeAllListeners?.();
        if (clickable) p.on("pointertap", () => ctx.onPieceClick(i));
        gsap.killTweensOf(p.scale);
        if (clickable) {
          const tex = this.pawnTex[color];
          const tw = tex?.width || 64;
          const th = tex?.height || 64;
          gsap.to(p.scale, {
            x: ((this.cell * 0.78) / tw) * 1.18,
            y: ((this.cell * 0.78) / th) * 1.18,
            duration: 0.5,
            yoyo: true,
            repeat: -1,
            ease: "sine.inOut",
          });
        }
      }
    }
  }

  private animateRoll(finalFace: number) {
    this.lastDie = finalFace;
    const d = this.diceSprite;
    if (!d || !this.diceTex[finalFace]) return;
    let ticks = 0;
    gsap.fromTo(d, { rotation: -0.3 }, { rotation: 0, duration: 0.5, ease: "back.out(3)" });
    const iv = setInterval(() => {
      d.texture = this.diceTex[1 + Math.floor(Math.random() * 6)];
      if (++ticks > 6) {
        clearInterval(iv);
        d.texture = this.diceTex[finalFace];
      }
    }, 70);
  }

  destroy() {
    gsap.globalTimeline.clear();
    if (this.inited) this.app.destroy(true, { children: true });
  }
}
