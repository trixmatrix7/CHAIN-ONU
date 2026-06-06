// Tiny SFX manager over HTMLAudio. Files are Kenney CC0 (.ogg) in /public/assets/audio.
// Browsers block audio until the first user gesture — that's the Quick Play / Roll click, after
// which everything plays. Each cue clones its element so overlapping plays don't cut each other off.

export type Cue =
  | "dice" | "step" | "capture" | "home" | "win" | "click" | "turn"
  | "play" | "draw" | "shuffle";

const FILE: Record<Cue, string> = {
  dice: "dice-roll",
  step: "step",
  capture: "capture",
  home: "home",
  win: "win",
  click: "click",
  turn: "turn",
  play: "card-play",
  draw: "card-draw",
  shuffle: "shuffle",
};

const VOL: Record<Cue, number> = {
  dice: 0.55,
  step: 0.28,
  capture: 0.6,
  home: 0.5,
  win: 0.7,
  click: 0.4,
  turn: 0.5,
  play: 0.6,
  draw: 0.55,
  shuffle: 0.5,
};

const base: Partial<Record<Cue, HTMLAudioElement>> = {};
let muted = false;

function elementFor(cue: Cue): HTMLAudioElement | null {
  if (typeof Audio === "undefined") return null;
  let e = base[cue];
  if (!e) {
    e = new Audio(`/assets/audio/${FILE[cue]}.ogg`);
    e.preload = "auto";
    base[cue] = e;
  }
  return e;
}

export const Sound = {
  preload() {
    (Object.keys(FILE) as Cue[]).forEach(elementFor);
  },
  play(cue: Cue, volumeScale = 1) {
    if (muted) return;
    const e = elementFor(cue);
    if (!e) return;
    try {
      const a = e.cloneNode(true) as HTMLAudioElement;
      a.volume = Math.min(1, VOL[cue] * volumeScale);
      void a.play().catch(() => {});
    } catch {
      /* ignore */
    }
  },
  setMuted(m: boolean) {
    muted = m;
  },
  isMuted() {
    return muted;
  },
};
