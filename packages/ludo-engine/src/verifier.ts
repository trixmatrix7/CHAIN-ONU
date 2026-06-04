import {
  createInitialState,
  applyMove,
  getLegalMoves,
} from "./rules.js";
import { roll as deriveRoll } from "./dice.js";
import type { GameState, MoveLogEntry, Seat } from "./types.js";

export interface VerifyResult {
  valid: boolean;
  /** Final reconstructed state (best-effort even if invalid). */
  state: GameState;
  /** Reason for the first failure, if any. */
  error?: string;
  winner: Seat | null;
}

/**
 * Replays an entire match from the seed + move log and checks that every
 * single step is legitimate. This is the heart of provable fairness: anyone
 * can run this offline to confirm no die was forged and no illegal move was
 * played — without trusting the game server.
 */
export function verifyMatch(
  seed: `0x${string}`,
  seats: Seat[],
  log: MoveLogEntry[],
): VerifyResult {
  let state = createInitialState(seed, seats);

  for (let i = 0; i < log.length; i++) {
    const entry = log[i];

    // 1. correct turn counter
    if (entry.turnIndex !== state.turnIndex) {
      return fail(state, `turnIndex mismatch at log[${i}]: expected ${state.turnIndex}, got ${entry.turnIndex}`);
    }

    // 2. correct seat (turn order, incl. 6-grants-another-roll)
    if (entry.seat !== state.seats[state.currentSeatIndex]) {
      return fail(state, `seat mismatch at log[${i}]: expected ${state.seats[state.currentSeatIndex]}, got ${entry.seat}`);
    }

    // 3. die was not forged
    const expectedRoll = deriveRoll(seed, entry.turnIndex);
    if (entry.roll !== expectedRoll) {
      return fail(state, `forged die at log[${i}]: derived ${expectedRoll}, logged ${entry.roll}`);
    }

    const legal = getLegalMoves(state, expectedRoll, entry.seat);

    if (entry.pieceId === null) {
      // 4a. a skip is only legitimate when there truly was no legal move
      if (legal.length > 0) {
        return fail(state, `illegal skip at log[${i}]: ${legal.length} legal move(s) existed`);
      }
    } else {
      // 4b. the chosen move must be legal
      const move = legal.find((m) => m.pieceId === entry.pieceId);
      if (!move) {
        return fail(state, `illegal move at log[${i}]: piece ${entry.pieceId} not a legal choice`);
      }
      // 4c. logged outcome must match the engine's outcome
      if (move.toProgress !== entry.toProgress) {
        return fail(state, `outcome mismatch at log[${i}]: engine ${move.toProgress}, logged ${entry.toProgress}`);
      }
      state = applyMove(state, move);
      if (state.winner !== null) {
        // record the winning entry but allow trailing log to be checked as empty
        return { valid: i === log.length - 1, state, winner: state.winner, error: i === log.length - 1 ? undefined : "log continues after a win" };
      }
    }

    // advance turn (mirrors advanceTurn without re-cloning the whole state machine)
    state = {
      ...state,
      turnIndex: state.turnIndex + 1,
      currentSeatIndex:
        expectedRoll === 6
          ? state.currentSeatIndex
          : (state.currentSeatIndex + 1) % state.seats.length,
    };
  }

  return { valid: true, state, winner: state.winner };
}

function fail(state: GameState, error: string): VerifyResult {
  return { valid: false, state, error, winner: state.winner };
}
