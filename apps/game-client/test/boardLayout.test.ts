import { describe, it, expect } from "vitest";
import { progressToCell, CENTER, type Cell } from "../src/pixi/boardLayout";

// Two cells are a single step apart iff they're orthogonally adjacent.
const isStep = (a: Cell, b: Cell) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row) === 1;

describe("board geometry — a piece never teleports", () => {
  for (const numPlayers of [2, 4]) {
    for (let actor = 0; actor < numPlayers; actor++) {
      it(`${numPlayers}p actor ${actor}: progress 0..43 is fully cell-adjacent (incl. track→home)`, () => {
        for (let p = 0; p < 43; p++) {
          const a = progressToCell(numPlayers, actor, p, 0);
          const b = progressToCell(numPlayers, actor, p + 1, 0);
          expect(isStep(a, b), `progress ${p}→${p + 1} jumped`).toBe(true);
        }
        // the final goal square sits right next to the centre
        const goal = progressToCell(numPlayers, actor, 43, 0);
        expect(isStep(goal, CENTER)).toBe(true);
      });
    }
  }
});
