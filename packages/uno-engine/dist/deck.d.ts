import { type CardCode } from "./types.js";
/**
 * Build a standard 108-card UNO deck:
 *   per colour (×4): one 0, two each of 1–9, two Skip, two Reverse, two Draw Two  (= 25)
 *   plus 4 Wild and 4 Wild Draw Four.
 * Total = 100 + 8 = 108.
 */
export declare function buildDeck(): CardCode[];
/** A deterministic 256-bit random word from (seed, counter) — mirrors the engine's dice approach. */
export declare function rngWord(seed: `0x${string}`, counter: number): bigint;
/**
 * Deterministic Fisher–Yates shuffle driven by the seeded RNG. Returns the next counter so the
 * caller can keep drawing/reshuffling deterministically across the match.
 */
export declare function shuffle(deck: CardCode[], seed: `0x${string}`, counter: number): number;
