// Simple, decent UNO bot. Heuristic only — no lookahead. Used by the local mock host so empty
// seats play a believable game vs the human.
import {
  cardColor,
  cardKind,
  isWild,
  WILD_FOUR,
  SKIP,
  REVERSE,
  DRAW_TWO,
  type Action,
  type CardCode,
  type Color,
  type UnoState,
} from "./types.js";
import { legalPlays, pickColor } from "./rules.js";

const isAction = (c: CardCode) => {
  const k = cardKind(c);
  return k === SKIP || k === REVERSE || k === DRAW_TWO;
};

/** Score a candidate play — higher is better. Shed value, disrupt opponents, hoard wilds. */
function scorePlay(s: UnoState, hand: CardCode[], i: number): number {
  const c = hand[i];
  const k = cardKind(c);
  if (k === WILD_FOUR) return 5; // strong but precious — use late
  if (isWild(c)) return 1; // plain wild — keep as an escape hatch
  if (isAction(c)) return 40 + (k === DRAW_TWO ? 6 : k === SKIP ? 4 : 2); // disrupt; +2 best
  // number card: prefer shedding higher numbers, and colours we hold a lot of (keeps options open)
  const colorCount = hand.filter((x) => !isWild(x) && cardColor(x) === cardColor(c)).length;
  return 20 + k + colorCount;
}

/** Decide the bot's action for the current player. */
export function botAction(s: UnoState, player: number): Action {
  const hand = s.hands[player];
  const plays = legalPlays(s, player);

  if (s.drawnThisTurn) {
    // Just drew: play the drawn card if allowed, otherwise pass.
    return plays.length > 0 ? { type: "play", index: plays[0], color: chooseColor(hand, plays[0]) } : { type: "pass" };
  }

  if (plays.length === 0) return { type: "draw" };

  let best = plays[0];
  let bestScore = -Infinity;
  for (const i of plays) {
    const sc = scorePlay(s, hand, i);
    if (sc > bestScore) {
      bestScore = sc;
      best = i;
    }
  }
  return { type: "play", index: best, color: chooseColor(hand, best) };
}

/** For a wild, pick the colour the bot holds most of (after removing the played card). */
function chooseColor(hand: CardCode[], playedIndex: number): Color {
  const remaining = hand.filter((_, i) => i !== playedIndex);
  return pickColor(remaining);
}
