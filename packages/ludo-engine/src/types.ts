// ─────────────────────────────────────────────────────────────────────────
// Chain PvP Ludo — Engine Types (pure, deterministic, no external state)
// ─────────────────────────────────────────────────────────────────────────

export type Seat = 0 | 1 | 2 | 3;

/** Pieces each player owns. */
export const PIECES_PER_PLAYER = 4;

/** Length of the shared outer circuit (global fields 0..39). */
export const TRACK_LENGTH = 40;

/** First progress index of a player's private home column. */
export const HOME_ENTRY = TRACK_LENGTH; // 40

/** Last (innermost) home-column square. Home column = 40,41,42,43. */
export const GOAL_PROGRESS = 43;

/** Sentinel: piece sits in its base, not yet on the board. */
export const IN_BASE = -1;

/** Where each seat's start field sits on the shared circuit. */
export const START_OFFSET: Record<Seat, number> = { 0: 0, 1: 10, 2: 20, 3: 30 };

/**
 * A piece's `progress` is measured from its OWN start field:
 *   -1        → in base
 *   0..39     → on the shared circuit (relative to own start)
 *   40..43    → in the private home column (4 goal squares)
 * Win = all 4 pieces with progress >= HOME_ENTRY.
 */
export interface Piece {
  id: number; // 0..3 within the owning player
  seat: Seat;
  progress: number;
}

export interface PlayerState {
  seat: Seat;
  pieces: Piece[]; // length PIECES_PER_PLAYER
}

export interface GameState {
  /** Indexed by seat. */
  players: Record<Seat, PlayerState>;
  /** Active seats in turn order, e.g. [0,1,2,3]. */
  seats: Seat[];
  /** Index into `seats` whose turn it currently is. */
  currentSeatIndex: number;
  /** Monotonic roll counter — drives deterministic dice. One per roll. */
  turnIndex: number;
  /** Match seed (bytes32 hex). All dice derive from this. */
  seed: `0x${string}`;
  winner: Seat | null;
  moveLog: MoveLogEntry[];
}

export interface CapturedRef {
  seat: Seat;
  pieceId: number;
}

export interface Move {
  seat: Seat;
  pieceId: number;
  fromProgress: number;
  toProgress: number;
  /** True when this move brings a piece out of base onto the start field. */
  leavesBase: boolean;
  /** Opponent pieces this move sends back to base. */
  captures: CapturedRef[];
}

export interface MoveLogEntry {
  turnIndex: number;
  seat: Seat;
  roll: number;
  /** null = the player had no legal move and the turn was skipped. */
  pieceId: number | null;
  toProgress: number | null;
  captures: CapturedRef[];
}

export interface RankEntry {
  seat: Seat;
  piecesHome: number;
  /** Tiebreak: sum of forward progress across all pieces. */
  totalProgress: number;
  rank: number;
}
