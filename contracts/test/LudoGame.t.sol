// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {Test} from "forge-std/Test.sol";
import {LudoGame} from "../src/LudoGame.sol";
import {
  IPvpGameV1,
  LobbyContext,
  LobbyPhase,
  PayoutSplit,
  PlayerSlot,
  PvpStepResult
} from "../src/IPvpGameV1.sol";

/// @dev Acts as a stand-in for the PvpGameFacet: drives the lobby lifecycle by calling the game's
///      view handlers, feeding randomness and best-move actions until the match resolves.
contract LudoGameTest is Test {
  LudoGame game;
  address[] four = [address(0xA1), address(0xB2), address(0xC3), address(0xD4)];

  function setUp() public {
    game = new LudoGame();
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  function _ctx(address[] memory addrs, bytes memory gs) internal pure returns (LobbyContext memory c) {
    c.players = new PlayerSlot[](addrs.length);
    for (uint256 i = 0; i < addrs.length; i++) {
      c.players[i].player = addrs[i];
      c.players[i].buyIn = 10e6;
    }
    c.pot = addrs.length * 10e6;
    c.buyIn = 10e6;
    c.gameState = gs;
  }

  function _slice(address[] storage src, uint256 n) internal view returns (address[] memory out) {
    out = new address[](n);
    for (uint256 i = 0; i < n; i++) out[i] = src[i];
  }

  /// @notice Fresh state with `n` seats (piece 0 active, rest in base), like onLobbyStart.
  function _freshState(uint8 n) internal pure returns (LudoGame.LudoState memory s) {
    s.numPlayers = n;
    for (uint256 i = 0; i < 16; i++) s.progress[i] = -1;
    for (uint8 a = 0; a < n; a++) s.progress[a * 4] = 0;
    s.stage = 0; // ROLLING
  }

  function _dieRnd(uint8 die) internal pure returns (bytes32) {
    // deriveDie = (uint256(rnd) % 6) + 1  →  rnd = die - 1 gives that die
    return bytes32(uint256(die - 1));
  }

  /// @notice Full bot match: facet loop until RESOLVED. Returns the payout split.
  function _playMatch(uint256 numPlayers) internal returns (PayoutSplit memory payout) {
    address[] memory addrs = _slice(four, numPlayers);
    LobbyContext memory c = _ctx(addrs, "");
    PvpStepResult memory r = game.onLobbyStart(c);
    bytes memory gs = r.newGameState;
    LobbyPhase phase = r.nextPhase;

    uint256 step = 0;
    while (phase != LobbyPhase.RESOLVED && step < 10000) {
      c = _ctx(addrs, gs);
      c.step = uint32(step);
      if (phase == LobbyPhase.WAITING_RANDOMNESS) {
        bytes32 rnd = keccak256(abi.encode("seed", step));
        r = game.onRandomness(c, rnd);
      } else if (phase == LobbyPhase.WAITING_PLAYER_ACTION) {
        LudoGame.LudoState memory s = game.decodeState(gs);
        (bool ex, uint8 pid) = game.bestPieceId(s, s.currentActor, s.pendingRoll);
        require(ex, "no move in AWAIT");
        r = game.onPlayerAction(c, addrs[s.currentActor], abi.encode(uint8(0), pid));
      } else {
        revert("unexpected phase");
      }
      gs = r.newGameState;
      phase = r.nextPhase;
      step++;
    }
    assertEq(uint256(phase), uint256(LobbyPhase.RESOLVED), "match did not resolve");
    return r.payout;
  }

  function _assertWinnerTakeAll(PayoutSplit memory p) internal pure {
    uint256 sum;
    uint256 winners;
    for (uint256 i = 0; i < p.shareBps.length; i++) {
      sum += p.shareBps[i];
      if (p.shareBps[i] == 10_000) winners++;
    }
    require(sum == 10_000, "shares != 10000");
    require(winners == 1, "not winner-take-all");
  }

  // ── full match (2/3/4 players) ───────────────────────────────────────────────

  function test_FullMatch_TwoPlayers() public {
    _assertWinnerTakeAll(_playMatch(2));
  }

  function test_FullMatch_ThreePlayers() public {
    _assertWinnerTakeAll(_playMatch(3));
  }

  function test_FullMatch_FourPlayers() public {
    _assertWinnerTakeAll(_playMatch(4));
  }

  // ── canStart bounds ─────────────────────────────────────────────────────────

  function test_CanStart_Bounds() public view {
    assertTrue(game.canStart(_ctx(_slice(four, 2), "")));
    assertTrue(game.canStart(_ctx(_slice(four, 4), "")));
    assertFalse(game.canStart(_ctx(_slice(four, 1), "")));
  }

  // ── initial state ─────────────────────────────────────────────────────────────

  function test_OnLobbyStart_OneActiveThreeBase() public view {
    PvpStepResult memory r = game.onLobbyStart(_ctx(_slice(four, 4), ""));
    LudoGame.LudoState memory s = game.decodeState(r.newGameState);
    assertEq(uint256(r.nextPhase), uint256(LobbyPhase.WAITING_RANDOMNESS));
    assertTrue(r.requestRandomnessNow);
    for (uint8 a = 0; a < 4; a++) {
      assertEq(s.progress[a * 4 + 0], int8(0)); // active
      for (uint8 i = 1; i < 4; i++) assertEq(s.progress[a * 4 + i], int8(-1)); // base
    }
  }

  // ── leaving base ────────────────────────────────────────────────────────────

  function test_LeaveBase_OnlyOnSix() public view {
    LudoGame.LudoState memory s = _freshState(4);
    s.progress[0] = 5; // free the start field
    uint8[] memory withThree = game.legalPieceIds(s, 0, 3);
    for (uint256 i = 0; i < withThree.length; i++) assertTrue(withThree[i] != 1); // base piece can't move
    uint8[] memory withSix = game.legalPieceIds(s, 0, 6);
    bool canLeave;
    for (uint256 i = 0; i < withSix.length; i++) if (withSix[i] == 1) canLeave = true;
    assertTrue(canLeave);
  }

  function test_LeaveBase_BlockedIfStartOccupied() public view {
    LudoGame.LudoState memory s = _freshState(4); // piece 0 on start (progress 0)
    uint8[] memory ids = game.legalPieceIds(s, 0, 6);
    assertEq(ids.length, 1); // only piece 0 can advance
    assertEq(uint256(ids[0]), 0);
  }

  // ── captures ──────────────────────────────────────────────────────────────────

  function test_Capture_SendsOpponentToBase() public {
    LudoGame.LudoState memory s = _freshState(4);
    s.progress[0] = 5; // seat 0 global 5
    s.progress[4] = 38; // seat 1 global (10+38)%40 = 8
    s.pendingRoll = 3;
    s.stage = 1; // AWAIT_MOVE
    s.currentActor = 0;
    s.deadline = uint64(block.timestamp + 100);
    // seat 0 piece 0: 5 -> 8 -> captures seat 1 piece 0
    LobbyContext memory c = _ctx(four, abi.encode(s));
    PvpStepResult memory r = game.onPlayerAction(c, four[0], abi.encode(uint8(0), uint8(0)));
    LudoGame.LudoState memory ns = game.decodeState(r.newGameState);
    assertEq(ns.progress[0], int8(8));
    assertEq(ns.progress[4], int8(-1)); // captured
  }

  // ── movement constraints ───────────────────────────────────────────────────

  function test_NoOvershoot_HomeColumn() public view {
    LudoGame.LudoState memory s = _freshState(4);
    s.progress[0] = 41;
    uint8[] memory ids = game.legalPieceIds(s, 0, 4); // 41+4 = 45 > 43
    for (uint256 i = 0; i < ids.length; i++) assertTrue(ids[i] != 0);
  }

  function test_CannotLandOnOwnPiece() public view {
    LudoGame.LudoState memory s = _freshState(4);
    s.progress[0] = 5;
    s.progress[1] = 8;
    uint8[] memory ids = game.legalPieceIds(s, 0, 3); // piece0 5->8 blocked by own piece1
    for (uint256 i = 0; i < ids.length; i++) assertTrue(ids[i] != 0);
  }

  // ── win / payout ────────────────────────────────────────────────────────────

  function test_Win_ResolvesWinnerTakeAll() public {
    LudoGame.LudoState memory s = _freshState(4);
    // seat 1 has three pieces parked in the home column (40,41,42) and the last still on the track;
    // moving it into the only free home cell (43) fills the column → all four home → win.
    s.progress[4] = 40;
    s.progress[5] = 41;
    s.progress[6] = 42;
    s.progress[7] = 38;
    s.currentActor = 1;
    s.pendingRoll = 5; // 38 -> 43 (last free home cell)
    s.stage = 1;
    s.deadline = uint64(block.timestamp + 100);
    LobbyContext memory c = _ctx(four, abi.encode(s));
    PvpStepResult memory r = game.onPlayerAction(c, four[1], abi.encode(uint8(0), uint8(3)));
    assertEq(uint256(r.nextPhase), uint256(LobbyPhase.RESOLVED));
    assertEq(r.payout.shareBps[1], 10_000);
    _assertWinnerTakeAll(r.payout);
  }

  // ── turn rules ────────────────────────────────────────────────────────────────

  function test_WrongTurn_Reverts() public {
    LudoGame.LudoState memory s = _freshState(4);
    s.pendingRoll = 3;
    s.stage = 1;
    s.currentActor = 0;
    s.deadline = uint64(block.timestamp + 100);
    LobbyContext memory c = _ctx(four, abi.encode(s));
    vm.expectRevert(LudoGame.Ludo__NotYourTurn.selector);
    game.onPlayerAction(c, four[1], abi.encode(uint8(0), uint8(0))); // not seat 0
  }

  function test_Skip_RevertsBeforeDeadline_WorksAfter() public {
    LudoGame.LudoState memory s = _freshState(4);
    s.progress[0] = 5;
    s.pendingRoll = 3;
    s.stage = 1;
    s.currentActor = 0;
    s.deadline = uint64(block.timestamp + 100);
    LobbyContext memory c = _ctx(four, abi.encode(s));

    vm.expectRevert(LudoGame.Ludo__SkipNotExpired.selector);
    game.onPlayerAction(c, four[1], abi.encode(uint8(1), uint8(0))); // SKIP too early

    vm.warp(block.timestamp + 200); // past the deadline
    PvpStepResult memory r = game.onPlayerAction(c, four[3], abi.encode(uint8(1), uint8(0))); // anyone may poke
    LudoGame.LudoState memory ns = game.decodeState(r.newGameState);
    assertEq(ns.progress[0], int8(8)); // best move auto-played (5 -> 8), player not forfeited
  }

  function test_MoveForeignPieceId_Reverts() public {
    // Current actor 0 tries pieceId 4 (== seat 1's piece 0 slot). Must be rejected, not applied.
    LudoGame.LudoState memory s = _freshState(4);
    s.progress[0] = 5; // seat 0 active
    s.progress[4] = 7; // seat 1 piece 0 on the track (a tempting foreign slot)
    s.pendingRoll = 3;
    s.stage = 1;
    s.currentActor = 0;
    s.deadline = uint64(block.timestamp + 100);
    LobbyContext memory c = _ctx(four, abi.encode(s));
    vm.expectRevert(LudoGame.Ludo__IllegalMove.selector);
    game.onPlayerAction(c, four[0], abi.encode(uint8(0), uint8(4))); // out-of-range pieceId
  }

  function test_SixGrantsExtraTurn() public {
    LudoGame.LudoState memory s = _freshState(4);
    s.progress[0] = 5;
    s.progress[1] = 12; // give ≥2 legal moves so AWAIT_MOVE, roll 6
    s.pendingRoll = 6;
    s.stage = 1;
    s.currentActor = 0;
    s.deadline = uint64(block.timestamp + 100);
    LobbyContext memory c = _ctx(four, abi.encode(s));
    PvpStepResult memory r = game.onPlayerAction(c, four[0], abi.encode(uint8(0), uint8(0)));
    LudoGame.LudoState memory ns = game.decodeState(r.newGameState);
    assertEq(ns.currentActor, 0); // a 6 keeps the same actor
    assertEq(uint256(r.nextPhase), uint256(LobbyPhase.WAITING_RANDOMNESS));
  }
}
