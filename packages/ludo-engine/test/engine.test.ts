import { describe, it, expect } from "vitest";
import {
  createInitialState,
  getLegalMoves,
  applyMove,
  checkWin,
  getRanking,
  getBestMove,
  advanceTurn,
  currentSeat,
  roll,
  verifyMatch,
  IN_BASE,
  GOAL_PROGRESS,
  HOME_ENTRY,
  type GameState,
  type MoveLogEntry,
  type Seat,
} from "../src/index.js";

const SEED = ("0x" + "ab".repeat(32)) as `0x${string}`;
const SEATS: Seat[] = [0, 1, 2, 3];

/** Mutate a piece's progress in place (test helper). */
function setP(s: GameState, seat: Seat, id: number, progress: number) {
  s.players[seat].pieces.find((p) => p.id === id)!.progress = progress;
}

// ── Dice ──────────────────────────────────────────────────────────────────

describe("dice", () => {
  it("is deterministic for a given (seed, turnIndex)", () => {
    expect(roll(SEED, 0)).toBe(roll(SEED, 0));
    expect(roll(SEED, 7)).toBe(roll(SEED, 7));
  });

  it("always returns 1..6", () => {
    for (let i = 0; i < 500; i++) {
      const r = roll(SEED, i);
      expect(r).toBeGreaterThanOrEqual(1);
      expect(r).toBeLessThanOrEqual(6);
    }
  });

  it("produces a roughly uniform distribution", () => {
    const counts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 6000; i++) counts[roll(SEED, i) - 1]++;
    for (const c of counts) expect(c).toBeGreaterThan(700); // ~1000 expected
  });
});

// ── Initial state ───────────────────────────────────────────────────────────

describe("initial state", () => {
  it("starts each seat with one active piece and three in base", () => {
    const s = createInitialState(SEED, SEATS);
    for (const seat of SEATS) {
      const ps = s.players[seat].pieces;
      expect(ps.filter((p) => p.progress === 0)).toHaveLength(1);
      expect(ps.filter((p) => p.progress === IN_BASE)).toHaveLength(3);
    }
    expect(currentSeat(s)).toBe(0);
    expect(s.turnIndex).toBe(0);
  });
});

// ── Leaving base ─────────────────────────────────────────────────────────────

describe("leaving base", () => {
  it("only allows leaving base on a 6", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 5); // free the start field
    expect(getLegalMoves(s, 3, 0).some((m) => m.leavesBase)).toBe(false);
    expect(getLegalMoves(s, 6, 0).some((m) => m.leavesBase)).toBe(true);
  });

  it("cannot leave base if the start field is occupied by an own piece", () => {
    const s = createInitialState(SEED, SEATS); // piece0 sits on start (progress 0)
    const moves = getLegalMoves(s, 6, 0);
    expect(moves.some((m) => m.leavesBase)).toBe(false);
    expect(moves).toHaveLength(1); // only piece0 can advance
    expect(moves[0].pieceId).toBe(0);
  });
});

// ── Captures ─────────────────────────────────────────────────────────────────

describe("captures", () => {
  it("sends an opponent back to base when landing on its field", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 5); // seat0 global field 5
    setP(s, 1, 0, 38); // seat1 global (10+38)%40 = 8
    const moves = getLegalMoves(s, 3, 0); // seat0 piece0 -> progress 8 -> global 8
    const cap = moves.find((m) => m.pieceId === 0)!;
    expect(cap.captures).toEqual([{ seat: 1, pieceId: 0 }]);
    const next = applyMove(s, cap);
    expect(next.players[1].pieces[0].progress).toBe(IN_BASE);
    expect(next.players[0].pieces[0].progress).toBe(8);
  });

  it("does not capture inside the home column", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 40);
    setP(s, 1, 0, 30); // even though some field overlaps, home is private
    const move = getLegalMoves(s, 2, 0).find((m) => m.pieceId === 0)!;
    expect(move.toProgress).toBe(42);
    expect(move.captures).toEqual([]);
  });
});

// ── Movement constraints ─────────────────────────────────────────────────────

describe("movement constraints", () => {
  it("requires an exact count to enter/stay in the home column (no overshoot)", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 41);
    const moves = getLegalMoves(s, 4, 0); // 41+4 = 45 > 43
    expect(moves.some((m) => m.pieceId === 0)).toBe(false);
  });

  it("allows exact entry onto the final goal square", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 41);
    const move = getLegalMoves(s, 2, 0).find((m) => m.pieceId === 0)!;
    expect(move.toProgress).toBe(GOAL_PROGRESS);
  });

  it("cannot land on an own piece", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 5);
    setP(s, 0, 1, 8);
    const moves = getLegalMoves(s, 3, 0);
    expect(moves.some((m) => m.pieceId === 0 && m.toProgress === 8)).toBe(false);
    expect(moves.some((m) => m.pieceId === 1)).toBe(true); // piece1 may still move
  });
});

// ── Win & ranking ────────────────────────────────────────────────────────────

describe("win & ranking", () => {
  it("detects a win when all four pieces are home", () => {
    const s = createInitialState(SEED, SEATS);
    [40, 41, 42, 43].forEach((pr, id) => setP(s, 0, id, pr));
    expect(checkWin(s)).toBe(0);
  });

  it("ranks by pieces home, then total progress", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 1, 0, 40);
    setP(s, 1, 1, 41); // seat1: 2 home
    setP(s, 2, 0, 40);
    setP(s, 2, 1, 20); // seat2: 1 home but high progress
    const r = getRanking(s);
    expect(r[0].seat).toBe(1);
    // seat2 (1 home) ranks above seats with 0 home
    expect(r.find((x) => x.seat === 2)!.rank).toBe(2);
  });
});

// ── Best move (timeout / bot) ────────────────────────────────────────────────

describe("best move", () => {
  it("returns null when no move exists", () => {
    expect(getBestMove(createInitialState(SEED, SEATS), [])).toBeNull();
  });

  it("returns the only move when exactly one exists", () => {
    const s = createInitialState(SEED, SEATS);
    const moves = getLegalMoves(s, 3, 0);
    expect(getBestMove(s, moves)).toBe(moves[0]);
  });

  it("prefers a capture over a plain advance", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 5); // -> global 5, +3 = global 8 (advance)
    setP(s, 0, 1, 30); // -> global 30
    setP(s, 1, 0, 38); // global 8 -> capturable by piece0 with roll 3
    const moves = getLegalMoves(s, 3, 0);
    const best = getBestMove(s, moves)!;
    expect(best.pieceId).toBe(0);
    expect(best.captures.length).toBe(1);
  });

  it("prefers finishing into the home column over advancing on the track", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 41); // +2 -> home goal
    setP(s, 0, 1, 5); // +2 -> plain advance
    const moves = getLegalMoves(s, 2, 0);
    const best = getBestMove(s, moves)!;
    expect(best.pieceId).toBe(0);
    expect(best.toProgress).toBeGreaterThanOrEqual(HOME_ENTRY);
  });

  it("is deterministic (same inputs -> same choice)", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 5);
    setP(s, 0, 1, 12);
    const moves = getLegalMoves(s, 4, 0);
    expect(getBestMove(s, moves)).toBe(getBestMove(s, moves));
  });
});

// ── Turn skip ────────────────────────────────────────────────────────────────

describe("turn handling", () => {
  it("yields no moves (skip) when a player cannot move", () => {
    const s = createInitialState(SEED, SEATS);
    setP(s, 0, 0, 43); // maxed out in home
    setP(s, 0, 1, IN_BASE);
    setP(s, 0, 2, IN_BASE);
    setP(s, 0, 3, IN_BASE);
    expect(getLegalMoves(s, 3, 0)).toHaveLength(0); // base needs 6, home piece can't overshoot
  });

  it("grants the same seat another roll on a 6", () => {
    const s = createInitialState(SEED, SEATS);
    expect(currentSeat(advanceTurn(s, 6))).toBe(0);
    expect(currentSeat(advanceTurn(s, 3))).toBe(1);
    expect(advanceTurn(s, 3).turnIndex).toBe(1);
  });
});

// ── Verifier (self-play full match) ──────────────────────────────────────────

/** Deterministic self-play producing a legitimate move log (all-bot match). */
function simulate(seed: `0x${string}`, seats: Seat[]) {
  let s = createInitialState(seed, seats);
  const log: MoveLogEntry[] = [];
  let guard = 0;
  while (s.winner === null && guard++ < 8000) {
    const seat = s.seats[s.currentSeatIndex];
    const r = roll(seed, s.turnIndex);
    const moves = getLegalMoves(s, r, seat);
    const move = getBestMove(s, moves);
    log.push({
      turnIndex: s.turnIndex,
      seat,
      roll: r,
      pieceId: move ? move.pieceId : null,
      toProgress: move ? move.toProgress : null,
      captures: move ? move.captures : [],
    });
    if (move) s = applyMove(s, move);
    if (s.winner !== null) break;
    s = advanceTurn(s, r);
  }
  return { state: s, log };
}

describe("verifier", () => {
  it("a self-played match finishes and verifies as valid", () => {
    const { state, log } = simulate(SEED, SEATS);
    expect(state.winner).not.toBeNull();
    const res = verifyMatch(SEED, SEATS, log);
    expect(res.valid).toBe(true);
    expect(res.winner).toBe(state.winner);
  });

  it("rejects a forged die", () => {
    const { log } = simulate(SEED, SEATS);
    const tampered = log.map((e, i) =>
      i === 2 ? { ...e, roll: (e.roll % 6) + 1 } : e,
    );
    expect(verifyMatch(SEED, SEATS, tampered).valid).toBe(false);
  });

  it("rejects an illegal piece choice", () => {
    const { log } = simulate(SEED, SEATS);
    const idx = log.findIndex((e) => e.pieceId !== null);
    const tampered = log.map((e, i) =>
      i === idx ? { ...e, pieceId: ((e.pieceId! + 1) % 4) } : e,
    );
    expect(verifyMatch(SEED, SEATS, tampered).valid).toBe(false);
  });

  it("rejects an illegitimate skip", () => {
    const { log } = simulate(SEED, SEATS);
    const idx = log.findIndex((e) => e.pieceId !== null);
    const tampered = log.map((e, i) =>
      i === idx ? { ...e, pieceId: null, toProgress: null, captures: [] } : e,
    );
    expect(verifyMatch(SEED, SEATS, tampered).valid).toBe(false);
  });
});
