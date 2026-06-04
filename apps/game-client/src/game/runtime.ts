// Mirrors LudoGame.sol's lifecycle (onLobbyStart / onRandomness / onPlayerAction) in TS, reusing
// the tested @engine rule primitives. Used by the mock host so the whole client runs locally.
// Offset parity with the contract: 2 players sit opposite (seats 0 & 2), 3/4 sequential — achieved
// by mapping actor -> engine seat so the engine's fixed seat*10 offsets equal the contract's.
import {
  createInitialState,
  getLegalMoves,
  applyMove,
  checkWin,
  getBestMove,
  advanceTurn,
  type GameState,
  type Seat,
} from "@engine";
import {
  STAGE_AWAIT_MOVE,
  STAGE_ROLLING,
  type LudoState,
} from "./codec";

const SEED = ("0x" + "cc".repeat(32)) as `0x${string}`;
const TURN_MS = 8000;

export function seatForActor(numPlayers: number, actor: number): Seat {
  if (numPlayers === 2) return (actor === 0 ? 0 : 2) as Seat;
  return actor as Seat;
}
function actorSeats(n: number): Seat[] {
  return Array.from({ length: n }, (_, a) => seatForActor(n, a));
}

export interface MockMatch {
  numPlayers: number;
  es: GameState;
  stage: number;
  pendingRoll: number;
  lastRoll: number;
  deadline: number; // ms epoch (client soft timer)
  turnMs: number; // configured round length (ms a player has to move)
  winnerActor: number | null;
}

const seatToActor = (m: MockMatch, seat: Seat) => m.es.seats.indexOf(seat);
const currentSeat = (m: MockMatch) => m.es.seats[m.es.currentSeatIndex];
export const currentActor = (m: MockMatch) => m.es.currentSeatIndex;

export function startMatch(numPlayers: number, turnMs: number = TURN_MS): MockMatch {
  return {
    numPlayers,
    es: createInitialState(SEED, actorSeats(numPlayers)),
    stage: STAGE_ROLLING,
    pendingRoll: 0,
    lastRoll: 0,
    deadline: 0,
    turnMs,
    winnerActor: null,
  };
}

function rollDie(): number {
  return 1 + Math.floor(Math.random() * 6);
}

/** Simulate the facet's randomness step: roll, then auto-resolve 0/1-move turns. */
export function rollAndResolve(m: MockMatch): { needsPlayer: boolean } {
  const die = rollDie();
  m.lastRoll = die;
  const seat = currentSeat(m);
  const moves = getLegalMoves(m.es, die, seat);

  if (moves.length === 0) {
    m.es = advanceTurn(m.es, die);
    return { needsPlayer: false };
  }
  if (moves.length === 1) {
    m.es = applyMove(m.es, moves[0]);
    const w = checkWin(m.es);
    if (w !== null) m.winnerActor = seatToActor(m, w);
    else m.es = advanceTurn(m.es, die);
    return { needsPlayer: false };
  }
  m.stage = STAGE_AWAIT_MOVE;
  m.pendingRoll = die;
  m.deadline = Date.now() + TURN_MS;
  return { needsPlayer: true };
}

function resolveChosen(m: MockMatch, pieceId: number) {
  const seat = currentSeat(m);
  const moves = getLegalMoves(m.es, m.pendingRoll, seat);
  const mv = moves.find((x) => x.pieceId === pieceId) ?? getBestMove(m.es, moves)!;
  const die = m.pendingRoll;
  m.es = applyMove(m.es, mv);
  const w = checkWin(m.es);
  if (w !== null) m.winnerActor = seatToActor(m, w);
  else m.es = advanceTurn(m.es, die);
  m.stage = STAGE_ROLLING;
  m.pendingRoll = 0;
}

export function playerMove(m: MockMatch, pieceId: number) {
  if (m.stage !== STAGE_AWAIT_MOVE) return;
  resolveChosen(m, pieceId);
}

/** Roll for the current actor WITHOUT resolving — sets lastRoll, returns the legal moves so the
 * caller (mock host) can reveal the number first, then resolve after a beat. */
export function rollCurrent(m: MockMatch): { die: number; moves: ReturnType<typeof getLegalMoves> } {
  const die = rollDie();
  m.lastRoll = die;
  const seat = currentSeat(m);
  return { die, moves: getLegalMoves(m.es, die, seat) };
}

/** Enter the "choose a move" stage for an already-rolled die. */
export function beginAwaitMove(m: MockMatch, die: number) {
  m.stage = STAGE_AWAIT_MOVE;
  m.pendingRoll = die;
  m.deadline = Date.now() + m.turnMs;
}

/** No legal move: hand the turn on (6 keeps the turn, per the engine). */
export function passTurn(m: MockMatch, die: number) {
  m.es = advanceTurn(m.es, die);
  m.stage = STAGE_ROLLING;
  m.pendingRoll = 0;
}

/** Clear the shown roll (die hidden / "about to roll" state). */
export function clearRoll(m: MockMatch) {
  m.lastRoll = 0;
}

/** Best move for the current actor (timeout / bot / skip). */
export function bestPieceForCurrent(m: MockMatch): number | null {
  const seat = currentSeat(m);
  const moves = getLegalMoves(m.es, m.pendingRoll, seat);
  const mv = getBestMove(m.es, moves);
  return mv ? mv.pieceId : null;
}

/** pieceIds the current actor may legally move (for click highlighting). */
export function legalPiecesForCurrent(m: MockMatch): number[] {
  const seat = currentSeat(m);
  return getLegalMoves(m.es, m.pendingRoll, seat).map((x) => x.pieceId);
}

/** Project the engine state into the contract's actor-indexed LudoState. */
export function toLudoState(m: MockMatch): LudoState {
  const progress = new Array(16).fill(-1);
  for (let a = 0; a < m.numPlayers; a++) {
    const seat = m.es.seats[a];
    const pieces = m.es.players[seat].pieces;
    for (let i = 0; i < 4; i++) progress[a * 4 + i] = pieces[i].progress;
  }
  return {
    numPlayers: m.numPlayers,
    currentActor: m.es.currentSeatIndex,
    pendingRoll: m.pendingRoll,
    lastRoll: m.lastRoll,
    stage: m.stage,
    deadline: BigInt(Math.floor(m.deadline / 1000)),
    progress,
  };
}
