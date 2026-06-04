# contracts — `LudoGame.sol`

The on-chain authority for Chain PvP Ludo. Implements `IPvpGameV1` from `@chain/pvp-sdk`
(vendored in `src/IPvpGameV1.sol`). The contract is the single source of truth for the rules;
the iframe only renders `gameState` and submits actions.

## What it does

- 2–4 players, winner-take-all (`PayoutSplit` = `[10000, 0, …]`).
- Per-roll randomness via the facet (`onRandomness` derives the die from `bytes32`).
- Auto-resolves turns with 0 or 1 legal move (no player tx); stops at `WAITING_PLAYER_ACTION`
  only when the actor has ≥2 choices.
- Turn order + a per-turn `deadline` live in `gameState`. A permissionless `SKIP` action (any
  caller, after the deadline) plays the actor's **best move** — the laggard is not forfeited.
- `actionData = abi.encode(uint8 kind, uint8 pieceId)` — kind `0`=MOVE, `1`=SKIP.

## Test (Foundry)

```bash
# one-time: install Foundry (https://book.getfoundry.sh/getting-started/installation)
curl -L https://foundry.paradigm.xyz | bash && foundryup

cd contracts
forge install foundry-rs/forge-std --no-commit   # test dependency
forge test -vvv
```

`test/LudoGame.t.sol` includes a **facet simulator** that drives a full bot match to resolution
for 2/3/4 players (asserting a valid winner-take-all split), plus unit tests mirroring the engine
matrix: base entry on 6, start-field blocking, captures, no-overshoot, no-own-landing, win/payout,
wrong-turn revert, skip-before/after-deadline, and the 6-grants-extra-turn rule.

## Compile only (no Foundry)

The production sources compile clean with solc 0.8.30 (verified). The `compile.cjs` helper
(uses the npm `solc` package) compiles `src/` without Foundry if you just want a build check:

```bash
npm install && node compile.cjs
```

## Parity with the off-chain engine

`packages/ludo-engine` (TypeScript) mirrors these exact rules and is the client-side renderer's
source of legal moves + best move. `deriveDie` here and `dieFromRandomness` there are kept
bit-for-bit identical. The contract is authoritative; the engine must never disagree with it.

## Still TODO before mainnet

- Wire into the deployed `PvpGameFacet` (whitelist game + stake token) on Base.
- `game.manifest.json` (maxPlayers 4, minPlayers 2, autoStartWhenFull, full-iframe) — served at the
  game origin.
- Confirm `TIME_BANK` (on-chain backstop) vs the 8s client soft-timer with the team.
