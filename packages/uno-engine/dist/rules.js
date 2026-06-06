// Pure UNO rules. Deterministic given (seed, actions). No external state, no funds.
// This is the single source of truth the mock host runs and (later) the Solidity contract mirrors.
import { cardColor, cardKind, isWild, isNumber, WILD_FOUR, SKIP, REVERSE, DRAW_TWO, HAND_SIZE, WILD_COLOR, } from "./types.js";
import { buildDeck, shuffle } from "./deck.js";
/** Top card of the discard pile (the card players must match). */
export function topCard(s) {
    return s.discard[s.discard.length - 1];
}
/** Deal a fresh match: shuffle, deal HAND_SIZE each, flip a NUMBER card to start the discard. */
export function createGame(seed, numPlayers) {
    const deck = buildDeck();
    let rngCounter = shuffle(deck, seed, 0);
    const hands = Array.from({ length: numPlayers }, () => []);
    for (let r = 0; r < HAND_SIZE; r++) {
        for (let p = 0; p < numPlayers; p++)
            hands[p].push(deck.pop());
    }
    // Start card: keep drawing until it's a plain number card (avoids resolving an action with no
    // "previous" player — the simplest faithful opening used by most digital UNO implementations).
    let start = deck.pop();
    const buried = [];
    while (!isNumber(start)) {
        buried.push(start);
        start = deck.pop();
    }
    // Tuck the skipped action/wild cards back into the bottom of the draw pile.
    const drawPile = [...buried, ...deck];
    return {
        numPlayers,
        hands,
        drawPile,
        discard: [start],
        activeColor: cardColor(start),
        currentPlayer: 0,
        direction: 1,
        drawnThisTurn: false,
        pendingDraw: 0,
        lastSkipped: -1,
        winner: null,
        seed,
        rngCounter,
    };
}
const isDrawCard = (code) => {
    const k = cardKind(code);
    return k === DRAW_TWO || k === WILD_FOUR;
};
/** Whether a specific card may be played on top of the current state (with NO draw-stack pending). */
export function canPlayCard(s, card, _hand) {
    // House rule: both Wild and Wild Draw Four are ALWAYS playable (no "only if no matching colour").
    if (isWild(card))
        return true;
    const top = topCard(s);
    return cardColor(card) === s.activeColor || cardKind(card) === cardKind(top);
}
/** Hand indices the given player may legally play right now. */
export function legalPlays(s, player) {
    if (s.winner !== null || player !== s.currentPlayer)
        return [];
    const hand = s.hands[player];
    // Under a draw-stack you may ONLY counter with another draw card (+2/+4) — or absorb (draw).
    if (s.pendingDraw > 0) {
        const out = [];
        for (let i = 0; i < hand.length; i++)
            if (isDrawCard(hand[i]))
                out.push(i);
        return out;
    }
    // After drawing, the player may only play the just-drawn card (the last one) — or pass.
    if (s.drawnThisTurn) {
        const i = hand.length - 1;
        return i >= 0 && canPlayCard(s, hand[i]) ? [i] : [];
    }
    const out = [];
    for (let i = 0; i < hand.length; i++)
        if (canPlayCard(s, hand[i]))
            out.push(i);
    return out;
}
/** Does the player have any legal play (ignoring the draw option)? */
export function hasLegalPlay(s, player) {
    return legalPlays(s, player).length > 0;
}
function nextIndex(s, from, step) {
    const n = s.numPlayers;
    return (((from + step * s.direction) % n) + n) % n;
}
/** Refill the draw pile from the discard (keeping the top card) when it runs dry. */
function ensureDraw(s) {
    if (s.drawPile.length > 0)
        return;
    if (s.discard.length <= 1)
        return; // nothing to recycle
    const top = s.discard.pop();
    const recycled = s.discard;
    s.discard = [top];
    s.drawPile = recycled;
    s.rngCounter = shuffle(s.drawPile, s.seed, s.rngCounter);
}
function drawN(s, player, n) {
    for (let i = 0; i < n; i++) {
        ensureDraw(s);
        const c = s.drawPile.pop();
        if (c === undefined)
            break; // piles fully exhausted (extremely rare)
        s.hands[player].push(c);
    }
}
function clone(s) {
    return {
        ...s,
        hands: s.hands.map((h) => [...h]),
        drawPile: [...s.drawPile],
        discard: [...s.discard],
    };
}
/** Apply one action for `player`, returning the next state. Illegal actions return state unchanged. */
export function applyAction(prev, player, action) {
    if (prev.winner !== null || player !== prev.currentPlayer)
        return prev;
    const s = clone(prev);
    s.lastSkipped = -1; // reset each action; set below when someone is skipped
    if (action.type === "draw") {
        // While a draw-stack is pending, "draw" means ABSORB it: take the whole pile and get skipped.
        if (s.pendingDraw > 0) {
            drawN(s, player, s.pendingDraw);
            s.lastSkipped = player;
            s.pendingDraw = 0;
            s.drawnThisTurn = false;
            s.currentPlayer = nextIndex(s, player, 1);
            return s;
        }
        if (s.drawnThisTurn)
            return prev; // already drew this turn
        drawN(s, player, 1);
        s.drawnThisTurn = true;
        return s;
    }
    if (action.type === "pass") {
        if (s.pendingDraw > 0 || !s.drawnThisTurn)
            return prev; // can only pass after a normal draw
        s.drawnThisTurn = false;
        s.currentPlayer = nextIndex(s, player, 1);
        return s;
    }
    // action.type === "play"
    const hand = s.hands[player];
    const idx = action.index;
    if (idx < 0 || idx >= hand.length)
        return prev;
    const card = hand[idx];
    const kind = cardKind(card);
    if (s.pendingDraw > 0) {
        // Only a draw card may be played to continue the stack.
        if (!isDrawCard(card))
            return prev;
    }
    else {
        if (s.drawnThisTurn && idx !== hand.length - 1)
            return prev; // only the drawn card after a draw
        if (!canPlayCard(s, card))
            return prev;
    }
    // Remove the card and place it on the discard.
    hand.splice(idx, 1);
    s.discard.push(card);
    // Set the active colour.
    if (isWild(card)) {
        const c = action.color;
        s.activeColor = (c !== undefined && c >= 0 && c <= 3 ? c : pickColor(hand));
    }
    else {
        s.activeColor = cardColor(card);
    }
    // Win check: emptying your hand wins immediately (any pending stack is moot).
    if (hand.length === 0) {
        s.winner = player;
        s.drawnThisTurn = false;
        return s;
    }
    // Apply the card's effect on turn order / draw-stack.
    s.drawnThisTurn = false;
    if (kind === DRAW_TWO) {
        s.pendingDraw += 2; // stack grows; the next player must counter or absorb
        s.currentPlayer = nextIndex(s, player, 1);
    }
    else if (kind === WILD_FOUR) {
        s.pendingDraw += 4;
        s.currentPlayer = nextIndex(s, player, 1);
    }
    else if (kind === REVERSE) {
        if (s.numPlayers === 2) {
            // With two players a Reverse acts as a Skip: the opponent is passed and the actor plays again.
            s.lastSkipped = nextIndex(s, player, 1);
            s.currentPlayer = nextIndex(s, player, 2);
        }
        else {
            s.direction = (s.direction * -1);
            s.currentPlayer = nextIndex(s, player, 1);
        }
    }
    else if (kind === SKIP) {
        s.lastSkipped = nextIndex(s, player, 1);
        s.currentPlayer = nextIndex(s, player, 2);
    }
    else {
        // number or plain Wild
        s.currentPlayer = nextIndex(s, player, 1);
    }
    return s;
}
/**
 * "Didn't call UNO/ONU" penalty: voids a would-be win, draws 2 cards for the offender, and passes the
 * turn on. Used by the host when a player empties their hand without having called in time.
 */
export function penalizeNoCall(prev, player) {
    const s = clone(prev);
    s.winner = null;
    s.pendingDraw = 0;
    s.lastSkipped = -1;
    drawN(s, player, 2);
    s.drawnThisTurn = false;
    s.currentPlayer = nextIndex(s, player, 1);
    return s;
}
/** Most common real colour in a hand (used to choose a colour for a wild). Defaults to red. */
export function pickColor(hand) {
    const counts = [0, 0, 0, 0];
    for (const c of hand)
        if (!isWild(c))
            counts[cardColor(c)]++;
    let best = 0;
    for (let i = 1; i < 4; i++)
        if (counts[i] > counts[best])
            best = i;
    return best;
}
export { WILD_COLOR };
