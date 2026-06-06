// ─────────────────────────────────────────────────────────────────────────
// Chain PvP UNO — Engine Types (pure, deterministic, no external state)
// ─────────────────────────────────────────────────────────────────────────

/** The four play colours. 4 is the "wild / no colour yet" sentinel. */
export type Color = 0 | 1 | 2 | 3;
export const WILD_COLOR = 4 as const;
export const COLORS = ["red", "yellow", "green", "blue"] as const;

/** Card kinds. 0..9 are the number cards; 10..14 are the actions/wilds. */
export const SKIP = 10;
export const REVERSE = 11;
export const DRAW_TWO = 12;
export const WILD = 13;
export const WILD_FOUR = 14;

/** Hand size dealt to each player at the start. */
export const HAND_SIZE = 7;

/**
 * A card is a single byte ("code"):
 *   colored card:  code = (color << 4) | kind   (color 0..3, kind 0..12)  → 0..60
 *   Wild:          code = 64
 *   Wild Draw Four:code = 65
 * Decode: wilds are code >= 64; otherwise color = code >> 4, kind = code & 15.
 */
export type CardCode = number;

export function makeCard(color: number, kind: number): CardCode {
  if (kind === WILD) return 64;
  if (kind === WILD_FOUR) return 65;
  return (color << 4) | kind;
}
export function cardColor(code: CardCode): number {
  return code >= 64 ? WILD_COLOR : code >> 4;
}
export function cardKind(code: CardCode): number {
  return code >= 64 ? (code === 64 ? WILD : WILD_FOUR) : code & 15;
}
export function isWild(code: CardCode): boolean {
  return code >= 64;
}
export function isNumber(code: CardCode): boolean {
  return !isWild(code) && cardKind(code) <= 9;
}

/** Full, authoritative game state held by the engine (and the mock host). */
export interface UnoState {
  numPlayers: number;
  /** Each player's cards (face codes). Hidden info — UI only reveals the viewer's own. */
  hands: CardCode[][];
  /** Face-down draw pile. The NEXT card to draw is the last element (pop). */
  drawPile: CardCode[];
  /** Discard pile. The current top card is the last element. */
  discard: CardCode[];
  /** The colour currently in force (a wild sets this to the chooser's pick). */
  activeColor: Color;
  /** Whose turn it is (0..numPlayers-1). */
  currentPlayer: number;
  /** Turn direction: +1 clockwise, -1 after a Reverse. */
  direction: 1 | -1;
  /** True once the current player has drawn this turn (may play that card or pass). */
  drawnThisTurn: boolean;
  /** Accumulated draw-stack penalty (+2/+4 stacking). 0 = no stack active. The player to move must
   *  counter with another +2/+4 (growing it) or "absorb" — draw the whole stack and be skipped. */
  pendingDraw: number;
  /** UI hint: the player most recently skipped (by a Skip, a 2-player Reverse, or absorbing a stack);
   *  -1 = none. Reset on every action. Not authoritative — purely for the skip animation. */
  lastSkipped: number;
  /** Set to the winning player index once someone empties their hand. */
  winner: number | null;
  /** Match seed (bytes32 hex) — all shuffles/draws derive from this. */
  seed: `0x${string}`;
  /** Monotonic RNG counter, advanced on every shuffle so reshuffles stay deterministic. */
  rngCounter: number;
}

/** A player action. `color` is only meaningful when playing a wild. */
export type Action =
  | { type: "play"; index: number; color?: Color }
  | { type: "draw" }
  | { type: "pass" };
