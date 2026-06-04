// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

// Vendored verbatim from @chain/pvp-sdk (lib/pvp-sdk/solidity/IPvpGameV1.sol).
// LudoGame.sol implements this; do not edit — keep in sync with the SDK.

enum LobbyPhase {
  NONE,
  WAITING_FOR_PLAYERS,
  IN_PROGRESS,
  WAITING_RANDOMNESS,
  WAITING_PLAYER_ACTION,
  RESOLVED,
  CANCELLED
}

struct PlayerSlot {
  address player;
  address vault;
  uint256 buyIn;
  uint64 joinedAt;
}

struct LobbyContext {
  uint256 lobbyId;
  address creator;
  uint256 buyIn;
  uint256 pot;
  uint8 maxPlayers;
  uint32 step;
  bytes config;
  bytes gameState;
  PlayerSlot[] players;
}

struct PayoutSplit {
  address[] players;
  uint256[] shareBps; // sums to 10_000 of the distributable pot
}

struct PvpStepResult {
  bytes newGameState;
  LobbyPhase nextPhase;
  bool requestRandomnessNow;
  PayoutSplit payout; // only when nextPhase == RESOLVED
}

interface IPvpGameV1 {
  function canStart(LobbyContext calldata ctx) external view returns (bool);

  function onLobbyStart(LobbyContext calldata ctx) external view returns (PvpStepResult memory);

  function onPlayerAction(
    LobbyContext calldata ctx,
    address player,
    bytes calldata actionData
  ) external view returns (PvpStepResult memory);

  function onRandomness(
    LobbyContext calldata ctx,
    bytes32 randomness
  ) external view returns (PvpStepResult memory);
}
