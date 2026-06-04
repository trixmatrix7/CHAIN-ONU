// Vendored verbatim from @chain/pvp-sdk (lib/pvp-sdk/types.ts). Keep in sync with the registry.
export type HexString = `0x${string}`;

export type PvpGameManifestV1 = {
  schemaVersion: 1;
  gameId: string;
  apiVersion: 1;
  defaultLocale: string;
  locales: Record<string, { name: string; description?: string }>;
  lobby: {
    minPlayers: number;
    maxPlayers: number;
    defaultBuyIn?: string;
    autoStartWhenFull: boolean;
  };
  assets?: { iconUrl?: string; coverUrl?: string };
};

export type LobbyPhaseName =
  | "NONE"
  | "WAITING_FOR_PLAYERS"
  | "IN_PROGRESS"
  | "WAITING_RANDOMNESS"
  | "WAITING_PLAYER_ACTION"
  | "RESOLVED"
  | "CANCELLED";

export type LobbyPlayer = {
  address: `0x${string}`;
  vault?: `0x${string}`;
  buyIn?: string;
  joinedAt?: number;
  isYou?: boolean;
};

export type LobbyPayout = {
  players: Array<`0x${string}`>;
  shareBps: number[];
  amounts?: string[];
  feeAmount?: string;
};

export type LobbySnapshot = {
  lobbyId: string;
  gameAddress: `0x${string}`;
  creator: `0x${string}`;
  phase?: number;
  phaseName?: LobbyPhaseName;
  buyIn?: string;
  pot?: string;
  protocolFeeBps?: number;
  maxPlayers?: number;
  players: LobbyPlayer[];
  isResolved: boolean;
  createdAt?: number;
  startedAt?: number;
  resolvedAt?: number;
  lastEventTimestamp: number;
  payout?: LobbyPayout;
  raw: {
    config?: HexString;
    gameState?: HexString;
    randomness?: HexString;
    requestId?: HexString;
  };
};

export type PvpHostSnapshotV1 = {
  apiVersion: number;
  integration: {
    chainId: number;
    slug: string;
    gameAddress: `0x${string}`;
    manifest: PvpGameManifestV1;
  };
  wallet: {
    address?: `0x${string}`;
    smartVaultAddress?: `0x${string}`;
    status: "ready" | "disconnected" | "setup-required" | "session-key-mismatch";
  };
  token: { symbol?: string; decimals?: number };
  balances: { smartVaultBalance?: string };
  protocol?: { feeBps?: number };
  lobbies: { items: LobbySnapshot[] };
  ui: { locale: string; theme: "light" | "dark" | "system" };
};

export type PvpHostApiV1 = {
  createLobby(input: {
    buyIn: string;
    maxPlayers: number;
    config: HexString;
    randomnessRequestData?: HexString;
  }): Promise<{ lobbyId: string; transactionHash: HexString }>;
  joinLobby(input: { lobbyId: string; randomnessRequestData?: HexString }): Promise<{ transactionHash: HexString }>;
  leaveLobby(input: { lobbyId: string }): Promise<{ transactionHash: HexString }>;
  startLobby(input: { lobbyId: string }): Promise<{ transactionHash: HexString }>;
  submitAction(input: {
    lobbyId: string;
    actionData: HexString;
    randomnessRequestData?: HexString;
  }): Promise<{ transactionHash: HexString }>;
  cancelLobby(input: { lobbyId: string }): Promise<{ transactionHash: HexString }>;
};

export type PvpGuestApiV1 = {
  setState(snapshot: PvpHostSnapshotV1 | null): Promise<void>;
};
