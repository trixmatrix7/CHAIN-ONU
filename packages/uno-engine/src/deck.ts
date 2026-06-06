import { keccak256, encodeAbiParameters } from "viem";
import { makeCard, SKIP, REVERSE, DRAW_TWO, type CardCode } from "./types.js";

/**
 * Build a standard 108-card UNO deck:
 *   per colour (×4): one 0, two each of 1–9, two Skip, two Reverse, two Draw Two  (= 25)
 *   plus 4 Wild and 4 Wild Draw Four.
 * Total = 100 + 8 = 108.
 */
export function buildDeck(): CardCode[] {
  const deck: CardCode[] = [];
  for (let c = 0; c < 4; c++) {
    deck.push(makeCard(c, 0));
    for (let k = 1; k <= 9; k++) {
      deck.push(makeCard(c, k));
      deck.push(makeCard(c, k));
    }
    for (const a of [SKIP, REVERSE, DRAW_TWO]) {
      deck.push(makeCard(c, a));
      deck.push(makeCard(c, a));
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push(64); // Wild
    deck.push(65); // Wild Draw Four
  }
  return deck;
}

/** A deterministic 256-bit random word from (seed, counter) — mirrors the engine's dice approach. */
export function rngWord(seed: `0x${string}`, counter: number): bigint {
  const encoded = encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }],
    [seed, BigInt(counter)],
  );
  return BigInt(keccak256(encoded));
}

/**
 * Deterministic Fisher–Yates shuffle driven by the seeded RNG. Returns the next counter so the
 * caller can keep drawing/reshuffling deterministically across the match.
 */
export function shuffle(deck: CardCode[], seed: `0x${string}`, counter: number): number {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Number(rngWord(seed, counter++) % BigInt(i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return counter;
}
