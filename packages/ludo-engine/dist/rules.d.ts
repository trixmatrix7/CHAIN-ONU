import { type GameState, type Move, type RankEntry, type Seat } from "./types.js";
/**
 * Fresh match state. Per the fast-paced ruleset, every seat starts with ONE
 * piece already active on its start field (progress 0); the other three sit
 * in base.
 */
export declare function createInitialState(seed: `0x${string}`, seats: Seat[]): GameState;
export declare function currentSeat(state: GameState): Seat;
/**
 * All legal moves for `seat` given `roll`.
 * Rules (classic Mensch ärgere dich nicht, no blockades, no safe squares):
 *  - a base piece may only leave on a 6, landing on the start field (progress 0)
 *  - the start field must not already hold an own piece
 *  - a piece may never land on an own piece (track or home column)
 *  - jumping over pieces is allowed (no barriers)
 *  - entering / moving inside the home column requires an exact count (no overshoot)
 *  - landing on an opponent on the circuit captures it
 */
export declare function getLegalMoves(state: GameState, roll: number, seat: Seat): Move[];
/**
 * Apply a move, returning a NEW state. Does not advance the turn — turn order
 * (incl. the 6-grants-another-roll rule) is the caller's job (see advanceTurn).
 */
export declare function applyMove(state: GameState, move: Move): GameState;
/** A seat wins once all of its pieces sit in the home column. */
export declare function checkWin(state: GameState): Seat | null;
/** Live ranking, best first. Tiebreak by total forward progress. */
export declare function getRanking(state: GameState): RankEntry[];
/**
 * Deterministic "best available move" used when the 8s timer expires or a bot
 * takes over. Priority (per the design doc):
 *   1. capture an opponent (prefer the most advanced victim)
 *   2. move a piece into / further inside the home column (prefer finishing)
 *   3. bring a piece out of base
 *   4. advance the furthest-along piece
 * Final tiebreaks keep it fully reproducible for verification.
 */
export declare function getBestMove(state: GameState, moves: Move[]): Move | null;
/**
 * Advance to the next roll. Rolling a 6 grants the SAME seat another roll
 * (classic rule; no three-6 penalty). turnIndex always increments by one per
 * roll, so dice stay deterministic. Returns a NEW state.
 */
export declare function advanceTurn(state: GameState, lastRoll: number): GameState;
