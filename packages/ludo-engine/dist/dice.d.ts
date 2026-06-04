/**
 * Die face from a per-roll randomness word delivered by the PvP facet.
 *
 * Mirrors LudoGame.sol `deriveDie` EXACTLY:
 *   die = uint8(uint256(randomness) % 6) + 1
 *
 * On-chain, the contract is authoritative for the roll; the client calls this
 * only to render the same face the contract derived. Keep bit-for-bit in sync.
 */
export declare function dieFromRandomness(randomness: `0x${string}`): number;
/**
 * Legacy seed-based roll — kept for the engine's self-play tests, which need a
 * deterministic die *source* to exercise the rules. NOT used in production:
 * production dice come from the facet via {@link dieFromRandomness}.
 */
export declare function roll(seed: `0x${string}`, turnIndex: number): number;
