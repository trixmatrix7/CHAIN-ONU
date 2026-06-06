// Faithful mirror of the engine/contract play legality, used to highlight which of YOUR cards are
// tappable on your turn. Keep in lockstep with uno-engine `canPlayCard` / `legalPlays`.
import { STAGE_DRAWN, type UnoWire } from "./codec";

const isWild = (code: number) => code >= 64;
const cardColor = (code: number) => (isWild(code) ? 4 : code >> 4);
const cardKind = (code: number) => (isWild(code) ? (code === 64 ? 13 : 14) : code & 15);
const DRAW_TWO = 12;
const WILD_FOUR = 14;
const isDrawCard = (code: number) => {
  const k = cardKind(code);
  return k === DRAW_TWO || k === WILD_FOUR;
};

/** Whether a card is playable on the current top (with NO draw-stack pending). Wild + Wild Draw Four
 *  are ALWAYS playable (house rule — +4 is unrestricted). */
export function canPlayCard(s: UnoWire, card: number): boolean {
  if (isWild(card)) return true;
  return cardColor(card) === s.activeColor || cardKind(card) === cardKind(s.topCard);
}

/** Indices in YOUR hand that are legally playable right now. */
export function legalPlayIndices(s: UnoWire, yourActor: number, hand: number[]): number[] {
  if (s.winner !== -1 || s.currentPlayer !== yourActor) return [];
  // Under a draw-stack you may only counter with a +2/+4 (or absorb by drawing).
  if (s.pendingDraw > 0) {
    const out: number[] = [];
    for (let i = 0; i < hand.length; i++) if (isDrawCard(hand[i])) out.push(i);
    return out;
  }
  if (s.stage === STAGE_DRAWN) {
    const i = hand.length - 1;
    return i >= 0 && canPlayCard(s, hand[i]) ? [i] : [];
  }
  const out: number[] = [];
  for (let i = 0; i < hand.length; i++) if (canPlayCard(s, hand[i])) out.push(i);
  return out;
}

export function isYourTurn(s: UnoWire, yourActor: number): boolean {
  return s.winner === -1 && s.currentPlayer === yourActor;
}

export { isWild, cardColor, cardKind };
