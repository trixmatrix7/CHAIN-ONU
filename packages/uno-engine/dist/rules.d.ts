import { WILD_COLOR, type Action, type CardCode, type Color, type UnoState } from "./types.js";
/** Top card of the discard pile (the card players must match). */
export declare function topCard(s: UnoState): CardCode;
/** Deal a fresh match: shuffle, deal HAND_SIZE each, flip a NUMBER card to start the discard. */
export declare function createGame(seed: `0x${string}`, numPlayers: number): UnoState;
/** Whether a specific card may be played on top of the current state (with NO draw-stack pending). */
export declare function canPlayCard(s: UnoState, card: CardCode, _hand?: CardCode[]): boolean;
/** Hand indices the given player may legally play right now. */
export declare function legalPlays(s: UnoState, player: number): number[];
/** Does the player have any legal play (ignoring the draw option)? */
export declare function hasLegalPlay(s: UnoState, player: number): boolean;
/** Apply one action for `player`, returning the next state. Illegal actions return state unchanged. */
export declare function applyAction(prev: UnoState, player: number, action: Action): UnoState;
/**
 * "Didn't call UNO/ONU" penalty: voids a would-be win, draws 2 cards for the offender, and passes the
 * turn on. Used by the host when a player empties their hand without having called in time.
 */
export declare function penalizeNoCall(prev: UnoState, player: number): UnoState;
/** Most common real colour in a hand (used to choose a colour for a wild). Defaults to red. */
export declare function pickColor(hand: CardCode[]): Color;
export { WILD_COLOR };
