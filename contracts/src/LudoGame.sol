// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {
  IPvpGameV1,
  LobbyContext,
  LobbyPhase,
  PayoutSplit,
  PlayerSlot,
  PvpStepResult
} from "./IPvpGameV1.sol";

/// @title LudoGame
/// @notice On-chain "Mensch ärgere dich nicht" / Ludo as a Chain PvP game. 2–4 players, winner
///         takes all. The contract is the authoritative state machine; the iframe only renders
///         `gameState` and submits a chosen move. Classic ruleset + fast-paced adjustments:
///           - each seat starts with ONE piece already on its start field; the other three in base
///           - leave base only on a 6 (and only if the start field is free of an own piece)
///           - never land on an own piece; jumping is allowed (no blockades, no safe squares)
///           - exact count required to enter / move inside the 4-square home column
///           - landing on an opponent on the shared circuit sends it back to base
///           - a 6 grants the same player another roll (no three-6 penalty)
///
///         Per-roll randomness: a step sets `requestRandomnessNow`; `onRandomness` derives the die
///         from the delivered `bytes32`. To keep the pace, `onRandomness` AUTO-RESOLVES turns with
///         zero or one legal move (no player tx); it only stops at `WAITING_PLAYER_ACTION` when the
///         actor genuinely has ≥2 choices. A per-turn `deadline` is written into state; once it
///         passes, ANYONE may submit a `SKIP` action which plays the actor's best move (the laggard
///         is NOT forfeited — matches "a bot takes over, the match continues").
///
///         gameState  = abi.encode(LudoState)
///         actionData = abi.encode(uint8 kind, uint8 pieceId)   // kind: 0 = MOVE, 1 = SKIP
contract LudoGame is IPvpGameV1 {
  // ── Errors ────────────────────────────────────────────────────────────────
  error Ludo__NotAwaitingAction();
  error Ludo__NotYourTurn();
  error Ludo__IllegalMove();
  error Ludo__UnknownAction();
  error Ludo__SkipNotExpired();
  error Ludo__BadPlayerCount();

  // ── Board / rules constants ─────────────────────────────────────────────────
  uint8 internal constant PIECES = 4; // pieces per player
  int8 internal constant IN_BASE = -1;
  int8 internal constant TRACK_LEN = 40; // shared circuit fields 0..39
  int8 internal constant HOME_ENTRY = 40; // home column = 40..43
  int8 internal constant GOAL = 43;
  uint8 internal constant DIE_FACES = 6;
  uint256 internal constant BPS = 10_000;
  uint64 internal constant TIME_BANK = 45; // on-chain backstop seconds (NOT the 8s client timer)

  // stages
  uint8 internal constant STAGE_ROLLING = 0; // a randomness request is outstanding
  uint8 internal constant STAGE_AWAIT_MOVE = 1; // ≥2 legal moves → waiting on the current actor

  // action kinds
  uint8 internal constant ACTION_MOVE = 0;
  uint8 internal constant ACTION_SKIP = 1;

  /// @dev Full match state. `progress[actor*4 + pieceId]`: -1 base, 0..39 track, 40..43 home.
  struct LudoState {
    uint8 numPlayers; // 2..4
    uint8 currentActor; // 0..numPlayers-1
    uint8 pendingRoll; // die awaiting a chosen move (only meaningful in AWAIT_MOVE)
    uint8 lastRoll; // last die rolled
    uint8 stage; // STAGE_ROLLING | STAGE_AWAIT_MOVE
    uint64 deadline; // block.timestamp after which a SKIP may be submitted by anyone
    int8[16] progress;
  }

  // ── IPvpGameV1 ───────────────────────────────────────────────────────────────

  function canStart(LobbyContext calldata ctx) external pure returns (bool) {
    uint256 n = ctx.players.length;
    return n >= 2 && n <= 4;
  }

  function onLobbyStart(LobbyContext calldata ctx) external view returns (PvpStepResult memory r) {
    uint256 n = ctx.players.length;
    if (n < 2 || n > 4) revert Ludo__BadPlayerCount();

    LudoState memory s;
    s.numPlayers = uint8(n);
    for (uint256 i = 0; i < 16; i++) s.progress[i] = IN_BASE;
    for (uint256 a = 0; a < n; a++) s.progress[a * 4] = 0; // piece 0 active on the start field
    s.currentActor = 0;
    s.stage = STAGE_ROLLING;

    r.newGameState = abi.encode(s);
    r.nextPhase = LobbyPhase.WAITING_RANDOMNESS;
    r.requestRandomnessNow = true; // roll for actor 0
  }

  function onRandomness(
    LobbyContext calldata ctx,
    bytes32 randomness
  ) external view returns (PvpStepResult memory r) {
    LudoState memory s = abi.decode(ctx.gameState, (LudoState));
    uint8 die = uint8(uint256(randomness) % DIE_FACES) + 1;
    s.lastRoll = die;

    (uint8 count, uint8 onlyPiece) = _legalSummary(s, s.currentActor, die);

    if (count == 0) {
      _advance(s);
      return _rollAgain(s);
    }
    if (count == 1) {
      _applyChosen(s, onlyPiece, die);
      return _afterMove(ctx, s, die);
    }
    // ≥2 choices → hand the turn to the player
    s.pendingRoll = die;
    s.stage = STAGE_AWAIT_MOVE;
    s.deadline = uint64(block.timestamp) + TIME_BANK;
    r.newGameState = abi.encode(s);
    r.nextPhase = LobbyPhase.WAITING_PLAYER_ACTION;
  }

  function onPlayerAction(
    LobbyContext calldata ctx,
    address player,
    bytes calldata actionData
  ) external view returns (PvpStepResult memory r) {
    LudoState memory s = abi.decode(ctx.gameState, (LudoState));
    if (s.stage != STAGE_AWAIT_MOVE) revert Ludo__NotAwaitingAction();

    (uint8 kind, uint8 pieceId) = abi.decode(actionData, (uint8, uint8));
    uint8 die = s.pendingRoll;
    uint8 chosen;

    if (kind == ACTION_SKIP) {
      // Permissionless once the turn window passed; play the actor's best move (no forfeit).
      if (block.timestamp <= s.deadline) revert Ludo__SkipNotExpired();
      chosen = _bestPiece(s, s.currentActor, die);
    } else if (kind == ACTION_MOVE) {
      if (player != ctx.players[s.currentActor].player) revert Ludo__NotYourTurn();
      if (pieceId >= PIECES) revert Ludo__IllegalMove(); // reject out-of-range ids (no foreign-slot access)
      (bool legal, , ) = _pieceTarget(s, s.currentActor, pieceId, die);
      if (!legal) revert Ludo__IllegalMove();
      chosen = pieceId;
    } else {
      revert Ludo__UnknownAction();
    }

    _applyChosen(s, chosen, die);
    return _afterMove(ctx, s, die);
  }

  // ── Public previews (for the iframe / tests; mirror the off-chain TS engine) ──

  function decodeState(bytes calldata gameState) external pure returns (LudoState memory) {
    return abi.decode(gameState, (LudoState));
  }

  function deriveDie(bytes32 randomness) external pure returns (uint8) {
    return uint8(uint256(randomness) % DIE_FACES) + 1;
  }

  /// @notice pieceIds the current `actor` may legally move with `roll` (ascending).
  function legalPieceIds(
    LudoState memory s,
    uint8 actor,
    uint8 roll
  ) external pure returns (uint8[] memory ids) {
    uint8 n;
    uint8[4] memory tmp;
    for (uint8 p = 0; p < PIECES; p++) {
      (bool legal, , ) = _pieceTarget(s, actor, p, roll);
      if (legal) tmp[n++] = p;
    }
    ids = new uint8[](n);
    for (uint8 i = 0; i < n; i++) ids[i] = tmp[i];
  }

  /// @notice The deterministic best move for `actor` with `roll`. `exists=false` if none.
  function bestPieceId(
    LudoState memory s,
    uint8 actor,
    uint8 roll
  ) external pure returns (bool exists, uint8 pieceId) {
    (uint8 count, ) = _legalSummary(s, actor, roll);
    if (count == 0) return (false, 0);
    return (true, _bestPiece(s, actor, roll));
  }

  // ── Internals: turn flow ─────────────────────────────────────────────────────

  function _afterMove(
    LobbyContext calldata ctx,
    LudoState memory s,
    uint8 die
  ) internal pure returns (PvpStepResult memory r) {
    int8 w = _winner(s);
    if (w >= 0) {
      r.newGameState = abi.encode(s);
      r.nextPhase = LobbyPhase.RESOLVED;
      r.payout = _winnerTakeAll(ctx.players, uint8(w));
      return r;
    }
    if (die != DIE_FACES) _advance(s); // a 6 keeps the same actor
    return _rollAgain(s);
  }

  function _rollAgain(LudoState memory s) internal pure returns (PvpStepResult memory r) {
    s.stage = STAGE_ROLLING;
    s.pendingRoll = 0;
    r.newGameState = abi.encode(s);
    r.nextPhase = LobbyPhase.WAITING_RANDOMNESS;
    r.requestRandomnessNow = true;
  }

  function _advance(LudoState memory s) internal pure {
    s.currentActor = (s.currentActor + 1) % s.numPlayers;
  }

  function _applyChosen(LudoState memory s, uint8 pieceId, uint8 roll) internal pure {
    (, int8 target, ) = _pieceTarget(s, s.currentActor, pieceId, roll);
    _apply(s, s.currentActor, pieceId, target);
  }

  // ── Internals: rules ─────────────────────────────────────────────────────────

  /// @dev Fixed start corners. 2 players sit opposite (0 & 20); 3/4 take sequential corners.
  function _startOffset(uint8 numPlayers, uint8 actor) internal pure returns (uint16) {
    if (numPlayers == 2) return actor == 0 ? 0 : 20;
    return uint16(actor) * 10;
  }

  /// @dev Global circuit field (0..39) of a piece, or -1 if in base / home column.
  function _global(uint8 numPlayers, uint8 actor, int8 progress) internal pure returns (int16) {
    if (progress < 0 || progress >= TRACK_LEN) return -1;
    return int16((_startOffset(numPlayers, actor) + uint16(uint8(progress))) % uint16(uint8(TRACK_LEN)));
  }

  function _ownAt(LudoState memory s, uint8 actor, int8 prog) internal pure returns (bool) {
    for (uint8 i = 0; i < PIECES; i++) {
      if (s.progress[actor * 4 + i] == prog) return true;
    }
    return false;
  }

  /// @dev Legality + resulting target for one piece. Mirrors the TS engine getLegalMoves.
  function _pieceTarget(
    LudoState memory s,
    uint8 actor,
    uint8 pieceId,
    uint8 roll
  ) internal pure returns (bool legal, int8 target, bool leavesBase) {
    if (pieceId >= PIECES) return (false, 0, false); // guard: never index another actor's slot
    int8 prog = s.progress[actor * 4 + pieceId];
    if (prog == IN_BASE) {
      if (roll != DIE_FACES) return (false, 0, false); // need a 6 to leave base
      if (_ownAt(s, actor, 0)) return (false, 0, false); // start field blocked by own piece
      return (true, 0, true);
    }
    int8 t = prog + int8(roll);
    if (t > GOAL) return (false, 0, false); // exact count into home column
    if (_ownAt(s, actor, t)) return (false, 0, false); // cannot land on own piece
    return (true, t, false);
  }

  /// @dev Number of captures and the furthest victim's progress if `actor` lands on `target`.
  function _captureInfo(
    LudoState memory s,
    uint8 actor,
    int8 target
  ) internal pure returns (uint8 count, int8 maxVictim) {
    int16 g = _global(s.numPlayers, actor, target);
    if (g < 0) return (0, -1);
    maxVictim = -1;
    for (uint8 oa = 0; oa < s.numPlayers; oa++) {
      if (oa == actor) continue;
      for (uint8 i = 0; i < PIECES; i++) {
        int8 op = s.progress[oa * 4 + i];
        if (op >= 0 && op < TRACK_LEN && _global(s.numPlayers, oa, op) == g) {
          count++;
          if (op > maxVictim) maxVictim = op;
        }
      }
    }
  }

  function _apply(LudoState memory s, uint8 actor, uint8 pieceId, int8 target) internal pure {
    int16 g = _global(s.numPlayers, actor, target);
    if (g >= 0) {
      for (uint8 oa = 0; oa < s.numPlayers; oa++) {
        if (oa == actor) continue;
        for (uint8 i = 0; i < PIECES; i++) {
          int8 op = s.progress[oa * 4 + i];
          if (op >= 0 && op < TRACK_LEN && _global(s.numPlayers, oa, op) == g) {
            s.progress[oa * 4 + i] = IN_BASE; // captured → back to base
          }
        }
      }
    }
    s.progress[actor * 4 + pieceId] = target;
  }

  function _legalSummary(
    LudoState memory s,
    uint8 actor,
    uint8 roll
  ) internal pure returns (uint8 count, uint8 onlyPiece) {
    for (uint8 p = 0; p < PIECES; p++) {
      (bool legal, , ) = _pieceTarget(s, actor, p, roll);
      if (legal) {
        count++;
        onlyPiece = p;
      }
    }
  }

  /// @dev Deterministic best move. Priority: capture > into home > leave base > advance.
  ///      Secondary: furthest victim (captures) or furthest target; ties keep the lowest pieceId
  ///      (ascending iteration + strictly-greater replacement). Mirrors the TS engine getBestMove.
  function _bestPiece(LudoState memory s, uint8 actor, uint8 roll) internal pure returns (uint8) {
    uint8 bestPid;
    int16 bestTier = -1;
    int16 bestSecondary = -1;
    for (uint8 p = 0; p < PIECES; p++) {
      (bool legal, int8 target, bool leaves) = _pieceTarget(s, actor, p, roll);
      if (!legal) continue;
      (uint8 capCnt, int8 capMax) = _captureInfo(s, actor, target);
      int16 tier;
      int16 secondary;
      if (capCnt > 0) {
        tier = 4;
        secondary = int16(capMax);
      } else if (target >= HOME_ENTRY) {
        tier = 3;
        secondary = int16(target);
      } else if (leaves) {
        tier = 2;
        secondary = int16(target);
      } else {
        tier = 1;
        secondary = int16(target);
      }
      if (tier > bestTier || (tier == bestTier && secondary > bestSecondary)) {
        bestTier = tier;
        bestSecondary = secondary;
        bestPid = p;
      }
    }
    return bestPid;
  }

  function _winner(LudoState memory s) internal pure returns (int8) {
    for (uint8 a = 0; a < s.numPlayers; a++) {
      bool all = true;
      for (uint8 i = 0; i < PIECES; i++) {
        if (s.progress[a * 4 + i] < HOME_ENTRY) {
          all = false;
          break;
        }
      }
      if (all) return int8(uint8(a));
    }
    return -1;
  }

  function _winnerTakeAll(
    PlayerSlot[] calldata players,
    uint8 winner
  ) internal pure returns (PayoutSplit memory split) {
    uint256 n = players.length;
    split.players = new address[](n);
    split.shareBps = new uint256[](n);
    for (uint256 i = 0; i < n; i++) split.players[i] = players[i].player;
    split.shareBps[winner] = BPS; // 10_000 → winner takes the whole distributable pot
  }
}
