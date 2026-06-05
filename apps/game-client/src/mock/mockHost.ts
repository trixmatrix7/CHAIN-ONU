// Local stand-in for the Chain host + PvpGameFacet. Simulates a real PvP lobby system WITHOUT a
// chain: browse open lobbies, create one (others trickle in), join by code, customise round length,
// then play you (seat 0) vs bot-filled seats. Swap for the real penpal host when embedded in
// chain.wtf — see sdk/useHost.ts. Opponents are bot-controlled in this local demo.
import type { Hex } from "viem";
import type { PvpHostApiV1, PvpHostSnapshotV1, LobbySnapshot, LobbyPhaseName } from "@pvp-sdk";
import manifest from "../../public/game.manifest.json";
import { encodeLudoState, encodeConfig, decodeConfig, decodeAction, ACTION_MOVE } from "../game/codec";
import {
  startMatch,
  rollCurrent,
  beginAwaitMove,
  passTurn,
  clearRoll,
  playerMove,
  bestPieceForCurrent,
  toLudoState,
  type MockMatch,
} from "../game/runtime";

const addr = (s: string) => ("0x" + s.repeat(20)) as `0x${string}`;
const YOU = addr("11");
const BOTS = [addr("22"), addr("33"), addr("44")]; // fill empty seats at match start
const FAKE = [addr("aa"), addr("bb"), addr("cc"), addr("dd"), addr("ee"), addr("ff")]; // other "players"
const GAME = "0x0000000000000000000000000000000000000Lud" as `0x${string}`;
const DECIMALS = 6;
const FEE_BPS = 500; // 5%

// Pacing — deliberately unhurried so the player sees the roll, then their options, then moves.
const BOT_ROLL_DELAY = 1300;
const ROLL_REVEAL_MS = 2300;
const BOT_MOVE_DELAY = 1700;
const FILL_MS = 2600; // a new "player" joins your open lobby this often
const AUTOSTART_MS = 2200; // after you join someone's lobby, the host starts it

// Opening roll-off pacing — dice stop one after another for suspense (must match RollOffOverlay).
const RO_FIRST = 1700; // all dice spin, first stops here
const RO_STEP = 950; // gap between each subsequent stop
const RO_REVEAL = 700; // pause after the last stop before the round result
const RO_TIE_HOLD = 1500; // "it's a tie — roll again" pause between rounds
const RO_HOLD = 1900; // how long the winner is shown
const roundMs = (k: number) => RO_FIRST + (k - 1) * RO_STEP + RO_REVEAL;
const rolloffMs = (rounds: RollOffRound[]) =>
  rounds.reduce((s, r) => s + roundMs(r.actors.length), 0) + (rounds.length - 1) * RO_TIE_HOLD + RO_HOLD;
const ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randCode = () => Array.from({ length: 4 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join("");

/** One throw round: the seats still in contention and the die each of them rolled (parallel arrays). */
export interface RollOffRound {
  actors: number[];
  rolls: number[];
}
/** Opening roll-off: one or more rounds (ties re-roll) and the final winning actor index. */
export interface RollOff {
  id: number;
  rounds: RollOffRound[];
  winner: number;
}

interface LobbyRec {
  id: string; // doubles as the shareable join code
  creator: `0x${string}`;
  buyIn: string;
  maxPlayers: number;
  turnSec: number; // round length
  players: `0x${string}`[];
  phase: LobbyPhaseName;
}

export class MockHost {
  private push: (s: PvpHostSnapshotV1) => void;
  private lobbies: LobbyRec[] = [];
  private match: MockMatch | null = null;
  private activeId: string | null = null; // lobby whose match is running
  private myLobbyId: string | null = null; // lobby I'm currently in (waiting or playing)
  private matchTimer: ReturnType<typeof setTimeout> | null = null;
  private lobbyTimer: ReturnType<typeof setTimeout> | null = null;
  private loopToken = 0;
  private onRolloff?: (r: RollOff | null) => void;
  private rolloffId = 0;
  private rolloffHold = false; // true during the opening roll-off (no rolling yet)
  private balance = 100_000_000n; // YOUR wallet (100 USDC), updated on stake + win
  private paidOut = false; // guard so a win credits the wallet exactly once

  constructor(push: (s: PvpHostSnapshotV1) => void, onRolloff?: (r: RollOff | null) => void) {
    this.push = push;
    this.onRolloff = onRolloff;
    this.ensureSeeds();
    queueMicrotask(() => this.emit());
  }

  // ── lobby list management ──────────────────────────────────────────────────

  private ensureSeeds() {
    const openOthers = this.lobbies.filter((l) => l.creator !== YOU && l.phase === "WAITING_FOR_PLAYERS");
    const seeds: Array<[string, number, number, `0x${string}`[]]> = [
      ["8000000", 4, 30, [FAKE[0], FAKE[1]]],
      ["25000000", 2, 60, [FAKE[2]]],
      ["5000000", 3, 15, [FAKE[3]]],
    ];
    for (let i = openOthers.length; i < seeds.length; i++) {
      const [buyIn, maxPlayers, turnSec, players] = seeds[i];
      this.lobbies.push({
        id: randCode(),
        creator: players[0],
        buyIn,
        maxPlayers,
        turnSec,
        players: [...players],
        phase: "WAITING_FOR_PLAYERS",
      });
    }
  }

  private find(id: string) {
    const up = id.trim().toUpperCase();
    return this.lobbies.find((l) => l.id === up);
  }

  private myLobby() {
    return this.lobbies.find((l) => l.id === this.myLobbyId);
  }

  api(): PvpHostApiV1 {
    return {
      createLobby: async ({ buyIn, maxPlayers, config }) => {
        const rec: LobbyRec = {
          id: randCode(),
          creator: YOU,
          buyIn,
          maxPlayers: Math.min(Math.max(maxPlayers, 2), 4),
          turnSec: decodeConfig(config),
          players: [YOU],
          phase: "WAITING_FOR_PLAYERS",
        };
        this.lobbies.unshift(rec);
        this.myLobbyId = rec.id;
        this.scheduleFill();
        this.emit();
        return { lobbyId: rec.id, transactionHash: "0xmock" as Hex };
      },
      joinLobby: async ({ lobbyId }) => {
        const rec = this.find(lobbyId);
        if (rec && rec.phase === "WAITING_FOR_PLAYERS" && !rec.players.includes(YOU) && rec.players.length < rec.maxPlayers) {
          rec.players.push(YOU);
          this.myLobbyId = rec.id;
          if (rec.creator !== YOU && rec.players.length >= 2) {
            this.lobbyTimer = setTimeout(() => this.start(rec.id), AUTOSTART_MS); // host kicks it off
          }
          this.emit();
        }
        return { transactionHash: "0xmock" as Hex };
      },
      leaveLobby: async ({ lobbyId }) => {
        this.leave(lobbyId);
        return { transactionHash: "0xmock" as Hex };
      },
      startLobby: async ({ lobbyId }) => {
        this.start(lobbyId);
        return { transactionHash: "0xmock" as Hex };
      },
      submitAction: async ({ actionData }) => {
        const { kind, pieceId } = decodeAction(actionData);
        if (this.match && this.getPhase() === "WAITING_PLAYER_ACTION" && this.match.es.currentSeatIndex === 0) {
          if (this.matchTimer) clearTimeout(this.matchTimer);
          playerMove(this.match, kind === ACTION_MOVE ? pieceId : (bestPieceForCurrent(this.match) ?? 0));
          this.setPhase("WAITING_RANDOMNESS");
          this.loop();
        }
        return { transactionHash: "0xmock" as Hex };
      },
      cancelLobby: async ({ lobbyId }) => {
        this.leave(lobbyId);
        return { transactionHash: "0xmock" as Hex };
      },
    };
  }

  /** Trickle fake players into MY open lobby; auto-start when it fills. */
  private scheduleFill() {
    if (this.lobbyTimer) clearTimeout(this.lobbyTimer);
    const tick = () => {
      const rec = this.myLobby();
      if (!rec || rec.creator !== YOU || rec.phase !== "WAITING_FOR_PLAYERS") return;
      if (rec.players.length < rec.maxPlayers) {
        const taken = new Set(rec.players);
        const next = FAKE.find((a) => !taken.has(a));
        if (next) rec.players.push(next);
        this.emit();
      }
      if (rec.players.length >= rec.maxPlayers) {
        this.lobbyTimer = setTimeout(() => this.start(rec.id), 900); // full → auto-start
      } else {
        this.lobbyTimer = setTimeout(tick, FILL_MS);
      }
    };
    this.lobbyTimer = setTimeout(tick, FILL_MS);
  }

  private start(id: string) {
    const rec = this.find(id);
    if (!rec || this.activeId || rec.phase !== "WAITING_FOR_PLAYERS") return;
    if (this.lobbyTimer) clearTimeout(this.lobbyTimer);
    // Seat YOU first (so seat 0 is the human), then the others, then bots for any empty seats.
    const seats: `0x${string}`[] = [YOU, ...rec.players.filter((a) => a !== YOU)];
    let b = 0;
    while (seats.length < rec.maxPlayers) seats.push(BOTS[b++ % BOTS.length]);
    rec.players = seats.slice(0, rec.maxPlayers);
    rec.phase = "WAITING_RANDOMNESS";
    this.match = startMatch(rec.maxPlayers, rec.turnSec * 1000);
    this.activeId = id;
    this.myLobbyId = id;
    // You stake your buy-in when the match starts; the net pot is credited back if you win.
    const stake = BigInt(rec.buyIn);
    this.balance = this.balance > stake ? this.balance - stake : 0n;
    this.paidOut = false;

    // Opening roll-off: everyone throws; the highest starts. On a tie for the highest, ONLY the tied
    // players throw again, repeating until a single clear winner remains.
    const n = rec.maxPlayers;
    const rounds: RollOffRound[] = [];
    let contenders = Array.from({ length: n }, (_, i) => i);
    let winner = contenders[0];
    while (true) {
      const rolls = contenders.map(() => 1 + Math.floor(Math.random() * 6));
      rounds.push({ actors: [...contenders], rolls });
      const max = Math.max(...rolls);
      const top = contenders.filter((_, i) => rolls[i] === max);
      if (top.length === 1) {
        winner = top[0];
        break;
      }
      contenders = top; // tie → exactly these players re-roll
    }
    this.match.es.currentSeatIndex = winner;
    this.rolloffHold = true;
    this.onRolloff?.({ id: ++this.rolloffId, rounds, winner });
    this.emit();
    this.matchTimer = setTimeout(() => {
      this.rolloffHold = false;
      this.loop(); // first real turn = the roll-off winner
    }, rolloffMs(rounds) + 250);
  }

  private leave(_id?: string) {
    if (this.matchTimer) clearTimeout(this.matchTimer);
    if (this.lobbyTimer) clearTimeout(this.lobbyTimer);
    this.loopToken++;
    const rec = this.myLobby();
    if (rec) {
      if (rec.creator === YOU || this.activeId === rec.id) {
        this.lobbies = this.lobbies.filter((l) => l.id !== rec.id); // tear my lobby / finished match down
      } else {
        rec.players = rec.players.filter((a) => a !== YOU); // just hop out of someone else's
      }
    }
    this.match = null;
    this.activeId = null;
    this.myLobbyId = null;
    this.rolloffHold = false;
    this.onRolloff?.(null);
    this.ensureSeeds();
    this.emit();
  }

  // ── match flow (operates on the active lobby) ───────────────────────────────

  private activeRec() {
    return this.lobbies.find((l) => l.id === this.activeId);
  }
  private getPhase(): LobbyPhaseName {
    return this.activeRec()?.phase ?? "NONE";
  }
  private setPhase(p: LobbyPhaseName) {
    const r = this.activeRec();
    if (r) r.phase = p;
  }

  /** Human pressed "Roll the dice" — only valid when it's their turn to roll (local demo only). */
  roll = () => {
    if (this.rolloffHold) return; // not until the opening roll-off finishes
    if (this.match && this.getPhase() === "WAITING_RANDOMNESS" && this.match.es.currentSeatIndex === 0) {
      if (this.matchTimer) clearTimeout(this.matchTimer);
      this.resolveRoll();
    }
  };

  /** One randomness step, staged so the number is REVEALED first, then resolved. */
  private resolveRoll() {
    const m = this.match;
    if (!m) return;
    const token = this.loopToken;
    const { die, moves } = rollCurrent(m);
    this.setPhase("WAITING_RANDOMNESS"); // stage ROLLING + lastRoll>0 ⇒ "rolled a N" reveal
    this.emit();

    const isHuman = m.es.currentSeatIndex === 0;
    this.matchTimer = setTimeout(() => {
      if (token !== this.loopToken || !this.match) return;
      if (moves.length === 0) {
        passTurn(m, die); // no legal move → next actor
        this.setPhase("WAITING_RANDOMNESS");
        this.loop();
      } else if (moves.length === 1 && !isHuman) {
        // Only bots auto-apply a forced single move — the human always taps their piece.
        beginAwaitMove(m, die);
        playerMove(m, moves[0].pieceId);
        if (m.winnerActor !== null) {
          this.resolveWin();
          return;
        }
        this.setPhase("WAITING_RANDOMNESS");
        this.loop();
      } else {
        beginAwaitMove(m, die); // human (any count) or bot with ≥2 → choose
        this.setPhase("WAITING_PLAYER_ACTION");
        this.loop();
      }
    }, ROLL_REVEAL_MS);
  }

  /** Settle a finished match: credit the net pot to YOUR wallet if you won, then mark RESOLVED. */
  private resolveWin() {
    if (!this.paidOut) {
      this.paidOut = true;
      const rec = this.activeRec();
      if (rec && this.match && this.match.winnerActor === 0) {
        const pot = BigInt(rec.buyIn) * BigInt(rec.maxPlayers);
        this.balance += pot - (pot * BigInt(FEE_BPS)) / 10000n; // net payout (pot − 5% fee)
      }
    }
    this.setPhase("RESOLVED");
    this.emit();
  }

  private loop() {
    const token = ++this.loopToken;
    const m = this.match;
    if (!m) return;
    if (m.winnerActor !== null) {
      this.resolveWin();
      return;
    }

    if (this.getPhase() === "WAITING_RANDOMNESS") {
      clearRoll(m);
      this.emit();
      if (m.es.currentSeatIndex === 0) return; // wait for the human to press Roll
      this.matchTimer = setTimeout(() => {
        if (token !== this.loopToken) return;
        this.resolveRoll();
      }, BOT_ROLL_DELAY);
      return;
    }

    if (this.getPhase() === "WAITING_PLAYER_ACTION") {
      this.emit();
      const isYou = m.es.currentSeatIndex === 0;
      this.matchTimer = setTimeout(
        () => {
          if (token !== this.loopToken || !this.match) return;
          playerMove(this.match, bestPieceForCurrent(this.match) ?? 0);
          this.setPhase("WAITING_RANDOMNESS");
          this.loop();
        },
        isYou ? m.turnMs : BOT_MOVE_DELAY,
      );
    }
  }

  // ── snapshot ────────────────────────────────────────────────────────────────

  private emit() {
    this.push(this.snapshot());
  }

  private lobbyToSnapshot(rec: LobbyRec): LobbySnapshot {
    const isActive = rec.id === this.activeId && !!this.match;
    const potBig = BigInt(rec.buyIn) * BigInt(rec.maxPlayers);
    let payout: LobbySnapshot["payout"];
    if (rec.phase === "RESOLVED" && this.match && this.match.winnerActor !== null) {
      const w = this.match.winnerActor;
      const fee = (potBig * BigInt(FEE_BPS)) / 10000n;
      const dist = potBig - fee;
      payout = {
        players: rec.players,
        shareBps: rec.players.map((_, i) => (i === w ? 10000 : 0)),
        amounts: rec.players.map((_, i) => (i === w ? dist.toString() : "0")),
        feeAmount: fee.toString(),
      };
    }
    return {
      lobbyId: rec.id,
      gameAddress: GAME,
      creator: rec.creator,
      phaseName: rec.phase,
      buyIn: rec.buyIn,
      pot: potBig.toString(),
      protocolFeeBps: FEE_BPS,
      maxPlayers: rec.maxPlayers,
      players: rec.players.map((address) => ({ address, isYou: address === YOU })),
      isResolved: rec.phase === "RESOLVED",
      lastEventTimestamp: Date.now(),
      payout,
      raw: {
        config: encodeConfig(rec.turnSec),
        gameState: isActive ? encodeLudoState(toLudoState(this.match!)) : undefined,
      },
    };
  }

  private snapshot(): PvpHostSnapshotV1 {
    return {
      apiVersion: 1,
      integration: { chainId: 8453, slug: "ludo", gameAddress: GAME, manifest: manifest as never },
      wallet: { address: YOU, smartVaultAddress: YOU, status: "ready" },
      token: { symbol: "USDC", decimals: DECIMALS },
      balances: { smartVaultBalance: this.balance.toString() },
      protocol: { feeBps: FEE_BPS },
      lobbies: { items: this.lobbies.map((l) => this.lobbyToSnapshot(l)) },
      ui: { locale: "en", theme: "dark" },
    };
  }
}
