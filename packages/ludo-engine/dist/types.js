// ─────────────────────────────────────────────────────────────────────────
// Chain PvP Ludo — Engine Types (pure, deterministic, no external state)
// ─────────────────────────────────────────────────────────────────────────
/** Pieces each player owns. */
export const PIECES_PER_PLAYER = 4;
/** Length of the shared outer circuit (global fields 0..39). */
export const TRACK_LENGTH = 40;
/** First progress index of a player's private home column. */
export const HOME_ENTRY = TRACK_LENGTH; // 40
/** Last (innermost) home-column square. Home column = 40,41,42,43. */
export const GOAL_PROGRESS = 43;
/** Sentinel: piece sits in its base, not yet on the board. */
export const IN_BASE = -1;
/** Where each seat's start field sits on the shared circuit. */
export const START_OFFSET = { 0: 0, 1: 10, 2: 20, 3: 30 };
