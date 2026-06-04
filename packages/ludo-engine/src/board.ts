import {
  IN_BASE,
  START_OFFSET,
  TRACK_LENGTH,
  HOME_ENTRY,
  type GameState,
  type Piece,
  type Seat,
} from "./types.js";

/**
 * Map a piece's own-relative progress to a global circuit field (0..39).
 * Returns null when the piece is in base or in its private home column
 * (those positions never collide across players).
 */
export function globalField(seat: Seat, progress: number): number | null {
  if (progress < 0 || progress >= TRACK_LENGTH) return null;
  return (START_OFFSET[seat] + progress) % TRACK_LENGTH;
}

/** Is this piece currently standing on the shared circuit? */
export function isOnTrack(progress: number): boolean {
  return progress >= 0 && progress < TRACK_LENGTH;
}

/** Is this piece in its home column (a "home" piece)? */
export function isHome(progress: number): boolean {
  return progress >= HOME_ENTRY;
}

/** Is this piece still in base? */
export function isInBase(progress: number): boolean {
  return progress === IN_BASE;
}

/** Flatten all pieces of every seat into a single list. */
export function allPieces(state: GameState): Piece[] {
  return state.seats.flatMap((s) => state.players[s].pieces);
}

/** Opponent pieces that physically occupy a given global circuit field. */
export function opponentsOnField(
  state: GameState,
  movingSeat: Seat,
  field: number,
): Piece[] {
  const hits: Piece[] = [];
  for (const seat of state.seats) {
    if (seat === movingSeat) continue;
    for (const p of state.players[seat].pieces) {
      if (globalField(p.seat, p.progress) === field) hits.push(p);
    }
  }
  return hits;
}
