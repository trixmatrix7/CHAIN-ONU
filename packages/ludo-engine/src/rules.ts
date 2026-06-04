import {
  GOAL_PROGRESS,
  HOME_ENTRY,
  IN_BASE,
  PIECES_PER_PLAYER,
  type GameState,
  type Move,
  type PlayerState,
  type RankEntry,
  type Seat,
} from "./types.js";
import { globalField, isHome, isInBase, isOnTrack, opponentsOnField } from "./board.js";

// ── Construction ───────────────────────────────────────────────────────────

/**
 * Fresh match state. Per the fast-paced ruleset, every seat starts with ONE
 * piece already active on its start field (progress 0); the other three sit
 * in base.
 */
export function createInitialState(
  seed: `0x${string}`,
  seats: Seat[],
): GameState {
  const players = {} as Record<Seat, PlayerState>;
  for (const seat of seats) {
    players[seat] = {
      seat,
      pieces: Array.from({ length: PIECES_PER_PLAYER }, (_, id) => ({
        id,
        seat,
        progress: id === 0 ? 0 : IN_BASE, // piece 0 active, rest in base
      })),
    };
  }
  return {
    players,
    seats: [...seats],
    currentSeatIndex: 0,
    turnIndex: 0,
    seed,
    winner: null,
    moveLog: [],
  };
}

export function currentSeat(state: GameState): Seat {
  return state.seats[state.currentSeatIndex];
}

// ── Captures ────────────────────────────────────────────────────────────────

/**
 * Opponent pieces sent home if `seat` lands on `toProgress`.
 * Captures only happen on the shared circuit — home columns are private.
 */
function resolveCaptures(state: GameState, seat: Seat, toProgress: number) {
  if (!isOnTrack(toProgress)) return [];
  const field = globalField(seat, toProgress)!;
  return opponentsOnField(state, seat, field).map((p) => ({
    seat: p.seat,
    pieceId: p.id,
  }));
}

// ── Legal moves ──────────────────────────────────────────────────────────────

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
export function getLegalMoves(state: GameState, roll: number, seat: Seat): Move[] {
  const pieces = state.players[seat].pieces;
  const ownProgress = new Set(
    pieces.filter((p) => !isInBase(p.progress)).map((p) => p.progress),
  );
  const moves: Move[] = [];

  for (const piece of pieces) {
    // Leaving base
    if (isInBase(piece.progress)) {
      if (roll === 6 && !ownProgress.has(0)) {
        moves.push({
          seat,
          pieceId: piece.id,
          fromProgress: IN_BASE,
          toProgress: 0,
          leavesBase: true,
          captures: resolveCaptures(state, seat, 0),
        });
      }
      continue;
    }

    // Moving a piece already on the board
    const target = piece.progress + roll;
    if (target > GOAL_PROGRESS) continue; // would overshoot the goal
    if (ownProgress.has(target)) continue; // cannot land on own piece

    moves.push({
      seat,
      pieceId: piece.id,
      fromProgress: piece.progress,
      toProgress: target,
      leavesBase: false,
      captures: resolveCaptures(state, seat, target),
    });
  }

  return moves;
}

// ── Apply ────────────────────────────────────────────────────────────────────

/** Deep-clone just enough of the state to mutate safely. */
function cloneState(state: GameState): GameState {
  const players = {} as Record<Seat, PlayerState>;
  for (const seat of state.seats) {
    players[seat] = {
      seat,
      pieces: state.players[seat].pieces.map((p) => ({ ...p })),
    };
  }
  return { ...state, players, seats: [...state.seats], moveLog: [...state.moveLog] };
}

/**
 * Apply a move, returning a NEW state. Does not advance the turn — turn order
 * (incl. the 6-grants-another-roll rule) is the caller's job (see advanceTurn).
 */
export function applyMove(state: GameState, move: Move): GameState {
  const next = cloneState(state);
  const mover = next.players[move.seat].pieces.find((p) => p.id === move.pieceId)!;
  mover.progress = move.toProgress;

  for (const cap of move.captures) {
    const victim = next.players[cap.seat].pieces.find((p) => p.id === cap.pieceId)!;
    victim.progress = IN_BASE;
  }

  next.winner = checkWin(next);
  return next;
}

// ── Win & ranking ──────────────────────────────────────────────────────────

/** A seat wins once all of its pieces sit in the home column. */
export function checkWin(state: GameState): Seat | null {
  for (const seat of state.seats) {
    if (state.players[seat].pieces.every((p) => isHome(p.progress))) return seat;
  }
  return null;
}

function piecesHome(state: GameState, seat: Seat): number {
  return state.players[seat].pieces.filter((p) => isHome(p.progress)).length;
}

function totalProgress(state: GameState, seat: Seat): number {
  return state.players[seat].pieces.reduce(
    (sum, p) => sum + Math.max(p.progress, 0),
    0,
  );
}

/** Live ranking, best first. Tiebreak by total forward progress. */
export function getRanking(state: GameState): RankEntry[] {
  const rows = state.seats.map((seat) => ({
    seat,
    piecesHome: piecesHome(state, seat),
    totalProgress: totalProgress(state, seat),
    rank: 0,
  }));
  rows.sort(
    (a, b) =>
      b.piecesHome - a.piecesHome ||
      b.totalProgress - a.totalProgress ||
      a.seat - b.seat, // deterministic final tiebreak
  );
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

// ── Best move (timeout / AFK bot) ────────────────────────────────────────────

/**
 * Deterministic "best available move" used when the 8s timer expires or a bot
 * takes over. Priority (per the design doc):
 *   1. capture an opponent (prefer the most advanced victim)
 *   2. move a piece into / further inside the home column (prefer finishing)
 *   3. bring a piece out of base
 *   4. advance the furthest-along piece
 * Final tiebreaks keep it fully reproducible for verification.
 */
export function getBestMove(state: GameState, moves: Move[]): Move | null {
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const victimProgress = (m: Move) =>
    Math.max(
      0,
      ...m.captures.map((c) => {
        const v = state.players[c.seat].pieces.find((p) => p.id === c.pieceId)!;
        return v.progress;
      }),
    );

  const score = (m: Move): [number, number, number, number] => {
    const tier = m.captures.length > 0
      ? 4
      : m.toProgress >= HOME_ENTRY
        ? 3
        : m.leavesBase
          ? 2
          : 1;
    // higher tier first; within tier use a relevant secondary key
    const secondary = m.captures.length > 0 ? victimProgress(m) : m.toProgress;
    // tiebreak: lower pieceId, then lower target (negated because we sort desc)
    return [tier, secondary, -m.pieceId, -m.toProgress];
  };

  return [...moves].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    for (let i = 0; i < sa.length; i++) {
      if (sb[i] !== sa[i]) return sb[i] - sa[i];
    }
    return 0;
  })[0];
}

// ── Turn advancement ─────────────────────────────────────────────────────────

/**
 * Advance to the next roll. Rolling a 6 grants the SAME seat another roll
 * (classic rule; no three-6 penalty). turnIndex always increments by one per
 * roll, so dice stay deterministic. Returns a NEW state.
 */
export function advanceTurn(state: GameState, lastRoll: number): GameState {
  const next = cloneState(state);
  next.turnIndex = state.turnIndex + 1;
  if (lastRoll !== 6) {
    next.currentSeatIndex = (state.currentSeatIndex + 1) % state.seats.length;
  }
  return next;
}
