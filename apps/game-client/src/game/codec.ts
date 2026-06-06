import { encodeAbiParameters, decodeAbiParameters, type Hex } from "viem";

/**
 * The wire/contract view of an UNO match. This is what the host puts in `gameState` and the client
 * renders. It mirrors what a future `UnoGame.sol` `GameState` would `abi.encode` (a struct of these
 * fields encodes byte-identically to the matching tuple).
 *
 * NOTE on hidden info: this mock includes every player's `hands` so the standalone client can render
 * your hand. On a public chain that would leak opponents' cards — solving that (commit/reveal or a
 * trusted dealer) is part of the contract work we do LAST. The client only ever reads YOUR hand.
 */
export interface UnoWire {
  numPlayers: number;
  currentPlayer: number;
  direction: number; // 0 = forward (+1), 1 = reversed (-1)
  activeColor: number; // 0..3
  topCard: number; // card code on the discard
  stage: number; // 0 = await action, 1 = has drawn (may play drawn card or pass)
  drawCount: number; // cards left in the draw pile
  discardCount: number; // cards on the discard pile — increments on every play (drives the play SFX/anim)
  pendingDraw: number; // accumulated +2/+4 stack the current player must counter or absorb (0 = none)
  lastSkipped: number; // player most recently skipped (-1 none) — drives the skip animation
  winner: number; // -1 none, else player index
  onuCalled: number; // 1 if YOU have called "ONU" for your current 1-card window, else 0
  deadline: bigint; // unix seconds (soft client timer)
  hands: number[][]; // per-player card codes
}

export const STAGE_AWAIT = 0;
export const STAGE_DRAWN = 1;

export const ACTION_PLAY = 0;
export const ACTION_DRAW = 1;
export const ACTION_PASS = 2;
export const ACTION_ONU = 3; // call "ONU" (the trademark-safe rename of UNO) — valid only at 1 card

const UNO_TUPLE = [
  {
    type: "tuple",
    components: [
      { name: "numPlayers", type: "uint8" },
      { name: "currentPlayer", type: "uint8" },
      { name: "direction", type: "uint8" },
      { name: "activeColor", type: "uint8" },
      { name: "topCard", type: "uint8" },
      { name: "stage", type: "uint8" },
      { name: "drawCount", type: "uint8" },
      { name: "discardCount", type: "uint8" },
      { name: "pendingDraw", type: "uint8" },
      { name: "lastSkipped", type: "int8" },
      { name: "winner", type: "int8" },
      { name: "onuCalled", type: "uint8" },
      { name: "deadline", type: "uint64" },
      { name: "hands", type: "uint8[][]" },
    ],
  },
] as const;

export function encodeUnoState(s: UnoWire): Hex {
  return encodeAbiParameters(UNO_TUPLE, [
    {
      numPlayers: s.numPlayers,
      currentPlayer: s.currentPlayer,
      direction: s.direction,
      activeColor: s.activeColor,
      topCard: s.topCard,
      stage: s.stage,
      drawCount: s.drawCount,
      discardCount: s.discardCount,
      pendingDraw: s.pendingDraw,
      lastSkipped: s.lastSkipped,
      winner: s.winner,
      onuCalled: s.onuCalled,
      deadline: s.deadline,
      hands: s.hands,
    },
  ] as never);
}

export function decodeUnoState(data: Hex): UnoWire {
  const [t] = decodeAbiParameters(UNO_TUPLE, data) as unknown as [
    {
      numPlayers: number;
      currentPlayer: number;
      direction: number;
      activeColor: number;
      topCard: number;
      stage: number;
      drawCount: number;
      discardCount: number;
      pendingDraw: number;
      lastSkipped: number;
      winner: number;
      onuCalled: number;
      deadline: bigint;
      hands: readonly (readonly number[])[];
    },
  ];
  return {
    numPlayers: Number(t.numPlayers),
    currentPlayer: Number(t.currentPlayer),
    direction: Number(t.direction),
    activeColor: Number(t.activeColor),
    topCard: Number(t.topCard),
    stage: Number(t.stage),
    drawCount: Number(t.drawCount),
    discardCount: Number(t.discardCount),
    pendingDraw: Number(t.pendingDraw),
    lastSkipped: Number(t.lastSkipped),
    winner: Number(t.winner),
    onuCalled: Number(t.onuCalled),
    deadline: BigInt(t.deadline),
    hands: t.hands.map((h) => h.map(Number)),
  };
}

/** actionData = abi.encode(uint8 kind, uint8 index, uint8 color). */
export function encodeAction(kind: number, index = 0, color = 0): Hex {
  return encodeAbiParameters(
    [{ type: "uint8" }, { type: "uint8" }, { type: "uint8" }],
    [kind, index, color],
  );
}

export function decodeAction(data: Hex): { kind: number; index: number; color: number } {
  const [kind, index, color] = decodeAbiParameters(
    [{ type: "uint8" }, { type: "uint8" }, { type: "uint8" }],
    data,
  ) as unknown as [number, number, number];
  return { kind: Number(kind), index: Number(index), color: Number(color) };
}

/** Lobby config = abi.encode(uint16 turnSeconds) — the per-turn time limit the creator picks. */
export const DEFAULT_TURN_SEC = 30;

export function encodeConfig(turnSec: number): Hex {
  return encodeAbiParameters([{ type: "uint16" }], [turnSec]);
}

export function decodeConfig(data?: Hex): number {
  if (!data || data === "0x") return DEFAULT_TURN_SEC;
  try {
    const [t] = decodeAbiParameters([{ type: "uint16" }], data) as unknown as [number];
    return Number(t) || DEFAULT_TURN_SEC;
  } catch {
    return DEFAULT_TURN_SEC;
  }
}
