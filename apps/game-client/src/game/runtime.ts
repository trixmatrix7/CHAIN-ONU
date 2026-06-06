// Mirrors a future UnoGame.sol lifecycle (deal / play / draw / pass) in TS, reusing the tested
// @uno-engine rule primitives. Used by the mock host so the whole client runs locally vs bots.
import {
  createGame,
  applyAction,
  legalPlays,
  botAction,
  penalizeNoCall,
  cardColor,
  type UnoState,
  type Action,
} from "@uno-engine";
import { STAGE_AWAIT, STAGE_DRAWN, type UnoWire } from "./codec";

const SEED = ("0x" + "cd".repeat(32)) as `0x${string}`;
const TURN_MS = 30_000;

export interface MockMatch {
  numPlayers: number;
  es: UnoState;
  deadline: number; // ms epoch (client soft timer)
  turnMs: number; // configured per-turn time limit
  winnerActor: number | null;
  calledOnu: boolean; // whether YOU (seat 0) have called "ONU" for your current 1-card window
}

export function startMatch(numPlayers: number, turnMs: number = TURN_MS, seed: `0x${string}` = SEED): MockMatch {
  const es = createGame(seed, numPlayers);
  return {
    numPlayers,
    es,
    deadline: Date.now() + turnMs,
    turnMs,
    winnerActor: null,
    calledOnu: false,
  };
}

/** Apply an action for the given player; refresh winner + deadline. */
export function step(m: MockMatch, player: number, action: Action) {
  m.es = applyAction(m.es, player, action);
  if (m.es.winner !== null) m.winnerActor = m.es.winner;
  m.deadline = Date.now() + m.turnMs;
}

/** The bot's chosen action for the current player. */
export function botFor(m: MockMatch): Action {
  return botAction(m.es, m.es.currentPlayer);
}

/** Void a would-be win because the player forgot to call ONU: +2 cards, pass the turn on. */
export function applyOnuPenalty(m: MockMatch, player: number) {
  m.es = penalizeNoCall(m.es, player);
  m.winnerActor = null;
  m.calledOnu = false;
  m.deadline = Date.now() + m.turnMs;
}

/** Legal hand indices for the current player (used to validate / fall back). */
export function legalForCurrent(m: MockMatch): number[] {
  return legalPlays(m.es, m.es.currentPlayer);
}

/** Whatever vary a stuck player can do: best play, else draw. Used for the human's turn timeout. */
export function timeoutActionForCurrent(m: MockMatch): Action {
  return botAction(m.es, m.es.currentPlayer);
}

/** Project the live engine state into the contract's wire view (includes hands for the mock). */
export function toWire(m: MockMatch): UnoWire {
  const s = m.es;
  return {
    numPlayers: m.numPlayers,
    currentPlayer: s.currentPlayer,
    direction: s.direction === 1 ? 0 : 1,
    activeColor: s.activeColor,
    topCard: s.discard[s.discard.length - 1],
    stage: s.drawnThisTurn ? STAGE_DRAWN : STAGE_AWAIT,
    drawCount: s.drawPile.length,
    discardCount: s.discard.length,
    pendingDraw: s.pendingDraw,
    lastSkipped: s.lastSkipped,
    winner: s.winner ?? -1,
    onuCalled: m.calledOnu ? 1 : 0,
    deadline: BigInt(Math.floor(m.deadline / 1000)),
    hands: s.hands.map((h) => [...h]),
  };
}

export { cardColor };
