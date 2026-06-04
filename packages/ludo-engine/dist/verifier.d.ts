import type { GameState, MoveLogEntry, Seat } from "./types.js";
export interface VerifyResult {
    valid: boolean;
    /** Final reconstructed state (best-effort even if invalid). */
    state: GameState;
    /** Reason for the first failure, if any. */
    error?: string;
    winner: Seat | null;
}
/**
 * Replays an entire match from the seed + move log and checks that every
 * single step is legitimate. This is the heart of provable fairness: anyone
 * can run this offline to confirm no die was forged and no illegal move was
 * played — without trusting the game server.
 */
export declare function verifyMatch(seed: `0x${string}`, seats: Seat[], log: MoveLogEntry[]): VerifyResult;
