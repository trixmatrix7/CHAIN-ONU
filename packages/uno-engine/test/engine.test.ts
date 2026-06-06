import { describe, it, expect } from "vitest";
import {
  createGame,
  applyAction,
  legalPlays,
  botAction,
  buildDeck,
  topCard,
  cardKind,
  isWild,
  makeCard,
  cardColor,
  WILD,
  WILD_FOUR,
  SKIP,
  DRAW_TWO,
  type UnoState,
} from "../src/index.js";

const SEED = ("0x" + "ab".repeat(32)) as `0x${string}`;

/** Total cards anywhere must always equal 108 (deck is conserved). */
function totalCards(s: UnoState): number {
  return s.hands.reduce((n, h) => n + h.length, 0) + s.drawPile.length + s.discard.length;
}

describe("deck", () => {
  it("has 108 cards with the right composition", () => {
    const deck = buildDeck();
    expect(deck.length).toBe(108);
    expect(deck.filter((c) => c === 64).length).toBe(4); // wilds
    expect(deck.filter((c) => c === 65).length).toBe(4); // wild draw four
    // one zero per colour, two of each 1-9
    for (let c = 0; c < 4; c++) {
      expect(deck.filter((x) => x === makeCard(c, 0)).length).toBe(1);
      expect(deck.filter((x) => x === makeCard(c, 5)).length).toBe(2);
      expect(deck.filter((x) => x === makeCard(c, SKIP)).length).toBe(2);
    }
  });
});

describe("createGame", () => {
  it("deals 7 to each player and starts on a number card", () => {
    for (const n of [2, 3, 4]) {
      const s = createGame(SEED, n);
      expect(s.hands.length).toBe(n);
      s.hands.forEach((h) => expect(h.length).toBe(7));
      expect(s.discard.length).toBe(1);
      expect(isWild(topCard(s))).toBe(false);
      expect(cardKind(topCard(s))).toBeLessThanOrEqual(9); // number card
      expect(totalCards(s)).toBe(108);
    }
  });
});

describe("rules", () => {
  it("a Skip passes the next player", () => {
    let s = createGame(SEED, 3);
    // Force a known top + a skip in player 0's hand of the active colour.
    s = { ...s, activeColor: 0, discard: [makeCard(0, 3)], currentPlayer: 0 };
    s.hands[0] = [makeCard(0, SKIP), makeCard(1, 4)];
    const after = applyAction(s, 0, { type: "play", index: 0 });
    expect(after.currentPlayer).toBe(2); // 0 -> skip 1 -> 2
  });

  it("a Draw Two starts a +2 stack — next player responds, nobody drew yet", () => {
    let s = createGame(SEED, 3);
    s = { ...s, activeColor: 0, discard: [makeCard(0, 3)], currentPlayer: 0, pendingDraw: 0 };
    s.hands[0] = [makeCard(0, DRAW_TWO), makeCard(1, 4)];
    const before1 = s.hands[1].length;
    const after = applyAction(s, 0, { type: "play", index: 0 });
    expect(after.pendingDraw).toBe(2);
    expect(after.currentPlayer).toBe(1); // next player must counter/absorb — NOT skipped
    expect(after.hands[1].length).toBe(before1); // no card drawn yet
  });

  it("draw cards stack into a bomb, then absorbing draws the total and skips", () => {
    let s = createGame(SEED, 3);
    s = { ...s, activeColor: 0, discard: [makeCard(0, 3)], currentPlayer: 0, pendingDraw: 0 };
    s.hands[0] = [makeCard(0, DRAW_TWO), makeCard(1, 5)];
    s.hands[1] = [makeCard(2, DRAW_TWO), makeCard(3, 6)];
    s.hands[2] = [makeCard(1, 7), makeCard(2, 8)]; // no draw card → must absorb
    let a = applyAction(s, 0, { type: "play", index: 0 }); // P0 +2 → pending 2, turn P1
    expect(a.pendingDraw).toBe(2);
    a = applyAction(a, 1, { type: "play", index: 0 }); // P1 stacks +2 → pending 4, turn P2
    expect(a.pendingDraw).toBe(4);
    expect(a.currentPlayer).toBe(2);
    const before2 = a.hands[2].length;
    a = applyAction(a, 2, { type: "draw" }); // P2 absorbs the +4 bomb
    expect(a.hands[2].length).toBe(before2 + 4);
    expect(a.pendingDraw).toBe(0);
    expect(a.lastSkipped).toBe(2);
    expect(a.currentPlayer).toBe(0); // P2 skipped after absorbing
  });

  it("under a stack only draw cards are legal", () => {
    let s = createGame(SEED, 3);
    s = { ...s, activeColor: 0, discard: [makeCard(0, DRAW_TWO)], currentPlayer: 1, pendingDraw: 2 };
    s.hands[1] = [makeCard(0, 5), makeCard(2, DRAW_TWO), makeCard(0, WILD_FOUR)];
    const legal = legalPlays(s, 1);
    expect(legal).toContain(1); // +2
    expect(legal).toContain(2); // +4
    expect(legal).not.toContain(0); // a number can't be played under a stack
  });

  it("Reverse acts as Skip with two players", () => {
    let s = createGame(SEED, 2);
    s = { ...s, activeColor: 0, discard: [makeCard(0, 3)], currentPlayer: 0 };
    s.hands[0] = [makeCard(0, 11 /* REVERSE */), makeCard(1, 4)];
    const after = applyAction(s, 0, { type: "play", index: 0 });
    expect(after.currentPlayer).toBe(0); // back to actor
  });

  it("a wild sets the active colour to the chooser's pick", () => {
    let s = createGame(SEED, 3);
    s = { ...s, currentPlayer: 0 };
    s.hands[0] = [makeCard(0, WILD), makeCard(1, 4)];
    const after = applyAction(s, 0, { type: "play", index: 0, color: 2 });
    expect(after.activeColor).toBe(2);
    expect(after.currentPlayer).toBe(1);
  });

  it("only allows playing the drawn card after drawing", () => {
    let s = createGame(SEED, 2);
    s = { ...s, activeColor: 0, discard: [makeCard(0, 3)], currentPlayer: 0 };
    s.hands[0] = [makeCard(2, 8), makeCard(3, 9)]; // neither matches red 3
    const drew = applyAction(s, 0, { type: "draw" });
    expect(drew.drawnThisTurn).toBe(true);
    expect(drew.hands[0].length).toBe(3);
    // can only act on the drawn (last) card or pass
    const legal = legalPlays(drew, 0);
    expect(legal.every((i) => i === drew.hands[0].length - 1)).toBe(true);
  });

  it("Wild Draw Four is ALWAYS playable (house rule, even while holding the active colour)", () => {
    let s = createGame(SEED, 3);
    s = { ...s, activeColor: 0, discard: [makeCard(0, 3)], currentPlayer: 0, pendingDraw: 0 };
    s.hands[0] = [makeCard(0, 5) /* red */, makeCard(0, WILD_FOUR)];
    expect(legalPlays(s, 0)).toContain(1); // +4 allowed even though we hold red
  });
});

describe("self-play to completion", () => {
  for (const n of [2, 3, 4]) {
    it(`a full ${n}-player bot match reaches a single winner and conserves the deck`, () => {
      let s = createGame(SEED, n);
      let guard = 0;
      while (s.winner === null && guard++ < 5000) {
        const p = s.currentPlayer;
        s = applyAction(s, p, botAction(s, p));
        expect(totalCards(s)).toBe(108);
        s.hands.forEach((h) => expect(h.length).toBeGreaterThanOrEqual(0));
      }
      expect(s.winner).not.toBeNull();
      expect(s.hands[s.winner!].length).toBe(0);
      // exactly one empty hand belongs to the winner
      const empties = s.hands.map((h, i) => (h.length === 0 ? i : -1)).filter((i) => i >= 0);
      expect(empties).toEqual([s.winner]);
    });
  }
});
