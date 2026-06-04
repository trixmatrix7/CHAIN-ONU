import { STAGE_AWAIT_MOVE, type LudoState } from "./codec";

// Faithful mirror of LudoGame.sol `_pieceTarget` legality (own-relative; capture/offset not needed
// to decide legality). Used only to highlight which of YOUR pieces are tappable on your turn.
export function legalPieceIds(s: LudoState, actor: number, roll: number): number[] {
  const base = actor * 4;
  const ownAt = (p: number) => [0, 1, 2, 3].some((i) => s.progress[base + i] === p);
  const out: number[] = [];
  for (let p = 0; p < 4; p++) {
    const prog = s.progress[base + p];
    if (prog < 0) {
      if (roll === 6 && !ownAt(0)) out.push(p);
      continue;
    }
    const t = prog + roll;
    if (t > 43) continue;
    if (ownAt(t)) continue;
    out.push(p);
  }
  return out;
}

export function isYourTurn(s: LudoState, yourActor: number): boolean {
  return s.stage === STAGE_AWAIT_MOVE && s.currentActor === yourActor;
}

export function piecesHome(s: LudoState, actor: number): number {
  const base = actor * 4;
  let n = 0;
  for (let i = 0; i < 4; i++) if (s.progress[base + i] >= 40) n++;
  return n;
}
