import { keccak256, encodeAbiParameters } from "viem";

/**
 * Die face from a per-roll randomness word delivered by the PvP facet.
 *
 * Mirrors LudoGame.sol `deriveDie` EXACTLY:
 *   die = uint8(uint256(randomness) % 6) + 1
 *
 * On-chain, the contract is authoritative for the roll; the client calls this
 * only to render the same face the contract derived. Keep bit-for-bit in sync.
 */
export function dieFromRandomness(randomness: `0x${string}`): number {
  return Number(BigInt(randomness) % 6n) + 1; // 1..6
}

/**
 * Legacy seed-based roll — kept for the engine's self-play tests, which need a
 * deterministic die *source* to exercise the rules. NOT used in production:
 * production dice come from the facet via {@link dieFromRandomness}.
 */
export function roll(seed: `0x${string}`, turnIndex: number): number {
  const encoded = encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }],
    [seed, BigInt(turnIndex)],
  );
  const hash = keccak256(encoded);
  return Number(BigInt(hash) % 6n) + 1; // 1..6
}
