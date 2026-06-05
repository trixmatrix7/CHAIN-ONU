import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits } from "viem";
import type { PvpHostApiV1, PvpHostSnapshotV1, LobbySnapshot } from "@pvp-sdk";
import type { RollOff } from "../mock/mockHost";
import { Surface, Pill, Button, Stat, MuteToggle, Dice } from "./kit";
import { BoardCanvas } from "./BoardCanvas";
import { Sound } from "../sound/sounds";
import {
  decodeLudoState,
  encodeAction,
  encodeConfig,
  decodeConfig,
  ACTION_MOVE,
  ACTION_SKIP,
  STAGE_AWAIT_MOVE,
  type LudoState,
} from "../game/codec";
import { legalPieceIds, isYourTurn, piecesHome } from "../game/clientRules";
import { armColorForActor, COLOR_HEX } from "../pixi/boardLayout";

const fmt = (raw?: string, dec = 6) => (raw ? Number(formatUnits(BigInt(raw), dec)).toLocaleString() : "0");
const hexColor = (c: string) => "#" + COLOR_HEX[c as keyof typeof COLOR_HEX].toString(16).padStart(6, "0");
// Realistic opponent names, picked deterministically per address so they stay stable.
const BOT_NAMES = [
  "Mia", "Leo", "Nora", "Finn", "Luca", "Emma", "Jonas", "Sara",
  "Ben", "Lia", "Theo", "Mara", "Nico", "Ela", "Kai", "Ada",
  "Ravi", "Yuki", "Omar", "Zoe", "Ivan", "Tara", "Hugo", "Nina",
];
function botName(addr?: string): string {
  if (!addr) return "Player";
  let h = 0;
  for (let i = 0; i < addr.length; i++) h = (h * 31 + addr.charCodeAt(i)) >>> 0;
  return BOT_NAMES[h % BOT_NAMES.length];
}
/** Names for all players in a lobby: your chosen name + stable opponent names, de-duplicated so no
 * two players in the same match share a name (collisions bump to the next free name). */
function buildNames(players: Array<{ address?: string; isYou?: boolean }>, youName: string): string[] {
  const used = new Set<string>();
  return players.map((p) => {
    if (p?.isYou) {
      used.add(youName);
      return youName;
    }
    let n = botName(p?.address);
    if (used.has(n)) {
      const start = BOT_NAMES.indexOf(n);
      for (let k = 1; k <= BOT_NAMES.length; k++) {
        const cand = BOT_NAMES[(start + k) % BOT_NAMES.length];
        if (!used.has(cand)) {
          n = cand;
          break;
        }
      }
    }
    used.add(n);
    return n;
  });
}

/** Selectable character skins (Mini Characters, CC0). Files in /assets/3d/chars + previews. */
export const SKINS = ["male-a", "male-b", "male-c", "female-a", "female-b", "female-c"];
const skinLabel = (s: string) => s.replace("-", " ").replace(/\b\w/g, (c) => c.toUpperCase());
const ROUND_LENGTHS = [5, 10, 20]; // seconds per turn ("round length")
type MapInfo = { key: string; label: string; swatch: string; sky: string; ground: string; peak: string; desc: string };
const MAPS: MapInfo[] = [
  { key: "meadow", label: "Meadow", swatch: "#4caf50", sky: "#bfe3ff", ground: "#4caf50", peak: "#9aa6b2", desc: "Sunny green hills" },
  { key: "snow", label: "Snow", swatch: "#dbe7f5", sky: "#cfe5ff", ground: "#e7f0fb", peak: "#a9c4e6", desc: "Frozen lake & pines" },
  { key: "desert", label: "Desert", swatch: "#e3c486", sky: "#ffe6ad", ground: "#e3c486", peak: "#c79a52", desc: "Sunbaked dunes & cacti" },
  { key: "tropical", label: "Tropical", swatch: "#1f93c4", sky: "#aef0ff", ground: "#36b06a", peak: "#1f93c4", desc: "Island in a turquoise sea" },
  { key: "autumn", label: "Autumn", swatch: "#c0813a", sky: "#ffd6a0", ground: "#7fae46", peak: "#c0813a", desc: "Golden autumn woods" },
  { key: "graveyard", label: "Spooky", swatch: "#6a7a8a", sky: "#2b3340", ground: "#46525e", peak: "#6a7a8a", desc: "Foggy graveyard at night" },
];

/** What the desktop hover-preview window is currently showing. */
type Preview = { kind: "skin"; key: string } | { kind: "map"; key: string };

function SkinPicker({
  skin,
  setSkin,
  onHover,
}: {
  skin: string;
  setSkin: (s: string) => void;
  onHover?: (p: Preview | null) => void;
}) {
  return (
    <div className="col" style={{ gap: 8 }}>
      <span className="muted">Your character:</span>
      <div className="row" style={{ gap: 8 }}>
        {SKINS.map((s) => (
          <button
            key={s}
            className={`skin-chip${skin === s ? " active" : ""}`}
            title={skinLabel(s)}
            onMouseEnter={() => onHover?.({ kind: "skin", key: s })}
            onMouseLeave={() => onHover?.(null)}
            onClick={() => {
              setSkin(s);
              Sound.play("click");
            }}
          >
            <img src={`/assets/chars-preview/${s}.png`} alt={skinLabel(s)} width={42} height={42} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Desktop-only floating preview window for the hovered character or map. */
function LobbyPreview({ preview }: { preview: Preview }) {
  if (preview.kind === "skin") {
    return (
      <div className="lobby-preview">
        <img className="preview-char" src={`/assets/chars-preview/${preview.key}.png`} alt={skinLabel(preview.key)} />
        <div className="preview-label">{skinLabel(preview.key)}</div>
      </div>
    );
  }
  const m = MAPS.find((x) => x.key === preview.key) ?? MAPS[0];
  return (
    <div className="lobby-preview">
      <div className="preview-scene" style={{ background: `linear-gradient(180deg, ${m.sky} 0%, ${m.sky} 52%, ${m.ground} 52%, ${m.ground} 100%)` }}>
        <span className="preview-sun" />
        <span className="preview-peak preview-peak-l" style={{ borderBottomColor: m.peak }} />
        <span className="preview-peak preview-peak-r" style={{ borderBottomColor: m.peak }} />
        <span className="preview-disk" style={{ background: m.ground }} />
      </div>
      <div className="preview-label">{m.label}</div>
      <div className="preview-desc">{m.desc}</div>
    </div>
  );
}

/** Lobby browser: create a lobby, join by code, or join an open one. */
export function LobbyBrowser({
  hostApi,
  snapshot,
  skin,
  setSkin,
  name,
  setName,
  theme,
  setTheme,
}: {
  hostApi: PvpHostApiV1;
  snapshot: PvpHostSnapshotV1;
  skin: string;
  setSkin: (s: string) => void;
  name: string;
  setName: (n: string) => void;
  theme: string;
  setTheme: (t: string) => void;
}) {
  const dec = snapshot.token.decimals ?? 6;
  const sym = snapshot.token.symbol ?? "USDC";
  const defaultBuyIn = snapshot.integration.manifest.lobby.defaultBuyIn ?? "10000000";

  const balance = Number(formatUnits(BigInt(snapshot.balances.smartVaultBalance ?? "0"), dec));
  const [creating, setCreating] = useState(false);
  const [seats, setSeats] = useState(4);
  const [turnSec, setTurnSec] = useState(10); // default to a value present in ROUND_LENGTHS
  const [bet, setBet] = useState(Number(formatUnits(BigInt(defaultBuyIn), dec)) || 10); // custom buy-in in USDC
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null); // desktop hover preview

  const buyIn = String(Math.round(bet * 10 ** dec)); // USDC → base units
  const betValid = bet > 0 && bet <= balance;

  const open = snapshot.lobbies.items.filter(
    (l) => l.phaseName === "WAITING_FOR_PLAYERS" && !l.players.some((p) => p.isYou),
  );

  const create = async () => {
    if (!betValid) return;
    Sound.preload();
    Sound.play("click");
    setBusy(true);
    await hostApi.createLobby({ buyIn, maxPlayers: seats, config: encodeConfig(turnSec) });
  };
  const join = async (id: string) => {
    Sound.preload();
    Sound.play("click");
    await hostApi.joinLobby({ lobbyId: id });
  };

  const BET_PRESETS = [5, 10, 25, 100];

  return (
    <div className="screen lobby-screen">
      <div className="lobby-bg" aria-hidden />
      <div className="col" style={{ width: "100%", maxWidth: 560, position: "relative", zIndex: 1 }}>
        {/* Chain Ludo brand header */}
        <div className="brand">
          <div className="brand-mark">
            <span className="brand-die">⚂</span>
            <h1 className="brand-word">
              CHAIN<span className="brand-accent">LUDO</span>
            </h1>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Pill color="var(--accent)">
              {fmt(snapshot.balances.smartVaultBalance, dec)} {sym}
            </Pill>
            <MuteToggle />
          </div>
        </div>
        <div className="brand-tagline">On-chain Ludo. Winner takes the pot. Own the outcome.</div>

        {preview && <LobbyPreview preview={preview} />}

        <Surface>
          <div className="col">

            <div className="col" style={{ gap: 6 }}>
              <span className="muted">Your name</span>
              <input
                className="name-input"
                value={name}
                maxLength={14}
                placeholder="Pick a display name"
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <SkinPicker skin={skin} setSkin={setSkin} onHover={setPreview} />

            <div className="col" style={{ gap: 6 }}>
              <span className="muted">Map</span>
              <div className="row" style={{ gap: 6 }}>
                {MAPS.map((m) => (
                  <button
                    key={m.key}
                    className={`map-chip${theme === m.key ? " active" : ""}`}
                    onMouseEnter={() => setPreview({ kind: "map", key: m.key })}
                    onMouseLeave={() => setPreview(null)}
                    onClick={() => {
                      setTheme(m.key);
                      Sound.play("click");
                    }}
                  >
                    <span className="swatch" style={{ background: m.swatch }} />
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Create lobby */}
            {!creating ? (
              <div className="row" style={{ gap: 10, marginTop: 4 }}>
                <Button size="lg" onClick={() => { setCreating(true); Sound.play("click"); }}>
                  Create lobby
                </Button>
              </div>
            ) : (
              <div className="lobby-form col" style={{ gap: 10 }}>
                <div className="row" style={{ gap: 16 }}>
                  <div className="col" style={{ gap: 6 }}>
                    <span className="muted">Players</span>
                    <div className="row" style={{ gap: 6 }}>
                      {[2, 3, 4].map((n) => (
                        <Button key={n} variant={seats === n ? "primary" : "ghost"} onClick={() => setSeats(n)}>
                          {n}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="col" style={{ gap: 6 }}>
                    <span className="muted">Round length</span>
                    <div className="row" style={{ gap: 6 }}>
                      {ROUND_LENGTHS.map((s) => (
                        <Button key={s} variant={turnSec === s ? "primary" : "ghost"} onClick={() => setTurnSec(s)}>
                          {s}s
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="col" style={{ gap: 6 }}>
                  <span className="muted">Buy-in per player ({sym}) · balance {balance.toLocaleString()}</span>
                  <div className="row" style={{ gap: 8 }}>
                    <div className="bet-field">
                      <input
                        className="bet-input"
                        type="number"
                        min={0}
                        step={1}
                        value={bet}
                        onChange={(e) => setBet(Math.max(0, Number(e.target.value) || 0))}
                      />
                      <span className="bet-suffix">{sym}</span>
                    </div>
                    {BET_PRESETS.map((b) => (
                      <Button key={b} variant={bet === b ? "primary" : "ghost"} onClick={() => setBet(b)}>
                        {b}
                      </Button>
                    ))}
                  </div>
                  <span className="muted" style={{ fontSize: 12 }}>
                    Pot if full: {(bet * seats).toLocaleString()} {sym} · winner gets {(bet * seats * 0.95).toLocaleString()} {sym} (after 5% fee)
                  </span>
                </div>
                <div className="row" style={{ gap: 10, marginTop: 4 }}>
                  <Button size="lg" onClick={create} disabled={busy || !betValid}>
                    Create &amp; open lobby
                  </Button>
                  <Button variant="ghost" onClick={() => setCreating(false)}>
                    Cancel
                  </Button>
                </div>
                {!betValid && (
                  <span className="muted" style={{ color: "var(--red)" }}>
                    {bet <= 0 ? "Enter a buy-in above 0." : `Buy-in exceeds your balance (${balance.toLocaleString()} ${sym}).`}
                  </span>
                )}
              </div>
            )}

            {/* Join by code */}
            <div className="col" style={{ gap: 6, marginTop: 4 }}>
              <span className="muted">Join by code</span>
              <div className="row" style={{ gap: 8 }}>
                <input
                  className="code-input"
                  value={code}
                  maxLength={4}
                  placeholder="e.g. K7Q2"
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
                <Button onClick={() => join(code)} disabled={code.trim().length < 3}>
                  Join
                </Button>
              </div>
            </div>
          </div>
        </Surface>

        {/* Open lobbies */}
        <Surface>
          <div className="col" style={{ gap: 8 }}>
            <span className="muted">Open lobbies ({open.length})</span>
            {open.length === 0 && <span className="muted">No open lobbies — create one above.</span>}
            {open.map((l) => (
              <div key={l.lobbyId} className="lobby-row">
                <span className="lobby-code">{l.lobbyId}</span>
                <span className="col" style={{ gap: 2 }}>
                  <span style={{ fontWeight: 700 }}>
                    {l.players.length}/{l.maxPlayers} players · {fmt(l.buyIn, dec)} {sym}
                  </span>
                  <span className="muted">
                    host {botName(l.creator)} · {decodeConfig(l.raw.config)}s/turn
                  </span>
                </span>
                <Button onClick={() => join(l.lobbyId)}>Join</Button>
              </div>
            ))}
          </div>
        </Surface>
      </div>
    </div>
  );
}

/** Waiting room for the lobby you're in: shareable code, seats, start / leave. */
export function WaitingRoom({
  hostApi,
  snapshot,
  lobby,
  youName,
}: {
  hostApi: PvpHostApiV1;
  snapshot: PvpHostSnapshotV1;
  lobby: LobbySnapshot;
  youName: string;
}) {
  const dec = snapshot.token.decimals ?? 6;
  const sym = snapshot.token.symbol ?? "USDC";
  const max = lobby.maxPlayers ?? 4;
  const turnSec = decodeConfig(lobby.raw.config);
  const youAddr = lobby.players.find((p) => p.isYou)?.address;
  const isCreator = !!youAddr && lobby.creator === youAddr;
  const seatColors = ["red", "yellow", "green", "blue"] as const;
  const names = buildNames(lobby.players, youName);

  const start = async () => {
    Sound.play("click");
    await hostApi.startLobby({ lobbyId: lobby.lobbyId });
  };
  const leave = async () => {
    Sound.play("click");
    await hostApi.leaveLobby({ lobbyId: lobby.lobbyId });
  };

  return (
    <div className="screen">
      <div className="col center" style={{ maxWidth: 460 }}>
        <Surface>
          <div className="col center">
            <span className="muted">Share this code to invite players</span>
            <div className="lobby-code-big">{lobby.lobbyId}</div>
            <div className="row" style={{ marginTop: 6 }}>
              <Stat label="Buy-in" value={`${fmt(lobby.buyIn, dec)} ${sym}`} />
              <Stat label="Pot" value={`${fmt(lobby.pot, dec)} ${sym}`} color="var(--accent)" />
              <Stat label="Round" value={`${turnSec}s`} />
            </div>

            <div className="seat-grid" style={{ marginTop: 12 }}>
              {Array.from({ length: max }, (_, i) => {
                const p = lobby.players[i];
                const color = hexColor(seatColors[i]);
                return (
                  <div key={i} className={`seat${p ? " filled" : ""}`} style={p ? { borderColor: color } : undefined}>
                    <span className="swatch" style={{ background: color }} />
                    {p ? names[i] : "Waiting…"}
                  </div>
                );
              })}
            </div>

            <span className="muted" style={{ marginTop: 8 }}>
              {isCreator
                ? "Start when ready — empty seats are filled by bots (local demo)."
                : "Waiting for the host to start…"}
            </span>

            <div className="row" style={{ marginTop: 12 }}>
              {isCreator && (
                <Button size="lg" onClick={start} disabled={(lobby.players.length ?? 0) < 1}>
                  Start game
                </Button>
              )}
              <Button variant="ghost" onClick={leave}>
                Leave
              </Button>
            </div>
          </div>
        </Surface>
      </div>
    </div>
  );
}

/** One card per player in the right rail: color, name, home progress, and live status when active. */
function PlayerPanel({
  actor,
  state,
  name,
  isYou,
  active,
  rolling,
  awaitingMove,
}: {
  actor: number;
  state: LudoState;
  name: string;
  isYou?: boolean;
  active: boolean;
  rolling: boolean;
  awaitingMove: boolean;
}) {
  const color = armColorForActor(state.numPlayers, actor);
  const home = piecesHome(state, actor);
  const base = actor * 4;
  const status = active ? (rolling ? "Rolling…" : awaitingMove ? (isYou ? "Your move" : "Choosing…") : "") : "";

  return (
    <div className={`player-panel${active ? " active" : ""}${!active ? " dimmed" : ""}`}>
      <div className="player-top">
        <span className="player-id">
          <span className="swatch" style={{ background: hexColor(color) }} />
          {name}
          {isYou && <span className="you-tag">you</span>}
        </span>
        <span className="player-home">{home}/4 home</span>
      </div>
      <div className="pieces">
        {[0, 1, 2, 3].map((i) => {
          const prog = state.progress[base + i];
          const atHome = prog >= 40;
          const onTrack = prog >= 0 && prog < 40;
          return (
            <span
              key={i}
              className="pip"
              style={{
                background: atHome ? hexColor(color) : onTrack ? "var(--surface-2)" : "transparent",
                borderColor: atHome ? hexColor(color) : "var(--line)",
              }}
            />
          );
        })}
      </div>
      {status && <span className="player-status">{status}</span>}
    </div>
  );
}

/** Opening "who starts" sequence: each round the dice spin then STOP one after another for suspense.
 * If the top roll is tied, only the tied players roll again, round after round, until one wins.
 * Timing must match the mock's rolloffMs() so the first real turn waits for it. */
const RO_FIRST = 1700; // first die stops
const RO_STEP = 950; // gap between each subsequent stop
const RO_REVEAL = 700; // pause after the last stop before the round result
const RO_TIE_HOLD = 1500; // "it's a tie — roll again" pause between rounds
function RollOffOverlay({ rolloff, names, numPlayers }: { rolloff: RollOff; names: string[]; numPlayers: number }) {
  const rounds = rolloff.rounds;
  const total = rounds.length;
  const [roundIdx, setRoundIdx] = useState(0);
  const [settled, setSettled] = useState(0); // dice stopped in the current round
  const [revealed, setRevealed] = useState(false); // current round fully shown
  const [done, setDone] = useState(false);
  useEffect(() => {
    setRoundIdx(0);
    setSettled(0);
    setRevealed(false);
    setDone(false);
    const timers: ReturnType<typeof setTimeout>[] = [];
    let t = 0;
    rounds.forEach((round, ri) => {
      const k = round.actors.length;
      const isFinal = ri === total - 1;
      timers.push(
        setTimeout(() => {
          setRoundIdx(ri);
          setSettled(0);
          setRevealed(false);
          Sound.play("dice");
        }, t),
      );
      for (let i = 0; i < k; i++) {
        timers.push(
          setTimeout(() => {
            setSettled(i + 1);
            Sound.play("dice", 0.5); // a clack as each die lands
          }, t + RO_FIRST + i * RO_STEP),
        );
      }
      const reveal = t + RO_FIRST + (k - 1) * RO_STEP + RO_REVEAL;
      timers.push(
        setTimeout(() => {
          setRevealed(true);
          Sound.play(isFinal ? "turn" : "dice", 0.6);
        }, reveal),
      );
      t = reveal + (isFinal ? 0 : RO_TIE_HOLD);
    });
    timers.push(setTimeout(() => setDone(true), t + 1900));
    return () => timers.forEach(clearTimeout);
  }, [rolloff.id, total]);
  if (done || !total) return null;
  const round = rounds[roundIdx] ?? rounds[0];
  const isFinal = roundIdx === total - 1;
  const isTieBreak = roundIdx > 0;
  const winnerName = names[rolloff.winner] ?? "Player";
  const winnerColor = hexColor(armColorForActor(numPlayers, rolloff.winner));
  const sub = revealed
    ? isFinal
      ? "Highest roll starts"
      : "It's a tie — those players roll again!"
    : isTieBreak
      ? "Same number — roll again…"
      : "Every player throws to see who starts…";
  return (
    <div className="rolloff">
      <div className="rolloff-card">
        <div className="rolloff-title">{isTieBreak ? "Tie-break!" : "Welcome!"}</div>
        <div className="rolloff-sub">{sub}</div>
        <div className="rolloff-players">
          {round.actors.map((actor, i) => {
            const color = hexColor(armColorForActor(numPlayers, actor));
            const win = revealed && isFinal && actor === rolloff.winner;
            const stillRolling = i >= settled;
            return (
              <div
                key={actor}
                className={`rolloff-player${win ? " win" : ""}${!stillRolling && !revealed ? " stopped" : ""}`}
                style={win ? { borderColor: color } : undefined}
              >
                <Dice value={round.rolls[i]} rolling={stillRolling} size={42} />
                <span className="rolloff-name">
                  <span className="swatch" style={{ background: color }} /> {names[actor]}
                </span>
              </div>
            );
          })}
        </div>
        {revealed && isFinal && (
          <div className="rolloff-winner" style={{ color: winnerColor }}>
            {winnerName} begins!
          </div>
        )}
      </div>
    </div>
  );
}

export function MatchScreen({
  hostApi,
  lobby,
  rollDice,
  skins,
  youName,
  theme,
  rolloff,
}: {
  hostApi: PvpHostApiV1;
  lobby: LobbySnapshot;
  rollDice?: () => void;
  skins: string[];
  youName: string;
  theme: string;
  rolloff: RollOff | null;
}) {
  const lobbyId = lobby.lobbyId;
  const gameState = lobby.raw.gameState!;
  // Memoised on the encoded state / players so the 250ms countdown re-render doesn't churn the board.
  const state = useMemo(() => decodeLudoState(gameState), [gameState]);
  const yourActor = Math.max(0, lobby.players.findIndex((p) => p.isYou));
  const isMyActor = state.currentActor === yourActor;
  const rolling = lobby.phaseName === "WAITING_RANDOMNESS";
  const roll = state.lastRoll; // 0 while waiting to roll, >0 once the roll is revealed
  const waitingToRoll = rolling && roll === 0;
  const revealing = rolling && roll > 0;
  const awaitingMove = state.stage === STAGE_AWAIT_MOVE;
  const yourTurn = isYourTurn(state, yourActor);
  const legal = useMemo(
    () => (yourTurn ? legalPieceIds(state, yourActor, state.pendingRoll) : []),
    [state, yourActor, yourTurn],
  );
  const turnColor = armColorForActor(state.numPlayers, state.currentActor);
  const playersKey = lobby.players.map((p) => p.address).join(",");
  const names = useMemo(
    () => buildNames(lobby.players.slice(0, state.numPlayers), youName),
    [playersKey, state.numPlayers, youName],
  );
  const turnName = names[state.currentActor] ?? "Player";

  const submit = useCallback(
    (pieceId: number) => hostApi.submitAction({ lobbyId, actionData: encodeAction(ACTION_MOVE, pieceId) }),
    [hostApi, lobbyId],
  );
  const skip = useCallback(
    () => hostApi.submitAction({ lobbyId, actionData: encodeAction(ACTION_SKIP, 0) }),
    [hostApi, lobbyId],
  );

  // Soft turn countdown (only meaningful while a player must choose a move).
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      const ms = Number(state.deadline) * 1000 - Date.now();
      setLeft(Math.max(0, Math.ceil(ms / 1000)));
    }, 250);
    return () => clearInterval(t);
  }, [state.deadline]);

  // Chime once when it becomes your turn to act (roll or move).
  const myTurnCue = isMyActor && (waitingToRoll || yourTurn);
  useEffect(() => {
    if (myTurnCue) Sound.play("turn");
  }, [myTurnCue]);

  const canRoll = isMyActor && waitingToRoll;
  const skipAvailable = awaitingMove && !isMyActor && left === 0;

  // Headline (top message box): whose turn, or the rolled number once it's revealed.
  const headline =
    roll > 0 && (revealing || awaitingMove)
      ? isMyActor
        ? `You rolled a ${roll}`
        : `${turnName} rolled a ${roll}`
      : isMyActor
        ? "Your turn"
        : `${turnName}'s turn`;

  // Action prompt (bottom-centre): what to do right now.
  let prompt: string;
  if (canRoll) prompt = "Roll the dice";
  else if (waitingToRoll) prompt = `${turnName} is rolling…`;
  else if (revealing) prompt = isMyActor ? "Reading your options…" : "Reading the dice…";
  else if (yourTurn) prompt = "Tap a highlighted figure to move it";
  else if (awaitingMove)
    prompt = skipAvailable ? "Turn stalled — anyone may skip it" : `${turnName} is choosing a move`;
  else prompt = "";

  return (
    <div className="match">
      <div className="match-stage">
        <BoardCanvas
          state={state}
          yourActor={yourActor}
          yourTurn={yourTurn}
          legal={legal}
          onPiece={submit}
          skins={skins}
          names={names}
          theme={theme}
        />

        {rolloff && <RollOffOverlay rolloff={rolloff} names={names} numPlayers={state.numPlayers} />}

        <div key={headline} className="message-box" style={{ borderColor: hexColor(turnColor) }}>
          <span className="message-title" style={{ color: hexColor(turnColor) }}>
            {headline}
          </span>
        </div>

        <div className="rail rail-float">
          {Array.from({ length: state.numPlayers }, (_, a) => (
            <PlayerPanel
              key={a}
              actor={a}
              state={state}
              name={names[a]}
              isYou={lobby.players[a]?.isYou}
              active={a === state.currentActor}
              rolling={rolling}
              awaitingMove={awaitingMove}
            />
          ))}
        </div>

        {/* Floating roll affordance in the lower third — the 3D die flies onto the board on click. */}
        {canRoll && rollDice && (
          <button
            className="roll-fab"
            onClick={() => {
              Sound.play("click");
              rollDice();
            }}
          >
            <span className="roll-fab-die">🎲</span> Roll the dice
          </button>
        )}

        <span className="stage-hint">Drag to rotate · scroll to zoom</span>
      </div>

      <div className="control-bar">
        <div className="control-left">
          <MuteToggle />
          <Stat label="Pot" value={`${fmt(lobby.pot)} USDC`} color="var(--accent)" />
        </div>

        <div className="control-center">
          <span className="prompt" style={{ color: isMyActor ? hexColor(turnColor) : "var(--text)" }}>
            {prompt}
          </span>
          {awaitingMove && left > 0 && <Pill>⏱ {left}s</Pill>}
        </div>

        <div className="control-right">
          {skipAvailable && (
            <Button
              variant="ghost"
              onClick={() => {
                Sound.play("click");
                skip();
              }}
            >
              Skip turn
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function ResultScreen({
  hostApi,
  lobby,
  youName,
}: {
  hostApi: PvpHostApiV1;
  lobby: LobbySnapshot;
  youName: string;
}) {
  const p = lobby.payout;
  const n = lobby.players.length;
  const dec = 6;
  const names = buildNames(lobby.players, youName);
  const winner = p ? p.shareBps.findIndex((s) => s === 10000) : -1;
  const iWon = winner >= 0 && !!lobby.players[winner]?.isYou;
  const state = lobby.raw.gameState ? decodeLudoState(lobby.raw.gameState) : null;
  const sumProg = (a: number) =>
    state ? [0, 1, 2, 3].reduce((s, i) => s + Math.max(0, state.progress[a * 4 + i]), 0) : 0;

  // Final standings: winner first, then by pieces home, then total progress.
  const rows = Array.from({ length: n }, (_, a) => ({
    a,
    name: names[a],
    color: armColorForActor(n, a),
    home: state ? piecesHome(state, a) : 0,
    prog: sumProg(a),
    isYou: !!lobby.players[a]?.isYou,
  })).sort(
    (x, y) =>
      Number(y.a === winner) - Number(x.a === winner) || y.home - x.home || y.prog - x.prog || x.a - y.a,
  );

  const netPayout = fmt(p?.amounts?.[winner], dec);
  const medal = ["🥇", "🥈", "🥉", "4️⃣"];

  return (
    <div className="screen">
      <div className="col center" style={{ maxWidth: 460, width: "100%" }}>
        <Surface>
          <div className="col center">
            <h2 className="title">{winner < 0 ? "Game over" : iWon ? "You won! 🎉" : `${names[winner]} won`}</h2>

            <div className="leaderboard">
              {rows.map((r, idx) => (
                <div key={r.a} className={`lb-row${idx === 0 ? " lb-win" : ""}${r.isYou ? " lb-you" : ""}`}>
                  <span className="lb-rank">{medal[idx] ?? idx + 1}</span>
                  <span className="swatch" style={{ background: hexColor(r.color) }} />
                  <span className="lb-name">
                    {r.name}
                    {r.isYou && <span className="you-tag">you</span>}
                  </span>
                  <span className="lb-home">{r.home}/4 home</span>
                </div>
              ))}
            </div>

            {winner >= 0 && (
              <div className="row" style={{ gap: 16, marginTop: 4 }}>
                <Stat label="Winner gets" value={`${netPayout} USDC`} color="var(--accent)" />
                <Stat label="Fee (5%)" value={`${fmt(p?.feeAmount, dec)} USDC`} />
              </div>
            )}
            {iWon && <div className="lb-credit">+{netPayout} USDC credited to your wallet 💸</div>}

            <div style={{ marginTop: 14 }}>
              <Button
                size="lg"
                onClick={() => {
                  Sound.play("click");
                  hostApi.cancelLobby({ lobbyId: lobby.lobbyId });
                }}
              >
                Back to lobby
              </Button>
            </div>
          </div>
        </Surface>
      </div>
    </div>
  );
}
