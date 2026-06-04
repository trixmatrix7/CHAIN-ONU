import { type GameState, type Piece, type Seat } from "./types.js";
/**
 * Map a piece's own-relative progress to a global circuit field (0..39).
 * Returns null when the piece is in base or in its private home column
 * (those positions never collide across players).
 */
export declare function globalField(seat: Seat, progress: number): number | null;
/** Is this piece currently standing on the shared circuit? */
export declare function isOnTrack(progress: number): boolean;
/** Is this piece in its home column (a "home" piece)? */
export declare function isHome(progress: number): boolean;
/** Is this piece still in base? */
export declare function isInBase(progress: number): boolean;
/** Flatten all pieces of every seat into a single list. */
export declare function allPieces(state: GameState): Piece[];
/** Opponent pieces that physically occupy a given global circuit field. */
export declare function opponentsOnField(state: GameState, movingSeat: Seat, field: number): Piece[];
