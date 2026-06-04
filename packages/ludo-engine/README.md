# @chain-ludo/engine

Pure, deterministic rules engine for Chain PvP Ludo ("Mensch ärgere dich nicht").
**No external state, no randomness, no I/O.** Used by the game server (authoritative),
the client (optimistic prediction) and the offline verifier — one source of truth.

## Model

A piece's `progress` is measured from its **own** start field:

| progress | meaning |
|---|---|
| `-1` (`IN_BASE`) | in base, not yet on the board |
| `0..39` | on the shared 40-field circuit (relative to own start) |
| `40..43` | private home column (4 goal squares) |

- Seats start at circuit offsets `0 / 10 / 20 / 30`.
- Global circuit field of a piece = `(START_OFFSET[seat] + progress) % 40`.
- A seat **wins** when all four pieces have `progress >= 40`.

## Ruleset (classic MÄDN + fast-paced)

- Each seat starts with **one piece active** on its start field; the other three in base.
- Leave base **only on a 6**, onto the start field — blocked if an own piece sits there.
- Never land on an own piece. Jumping is allowed (no blockades).
- Home column requires an **exact count** (no overshoot).
- Landing on an opponent on the circuit **captures** it (→ back to base). No safe squares.
- A **6 grants another roll** (no three-6 penalty).

> Defaults pending confirmation: reconnect returns control from the bot; no three-6 penalty;
> no safe square on the start field.

## Provable fairness

Every die is derived from a single per-match seed:

```ts
roll(seed, turnIndex) = (uint256(keccak256(abi.encode(seed, turnIndex))) % 6) + 1
```

The on-chain contract must use `abi.encode` (not `encodePacked`) so server, client and
contract agree bit-for-bit. With `seed` + the move log, **anyone** can replay the whole
match offline via `verifyMatch()` and confirm no die was forged and no move was illegal —
without trusting the server.

## API

```ts
import {
  createInitialState, getLegalMoves, applyMove, checkWin,
  getRanking, getBestMove, advanceTurn, roll, verifyMatch,
} from "@chain-ludo/engine";

let state = createInitialState(seed, [0, 1, 2, 3]);
const r = roll(seed, state.turnIndex);          // auto-roll
const moves = getLegalMoves(state, r, seat);    // what the player may do
const move = chosen ?? getBestMove(state, moves); // timeout / bot fallback
if (move) state = applyMove(state, move);        // -> new state (+ captures, win)
state = advanceTurn(state, r);                   // 6 = same seat again
```

`getLegalMoves` returning `[]` means the turn is skipped. `getBestMove` is fully
deterministic (used for the 8s timeout and AFK bots).

## Test

```
npm install
npm test       # 24 tests: every rule + the whole eventualities matrix
```

Covers dice determinism/distribution, base entry, captures (and home-column immunity),
exact home entry, own-piece blocking, win detection, ranking tiebreaks, best-move priority,
skips, and full self-played-match verification (incl. detection of forged dice, illegal
moves and illegitimate skips).
