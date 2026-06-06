// ─────────────────────────────────────────────────────────────────────────
// Chain PvP UNO — Engine Types (pure, deterministic, no external state)
// ─────────────────────────────────────────────────────────────────────────
export const WILD_COLOR = 4;
export const COLORS = ["red", "yellow", "green", "blue"];
/** Card kinds. 0..9 are the number cards; 10..14 are the actions/wilds. */
export const SKIP = 10;
export const REVERSE = 11;
export const DRAW_TWO = 12;
export const WILD = 13;
export const WILD_FOUR = 14;
/** Hand size dealt to each player at the start. */
export const HAND_SIZE = 7;
export function makeCard(color, kind) {
    if (kind === WILD)
        return 64;
    if (kind === WILD_FOUR)
        return 65;
    return (color << 4) | kind;
}
export function cardColor(code) {
    return code >= 64 ? WILD_COLOR : code >> 4;
}
export function cardKind(code) {
    return code >= 64 ? (code === 64 ? WILD : WILD_FOUR) : code & 15;
}
export function isWild(code) {
    return code >= 64;
}
export function isNumber(code) {
    return !isWild(code) && cardKind(code) <= 9;
}
