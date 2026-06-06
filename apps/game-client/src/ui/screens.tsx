import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits } from "viem";
import type { PvpHostApiV1, PvpHostSnapshotV1, LobbySnapshot } from "@pvp-sdk";
import { Surface, Pill, Button, Stat, MuteToggle } from "./kit";
import { UnoTable } from "./UnoTable";
import { COLOR_HEX, COLOR_NAMES } from "./Card";
import { Sound } from "../sound/sounds";
import {
  decodeUnoState,
  encodeAction,
  encodeConfig,
  decodeConfig,
  ACTION_PLAY,
  ACTION_DRAW,
  ACTION_PASS,
  ACTION_ONU,
  STAGE_DRAWN,
} from "../game/codec";
import { legalPlayIndices, isYourTurn, isWild } from "../game/clientRules";

const fmt = (raw?: string, dec = 6) => (raw ? Number(formatUnits(BigInt(raw), dec)).toLocaleString() : "0");
const seatHex = (i: number) => COLOR_HEX[i % 4];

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
/** Names for all players: your name + stable, de-duplicated opponent names. */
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

const ROUND_LENGTHS = [15, 30, 60]; // seconds per turn

/** Lobby browser: create a lobby, join by code, or join an open one. */
export function LobbyBrowser({
  hostApi,
  snapshot,
  name,
  setName,
}: {
  hostApi: PvpHostApiV1;
  snapshot: PvpHostSnapshotV1;
  name: string;
  setName: (n: string) => void;
}) {
  const dec = snapshot.token.decimals ?? 6;
  const sym = snapshot.token.symbol ?? "USDC";
  const defaultBuyIn = snapshot.integration.manifest.lobby.defaultBuyIn ?? "10000000";

  const balance = Number(formatUnits(BigInt(snapshot.balances.smartVaultBalance ?? "0"), dec));
  const [creating, setCreating] = useState(false);
  const [seats, setSeats] = useState(4);
  const [turnSec, setTurnSec] = useState(30);
  const [bet, setBet] = useState(Number(formatUnits(BigInt(defaultBuyIn), dec)) || 10);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const buyIn = String(Math.round(bet * 10 ** dec));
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
        <div className="brand">
          <div className="brand-mark">
            <span className="brand-die">🃏</span>
            <h1 className="brand-word">
              CHAIN<span className="brand-accent">ONU</span>
            </h1>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <Pill color="var(--accent)">
              {fmt(snapshot.balances.smartVaultBalance, dec)} {sym}
            </Pill>
            <MuteToggle />
          </div>
        </div>
        <div className="brand-tagline">On-chain ONU. Empty your hand first. Winner takes the pot.</div>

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
                      {[2, 3, 4].map((nn) => (
                        <Button key={nn} variant={seats === nn ? "primary" : "ghost"} onClick={() => setSeats(nn)}>
                          {nn}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="col" style={{ gap: 6 }}>
                    <span className="muted">Turn timer</span>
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
              <Stat label="Timer" value={`${turnSec}s`} />
            </div>

            <div className="seat-grid" style={{ marginTop: 12 }}>
              {Array.from({ length: max }, (_, i) => {
                const p = lobby.players[i];
                const color = seatHex(i);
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

export function MatchScreen({
  hostApi,
  lobby,
  youName,
}: {
  hostApi: PvpHostApiV1;
  lobby: LobbySnapshot;
  youName: string;
}) {
  const lobbyId = lobby.lobbyId;
  const gameState = lobby.raw.gameState!;
  const state = useMemo(() => decodeUnoState(gameState), [gameState]);
  const yourActor = Math.max(0, lobby.players.findIndex((p) => p.isYou));
  const yourHand = state.hands[yourActor] ?? [];
  const canAct = isYourTurn(state, yourActor);
  const legal = useMemo(
    () => (canAct ? legalPlayIndices(state, yourActor, yourHand) : []),
    [state, yourActor, yourHand, canAct],
  );
  const hasDrawn = state.stage === STAGE_DRAWN;

  const playersKey = lobby.players.map((p) => p.address).join(",");
  const names = useMemo(
    () => buildNames(lobby.players.slice(0, state.numPlayers), youName),
    [playersKey, state.numPlayers, youName],
  );
  const turnName = names[state.currentPlayer] ?? "Player";
  const turnColor = seatHex(state.currentPlayer);

  const [pendingWild, setPendingWild] = useState<number | null>(null); // hand index awaiting a colour

  const submit = useCallback(
    (kind: number, index = 0, color = 0) =>
      hostApi.submitAction({ lobbyId, actionData: encodeAction(kind, index, color) }),
    [hostApi, lobbyId],
  );

  const onPlay = useCallback(
    (index: number, code: number) => {
      if (isWild(code)) {
        Sound.play("click");
        setPendingWild(index);
        return;
      }
      // The "card placed" SFX + fly animation fire from UnoTable when the discard grows (covers every
      // player), so we don't double it here.
      submit(ACTION_PLAY, index);
    },
    [submit],
  );
  const chooseColor = (c: number) => {
    if (pendingWild === null) return;
    submit(ACTION_PLAY, pendingWild, c);
    setPendingWild(null);
  };
  const onDraw = useCallback(() => {
    Sound.play("draw");
    submit(ACTION_DRAW);
  }, [submit]);
  const onPass = useCallback(() => {
    Sound.play("click");
    submit(ACTION_PASS);
  }, [submit]);
  // Call "ONU". Deliberately undecorated — the player must remember to press it when down to one card;
  // it only counts if pressed during that window (enforced host-side). No hint is ever shown. The
  // button lives above YOUR own timer bar (in UnoTable) — only you see yours, not your opponents'.
  const onCallOnu = useCallback(() => {
    Sound.play("click");
    submit(ACTION_ONU);
  }, [submit]);

  // Soft turn countdown.
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const t = setInterval(() => {
      const ms = Number(state.deadline) * 1000 - Date.now();
      setLeft(Math.max(0, Math.ceil(ms / 1000)));
    }, 250);
    return () => clearInterval(t);
  }, [state.deadline]);

  // Chime when it becomes your turn.
  useEffect(() => {
    if (canAct) Sound.play("turn");
  }, [canAct, state.currentPlayer]);

  // Win flourish sound the moment the winner is revealed (during the hold before the leaderboard).
  const won = state.winner !== -1;
  useEffect(() => {
    if (won) Sound.play("win");
  }, [won]);

  // Reset a stale colour picker if the turn moved on.
  useEffect(() => {
    if (!canAct) setPendingWild(null);
  }, [canAct]);

  const youWon = won && state.winner === yourActor;
  const winnerName = won ? names[state.winner] ?? "Player" : "";
  const pending = state.pendingDraw;
  const headline = won
    ? youWon
      ? "🎉 You win!"
      : `🎉 ${winnerName} wins!`
    : canAct
    ? pending > 0
      ? `💣 +${pending} coming your way!`
      : hasDrawn
        ? legal.length
          ? "You drew — play it or pass"
          : "You drew — no play, pass"
        : "Your turn"
    : `${turnName}'s turn`;

  const prompt = won
    ? youWon
      ? "You played your last card!"
      : `${winnerName} played their last card!`
    : canAct
    ? pending > 0
      ? legal.length
        ? `Counter with a +2/+4 — or take +${pending}`
        : `No counter — take +${pending} cards`
      : hasDrawn
        ? legal.length
          ? "Play the drawn card or pass"
          : "Nothing to play — pass your turn"
        : legal.length
          ? "Tap a highlighted card, or draw"
          : "No playable card — draw from the pile"
    : `${turnName} is thinking…`;

  return (
    <div className="match">
      <div className="match-stage">
        <UnoTable
          state={state}
          yourActor={yourActor}
          names={names}
          yourHand={yourHand}
          legal={legal}
          onPlay={onPlay}
          onDraw={onDraw}
          onCallOnu={onCallOnu}
          canAct={canAct}
        />

        <div key={headline} className="message-box" style={{ borderColor: turnColor }}>
          <span className="message-title" style={{ color: turnColor }}>
            {headline}
          </span>
        </div>

        {pendingWild !== null && (
          <div className="color-picker-overlay" onClick={() => setPendingWild(null)}>
            <div className="color-picker" onClick={(e) => e.stopPropagation()}>
              <span className="picker-title">Choose a colour</span>
              <div className="picker-swatches">
                {[0, 1, 2, 3].map((c) => (
                  <button
                    key={c}
                    className="picker-swatch"
                    style={{ background: COLOR_HEX[c] }}
                    onClick={() => chooseColor(c)}
                  >
                    {COLOR_NAMES[c]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="control-bar">
        <div className="control-left">
          <MuteToggle />
          <Stat label="Pot" value={`${fmt(lobby.pot)} USDC`} color="var(--accent)" />
        </div>

        <div className="control-center">
          <span className="prompt" style={{ color: canAct ? turnColor : "var(--text)" }}>
            {prompt}
          </span>
          {canAct && left > 0 && <Pill>⏱ {left}s</Pill>}
        </div>

        <div className="control-right">
          {canAct && hasDrawn && (
            <Button variant="ghost" onClick={onPass}>
              Pass
            </Button>
          )}
          {canAct && !hasDrawn && (
            <Button variant="ghost" onClick={onDraw}>
              {pending > 0 ? `Take +${pending}` : "Draw card"}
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
  const state = lobby.raw.gameState ? decodeUnoState(lobby.raw.gameState) : null;
  const cardsLeft = (a: number) => (state ? state.hands[a]?.length ?? 0 : 0);

  const rows = Array.from({ length: n }, (_, a) => ({
    a,
    name: names[a],
    color: seatHex(a),
    left: cardsLeft(a),
    isYou: !!lobby.players[a]?.isYou,
  })).sort((x, y) => Number(y.a === winner) - Number(x.a === winner) || x.left - y.left || x.a - y.a);

  const netPayout = fmt(p?.amounts?.[winner], dec);
  const medal = ["🥇", "🥈", "🥉", "4️⃣"];

  // Sting once when the result lands.
  useEffect(() => {
    Sound.play(iWon ? "win" : "turn");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
                  <span className="swatch" style={{ background: r.color }} />
                  <span className="lb-name">
                    {r.name}
                    {r.isYou && <span className="you-tag">you</span>}
                  </span>
                  <span className="lb-home">{r.left} cards left</span>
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
