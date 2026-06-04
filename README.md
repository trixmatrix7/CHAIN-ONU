# Chain PvP — Ludo ("Mensch ärgere dich nicht")

On-chain, winner-take-all Ludo for the Chain.wtf PvP platform. 2–4 players, fixed buy-in, the pot
goes to the first player home. Built to the `@chain/pvp-sdk` model: the game is a sandboxed **iframe
guest**, the rules run **on-chain** as `IPvpGameV1`, and the Chain host owns wallet / lobby / payout.

## Read this first
- `docs/chain-ludo-architecture-v2.md` — full architecture + phase plan (the on-chain model).

## Repo layout
```
packages/ludo-engine/   TypeScript rules engine — client mirror + reference for the contract (tested)
contracts/              LudoGame.sol (IPvpGameV1) — the on-chain authority + Foundry tests
assets/                 selected Kenney art (CC0): pawns (red/yellow/green/blue), white+border dice
docs/                   design docs
apps/game-client/       React + PixiJS iframe guest — playable locally vs bots (MockHost)
```

## Status
- ✅ `ludo-engine` — rules, dice, verifier, 24 passing tests
- ✅ `LudoGame.sol` — implements `IPvpGameV1`, compiles on solc 0.8.30, Foundry test suite
- ✅ assets selected (pawns + dice)
- ✅ `apps/game-client` — PixiJS board + React HUD + guest bridge; **playable locally vs bots** (MockHost), builds clean
- ⬜ deploy + wire into `PvpGameFacet` on Base; replace vendored sdk/UI with installed `@chain/*`

## Test it
```bash
# rules engine
cd packages/ludo-engine && npm install && npm test

# contract
cd contracts && forge install foundry-rs/forge-std --no-commit && forge test -vvv
#   (or a build-only check without Foundry:  npm install && node compile.cjs)
```

## Using with Cursor
Open this folder in Cursor (`File → Open Folder`). The design doc in `docs/` + this README give
Cursor's assistant full project context. No special setup — it's a standard pnpm-workspace +
Foundry repo. Optionally `git init` and push to GitHub, then clone in Cursor.

## Key rules (locked)
Classic MÄDN + fast-paced: one piece starts active, leave base only on a 6 (start must be free),
no landing on own pieces, exact count into the 4-square home column, capture sends opponents to base,
no safe squares, a 6 grants another roll (no three-6 penalty). Timeout/AFK → best move via the
permissionless `SKIP` (player not forfeited). Winner-take-all.
