// Local stand-in for the Chain host + PvpGameFacet, for UNO. Simulates a PvP lobby system WITHOUT a
// chain: browse open lobbies, create one (others trickle in), join by code, set the per-turn timer,
// then play you (seat 0) vs bot-filled seats. Swap for the real penpal host when embedded in
// chain.wtf — see sdk/useHost.ts. Opponents are bot-controlled in this local demo.
import type { Hex } from "viem";
import type { PvpHostApiV1, PvpHostSnapshotV1, LobbySnapshot, LobbyPhaseName } from "@pvp-sdk";
import manifest from "../../public/game.manifest.json";
import { encodeUnoState, encodeConfig, decodeConfig, decodeAction, ACTION_PLAY, ACTION_DRAW, ACTION_ONU } from "../game/codec";
import { startMatch, step, botFor, toWire, applyOnuPenalty, type MockMatch } from "../game/runtime";

const addr = (s: string) => ("0x" + s.repeat(20)) as `0x${string}`;
const pad = (n: number) => ("0x" + n.toString(16).padStart(40, "0")) as `0x${string}`;
const YOU = addr("11");
// Distinct addresses, chosen so botName() hashes each to a DIFFERENT display name (single-char-repeated
// addresses like 0xaaaa… all collide on one name, which showed up as 3× "host Mia").
const BOTS = [pad(1), pad(2), pad(3)]; // fill empty seats at match start → Yuki, Omar, Zoe
const FAKE = [pad(4), pad(5), pad(6), pad(7), pad(8), pad(9)]; // other "players" → Ivan, Tara, Hugo, Nina, Mia, Leo
const GAME = "0x0000000000000000000000000000000000000Un0" as `0x${string}`;
const DECIMALS = 6;
const FEE_BPS = 500; // 5%
const HUMAN = 0; // your seat

// Pacing — unhurried so the player can read the table between moves and see whose turn it is.
const BOT_DELAY = 2400; // a bot's think time before each of its actions (deliberately unhurried)
const SKIP_PAUSE = 1100; // extra beat after a player is skipped, so you can see it land on them
const WIN_REVEAL = 2600; // hold the match view after the winning card lands (card fly-in + win flourish)
const DEAL_MS = 2100; // hold before the first turn so the opening deal animation finishes (client ~2.0s)
                         // before the leaderboard, so you SEE the last card on the pile
const FILL_MS = 2600; // a new "player" joins your open lobby this often
const AUTOSTART_MS = 2200; // after you join someone's lobby, the host starts it

const ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randCode = () => Array.from({ length: 4 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join("");
const HEX = "0123456789abcdef";
const randSeed = () =>
  ("0x" + Array.from({ length: 64 }, () => HEX[Math.floor(Math.random() * 16)]).join("")) as `0x${string}`;

interface LobbyRec {
  id: string; // doubles as the shareable join code
  creator: `0x${string}`;
  buyIn: string;
  maxPlayers: number;
  turnSec: number;
  players: `0x${string}`[];
  phase: LobbyPhaseName;
}

export class MockHost {
  private push: (s: PvpHostSnapshotV1) => void;
  private onNotice?: (msg: string) => void;
  private lobbies: LobbyRec[] = [];
  private match: MockMatch | null = null;
  private activeId: string | null = null; // lobby whose match is running
  private myLobbyId: string | null = null; // lobby I'm currently in (waiting or playing)
  private matchTimer: ReturnType<typeof setTimeout> | null = null;
  private lobbyTimer: ReturnType<typeof setTimeout> | null = null;
  private loopToken = 0;
  private balance = 100_000_000n; // YOUR wallet (100 USDC), updated on stake + win
  private paidOut = false; // guard so a win credits the wallet exactly once

  constructor(push: (s: PvpHostSnapshotV1) => void, onNotice?: (msg: string) => void) {
    this.push = push;
    this.onNotice = onNotice;
    this.ensureSeeds();
    queueMicrotask(() => this.emit());
  }

  // ── lobby list management ──────────────────────────────────────────────────

  private ensureSeeds() {
    const openOthers = this.lobbies.filter((l) => l.creator !== YOU && l.phase === "WAITING_FOR_PLAYERS");
    const seeds: Array<[string, number, number, `0x${string}`[]]> = [
      ["8000000", 4, 30, [FAKE[0], FAKE[1]]],
      ["25000000", 2, 45, [FAKE[2]]],
      ["5000000", 3, 20, [FAKE[3]]],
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
            this.lobbyTimer = setTimeout(() => this.start(rec.id), AUTOSTART_MS);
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
        this.onHumanAction(actionData);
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
        this.lobbyTimer = setTimeout(() => this.start(rec.id), 900);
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
    // Seat YOU first (seat 0 = human), then the others, then bots for any empty seats.
    const seats: `0x${string}`[] = [YOU, ...rec.players.filter((a) => a !== YOU)];
    let b = 0;
    while (seats.length < rec.maxPlayers) seats.push(BOTS[b++ % BOTS.length]);
    rec.players = seats.slice(0, rec.maxPlayers);
    rec.phase = "WAITING_PLAYER_ACTION";
    this.match = startMatch(rec.maxPlayers, rec.turnSec * 1000, randSeed());
    this.activeId = id;
    this.myLobbyId = id;
    // You stake your buy-in when the match starts; the net pot is credited back if you win.
    const stake = BigInt(rec.buyIn);
    this.balance = this.balance > stake ? this.balance - stake : 0n;
    this.paidOut = false;
    this.emit();
    // Hold before the first turn so the opening deal animation (client-side) plays out fully, then
    // refresh the deadline so the deal time doesn't eat into the first player's turn timer.
    this.matchTimer = setTimeout(() => {
      if (this.match) this.match.deadline = Date.now() + this.match.turnMs;
      this.loop();
    }, DEAL_MS);
  }

  private leave(_id?: string) {
    if (this.matchTimer) clearTimeout(this.matchTimer);
    if (this.lobbyTimer) clearTimeout(this.lobbyTimer);
    this.loopToken++;
    const rec = this.myLobby();
    if (rec) {
      if (rec.creator === YOU || this.activeId === rec.id) {
        this.lobbies = this.lobbies.filter((l) => l.id !== rec.id);
      } else {
        rec.players = rec.players.filter((a) => a !== YOU);
      }
    }
    this.match = null;
    this.activeId = null;
    this.myLobbyId = null;
    this.ensureSeeds();
    this.emit();
  }

  // ── match flow ──────────────────────────────────────────────────────────────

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

  /** The human submitted an action — apply it if it's their turn, then advance. */
  private onHumanAction(actionData: Hex) {
    const m = this.match;
    if (!m || m.winnerActor !== null) return;
    const { kind, index, color } = decodeAction(actionData);

    // "Call ONU" is valid at ANY time (even during opponents' turns), but only registers while you
    // actually hold a single card — that's the window you must remember to call in.
    if (kind === ACTION_ONU) {
      if (m.es.hands[HUMAN].length === 1) {
        m.calledOnu = true;
        this.emit();
      }
      return;
    }

    if (m.es.currentPlayer !== HUMAN || this.getPhase() !== "WAITING_PLAYER_ACTION") return;
    if (this.matchTimer) clearTimeout(this.matchTimer);
    if (kind === ACTION_PLAY) step(m, HUMAN, { type: "play", index, color: (color & 3) as 0 | 1 | 2 | 3 });
    else if (kind === ACTION_DRAW) step(m, HUMAN, { type: "draw" });
    else step(m, HUMAN, { type: "pass" });

    // ONU enforcement: emptying your hand only WINS if you called ONU in time. Otherwise the win is
    // voided, you draw 2 penalty cards and play continues — with a heads-up message.
    this.enforceOnu();
    this.emit();
    this.loop();
  }

  /**
   * ONU rule for YOU: emptying your hand only wins if you called ONU in time — otherwise void the win,
   * draw 2 penalty cards and play continues with a heads-up. Runs after EVERY human step (manual play
   * AND the idle auto-play), so you can't sneak a win by timing out. After any non-win it also clears
   * the call flag: reaching 1 card opens a fresh window you must call in again.
   */
  private enforceOnu() {
    const m = this.match;
    if (!m) return;
    if (m.winnerActor === HUMAN && !m.calledOnu) {
      applyOnuPenalty(m, HUMAN);
      this.onNotice?.("Du hast kein ONU gedrückt — 2 Strafkarten!");
    } else if (m.winnerActor !== HUMAN) {
      m.calledOnu = false;
    }
  }

  /** On the human's turn timeout, auto-resolve their turn (best play / draw + pass) and move on. */
  private humanTimeout() {
    const m = this.match;
    if (!m || m.winnerActor !== null || m.es.currentPlayer !== HUMAN) return;
    let guard = 0;
    while (m.es.currentPlayer === HUMAN && m.winnerActor === null && guard++ < 4) {
      step(m, HUMAN, botFor(m));
      this.enforceOnu(); // a forgotten ONU on the auto-played last card still triggers the penalty
    }
    this.emit();
    this.loop();
  }

  /** Drive the match: wait on the human, or play bot turns on a timer until it's the human's turn. */
  private loop() {
    const token = ++this.loopToken;
    const m = this.match;
    if (!m) return;
    if (m.winnerActor !== null) {
      this.revealWin(token);
      return;
    }

    if (m.es.currentPlayer === HUMAN) {
      // Your turn — wait for submitAction, with a soft timeout that auto-plays for you.
      // m.deadline is an epoch in MILLISECONDS (set in runtime), so subtract Date.now() directly.
      this.emit();
      const ms = Math.max(1000, Number(m.deadline) - Date.now());
      this.matchTimer = setTimeout(() => {
        if (token !== this.loopToken) return;
        this.humanTimeout();
      }, ms);
      return;
    }

    // Bot's turn — give it a short, visible "thinking" timer (so the turn-bar at its seat depletes and
    // you can see whose turn it is), then apply ONE action; loop() re-runs (a bot that drew then
    // plays/passes simply takes another scheduled step) until it's your turn again or someone wins.
    // After a skip we wait a little longer so the "skipped" flash lands on the affected player first.
    const delay = BOT_DELAY + (m.es.lastSkipped !== -1 ? SKIP_PAUSE : 0);
    m.deadline = Date.now() + delay;
    this.emit();
    this.matchTimer = setTimeout(() => {
      if (token !== this.loopToken || !this.match) return;
      step(m, m.es.currentPlayer, botFor(m));
      this.loop();
    }, delay);
  }

  /** Hold the match view after the winning card lands (so you see the last card on the pile + a win
   *  flourish), THEN switch to the leaderboard. The snapshot still carries the match `gameState` with
   *  `winner` set, so App stays on MatchScreen until resolveWin() flips the phase to RESOLVED. */
  private revealWin(token: number) {
    if (this.matchTimer) clearTimeout(this.matchTimer);
    this.emit(); // winning snapshot: card on the pile, winner set, still in the match view
    this.matchTimer = setTimeout(() => {
      if (token !== this.loopToken) return;
      this.resolveWin();
    }, WIN_REVEAL);
  }

  /** Settle a finished match: credit the net pot to YOUR wallet if you won, then mark RESOLVED. */
  private resolveWin() {
    if (!this.paidOut) {
      this.paidOut = true;
      const rec = this.activeRec();
      if (rec && this.match && this.match.winnerActor === HUMAN) {
        const pot = BigInt(rec.buyIn) * BigInt(rec.maxPlayers);
        this.balance += pot - (pot * BigInt(FEE_BPS)) / 10000n;
      }
    }
    this.setPhase("RESOLVED");
    this.emit();
  }

  // ── snapshot ──────────────────────────────────────────────────────────────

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
        gameState: isActive ? encodeUnoState(toWire(this.match!)) : undefined,
      },
    };
  }

  private snapshot(): PvpHostSnapshotV1 {
    return {
      apiVersion: 1,
      integration: { chainId: 8453, slug: "uno", gameAddress: GAME, manifest: manifest as never },
      wallet: { address: YOU, smartVaultAddress: YOU, status: "ready" },
      token: { symbol: "USDC", decimals: DECIMALS },
      balances: { smartVaultBalance: this.balance.toString() },
      protocol: { feeBps: FEE_BPS },
      lobbies: { items: this.lobbies.map((l) => this.lobbyToSnapshot(l)) },
      ui: { locale: "en", theme: "dark" },
    };
  }
}
