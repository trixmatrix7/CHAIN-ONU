import { encodeAbiParameters, decodeAbiParameters, type Hex } from "viem";

/** Mirror of LudoGame.sol `LudoState` (progress indexed by actor*4 + pieceId). */
export interface LudoState {
  numPlayers: number;
  currentActor: number;
  pendingRoll: number;
  lastRoll: number;
  stage: number; // 0 ROLLING, 1 AWAIT_MOVE
  deadline: bigint;
  progress: number[]; // length 16, -1 base / 0..39 track / 40..43 home
}

export const STAGE_ROLLING = 0;
export const STAGE_AWAIT_MOVE = 1;
export const ACTION_MOVE = 0;
export const ACTION_SKIP = 1;

const LUDO_TUPLE = [
  {
    type: "tuple",
    components: [
      { name: "numPlayers", type: "uint8" },
      { name: "currentActor", type: "uint8" },
      { name: "pendingRoll", type: "uint8" },
      { name: "lastRoll", type: "uint8" },
      { name: "stage", type: "uint8" },
      { name: "deadline", type: "uint64" },
      { name: "progress", type: "int8[16]" },
    ],
  },
] as const;

export function encodeLudoState(s: LudoState): Hex {
  return encodeAbiParameters(LUDO_TUPLE, [
    {
      numPlayers: s.numPlayers,
      currentActor: s.currentActor,
      pendingRoll: s.pendingRoll,
      lastRoll: s.lastRoll,
      stage: s.stage,
      deadline: s.deadline,
      progress: s.progress as readonly number[] as number[],
    },
  ] as never);
}

export function decodeLudoState(data: Hex): LudoState {
  const [t] = decodeAbiParameters(LUDO_TUPLE, data) as unknown as [
    {
      numPlayers: number;
      currentActor: number;
      pendingRoll: number;
      lastRoll: number;
      stage: number;
      deadline: bigint;
      progress: readonly number[];
    },
  ];
  return {
    numPlayers: Number(t.numPlayers),
    currentActor: Number(t.currentActor),
    pendingRoll: Number(t.pendingRoll),
    lastRoll: Number(t.lastRoll),
    stage: Number(t.stage),
    deadline: BigInt(t.deadline),
    progress: t.progress.map(Number),
  };
}

export function encodeAction(kind: number, pieceId: number): Hex {
  return encodeAbiParameters(
    [{ type: "uint8" }, { type: "uint8" }],
    [kind, pieceId],
  );
}

/** Lobby config = abi.encode(uint16 turnSeconds) — the per-turn "round length" the creator picks. */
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

export function decodeAction(data: Hex): { kind: number; pieceId: number } {
  const [kind, pieceId] = decodeAbiParameters(
    [{ type: "uint8" }, { type: "uint8" }],
    data,
  ) as unknown as [number, number];
  return { kind: Number(kind), pieceId: Number(pieceId) };
}
