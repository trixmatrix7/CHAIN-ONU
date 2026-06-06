import { type Action, type UnoState } from "./types.js";
/** Decide the bot's action for the current player. */
export declare function botAction(s: UnoState, player: number): Action;
