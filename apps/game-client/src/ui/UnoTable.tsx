import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Card, COLOR_HEX, COLOR_NAMES, isWild } from "./Card";
import { Sound } from "../sound/sounds";
import type { UnoWire } from "../game/codec";

const SEAT_HEX = ["#ff3b3b", "#ffce1e", "#3ad06a", "#3d8bff"];

/** A turn-timer bar that depletes from full to empty over the active player's remaining time. It
 *  resets whenever the deadline changes (a new turn), and runs as a single cheap CSS transition. */
function TurnBar({ deadlineSec, color }: { deadlineSec: number; color: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const remMs = Math.max(0, deadlineSec * 1000 - Date.now());
    el.style.transition = "none";
    el.style.width = "100%";
    void el.offsetWidth; // commit the full width before transitioning
    el.style.transition = `width ${remMs}ms linear`;
    requestAnimationFrame(() => {
      if (ref.current) ref.current.style.width = "0%";
    });
  }, [deadlineSec]);
  return (
    <div className="turn-bar">
      <div ref={ref} className="turn-bar-fill" style={{ background: color }} />
    </div>
  );
}

// Where a freshly-played card flies IN from, by the player who played it (their seat direction).
type FlyDir = "bottom" | "top" | "left" | "right";
const FLY_VARS: Record<FlyDir, CSSProperties> = {
  bottom: { ["--fx" as string]: "0px", ["--fy" as string]: "300px", ["--fr" as string]: "-10deg" },
  top: { ["--fx" as string]: "0px", ["--fy" as string]: "-300px", ["--fr" as string]: "10deg" },
  left: { ["--fx" as string]: "-440px", ["--fy" as string]: "30px", ["--fr" as string]: "-32deg" },
  right: { ["--fx" as string]: "440px", ["--fy" as string]: "30px", ["--fr" as string]: "32deg" },
};

// Opponent cards are shown like your own hand — same upright size, just face-down. The top seat lays
// them in a horizontal row; the left/right seats stack them in a vertical column (saves side space).
const OPP_W = 56;

// Opening deal: cards stream out one-by-one to each seat in round-robin order, with a soft tick each.
const DEAL_PER_CARD = 50; // ms between dealt cards
const DEAL_DURATION = 2000; // total hold before the first turn (mock waits this long too)

interface DealInfo {
  on: boolean; // is the opening deal animating?
  base: number; // this seat's first-card delay (ms)
  stride: number; // ms between this seat's own cards (= numPlayers * DEAL_PER_CARD)
}

/** A row (horizontal) or column (vertical) of face-down cards — an opponent's hand, flipped over.
 *  Each card sits in a wrapper that carries the overlap margin + the deal-in animation, while the
 *  Card itself keeps its 90° tilt (so the deal transform never fights the rotation). On narrow screens
 *  every seat uses a compact upright horizontal row (`w` shrinks, tilt 0) so nothing overlaps. */
function FaceDownFan({ count, tilt = 0, w = OPP_W, deal }: { count: number; tilt?: number; w?: number; deal: DealInfo }) {
  const shown = Math.max(1, Math.min(count, 12));
  const h = Math.round(w * (32 / 22));
  const vertical = tilt !== 0;
  const step = vertical
    ? (shown > 7 ? Math.round(h * 0.3) : Math.round(h * 0.37))
    : (shown > 7 ? Math.round(w * 0.42) : Math.round(w * 0.62));
  return (
    <div className={`opp-fan${vertical ? " vert" : ""}`}>
      {Array.from({ length: shown }, (_, i) => {
        const overlap = vertical ? { marginTop: i ? step - h : 0 } : { marginLeft: i ? step - w : 0 };
        const dealt = deal.on;
        return (
          <div
            key={i}
            className={`opp-card-wrap${dealt ? " dealt" : ""}`}
            style={dealt ? { ...overlap, animationDelay: `${deal.base + i * deal.stride}ms` } : overlap}
          >
            <Card faceDown width={w} className="opp-card" style={vertical ? { transform: `rotate(${tilt}deg)` } : undefined} />
          </div>
        );
      })}
    </div>
  );
}

function OpponentSeat({
  name,
  count,
  active,
  color,
  pos,
  deadlineSec,
  skipped,
  topCard,
  narrow,
  deal,
}: {
  name: string;
  count: number;
  active: boolean;
  color: string;
  pos: "top" | "left" | "right" | "row";
  deadlineSec: number;
  skipped: boolean;
  topCard: number;
  narrow: boolean;
  deal: DealInfo;
}) {
  // On narrow screens every seat is a compact horizontal row at the top; otherwise side seats tilt 90°.
  const tilt = narrow ? 0 : pos === "left" ? -90 : pos === "right" ? 90 : 0;
  const fanW = narrow ? 24 : OPP_W;
  return (
    <div className={`seat seat-${pos}${active ? " active" : ""}`} style={active ? { borderColor: color } : undefined}>
      <div className="opp-top">
        <span className="opp-avatar" style={{ background: color }}>
          {name[0]?.toUpperCase()}
        </span>
        <span className="opp-name">{name}</span>
        {count === 1 && <span className="uno-badge">ONU!</span>}
        <span className="opp-count">{count}</span>
      </div>
      {active && <TurnBar deadlineSec={deadlineSec} color={color} />}
      <FaceDownFan count={count} tilt={tilt} w={fanW} deal={deal} />
      {skipped && <SkipFlash topCard={topCard} />}
    </div>
  );
}

/** "Skipped!" overlay — the card that did it drops onto the affected player for a beat. */
function SkipFlash({ topCard }: { topCard: number }) {
  return (
    <div className="skip-flash">
      <Card code={topCard} width={40} className="skip-flash-card" />
      <span className="skip-flash-label">SKIPPED</span>
    </div>
  );
}

export function UnoTable({
  state,
  yourActor,
  names,
  yourHand,
  legal,
  onPlay,
  onDraw,
  onCallOnu,
  canAct,
}: {
  state: UnoWire;
  yourActor: number;
  names: string[];
  yourHand: number[];
  legal: number[];
  onPlay: (index: number, code: number) => void;
  onDraw: () => void;
  onCallOnu: () => void;
  canAct: boolean;
}) {
  const n = state.numPlayers;
  // Opponents in turn order, starting just after you. Seat them around the table relative to you
  // (you are always at the bottom): clockwise = left → top → right.
  const opponents = Array.from({ length: n - 1 }, (_, k) => (yourActor + 1 + k) % n);
  const slotsByCount: Record<number, Array<"top" | "left" | "right">> = {
    1: ["top"],
    2: ["left", "right"],
    3: ["left", "top", "right"],
  };
  const slots = slotsByCount[opponents.length] ?? [];
  // seat index → on-screen direction (for the play animation).
  const seatDir = new Map<number, FlyDir>([[yourActor, "bottom"]]);
  opponents.forEach((p, i) => seatDir.set(p, slots[i] ?? "top"));

  const activeHex = COLOR_HEX[state.activeColor] ?? "#fff";
  const top = state.topCard;
  const dirGlyph = state.direction === 0 ? "↻" : "↺";
  const drawable = canAct && state.stage === 0;
  const mustDraw = drawable && legal.length === 0; // your turn, nothing playable → you have to draw
  const legalSet = new Set(legal);

  // On every play, fly the card in from the player who played it + play the place SFX. We trigger on
  // the discard COUNT (not the top card) so replaying the SAME card on an identical top still animates.
  // The player who played = whoever was to move BEFORE this update (tracked across snapshots).
  const discardCount = state.discardCount;
  const [fly, setFly] = useState<{ key: number; dir: FlyDir }>({ key: 0, dir: "bottom" });
  const prev = useRef<{ count?: number; player?: number }>({});
  useEffect(() => {
    const p = prev.current;
    if (p.count !== undefined) {
      if (discardCount > p.count) {
        const dir = seatDir.get(p.player ?? -1) ?? "bottom";
        setFly((f) => ({ key: f.key + 1, dir }));
        Sound.play("play");
      } else if (discardCount < p.count) {
        Sound.play("shuffle"); // the draw pile was empty and the discard got reshuffled back in
      }
    }
    prev.current = { count: discardCount, player: state.currentPlayer };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discardCount, state.currentPlayer]);

  // Track viewport width so the hand always fits in a single row (cards slide tighter as they grow).
  const [vw, setVw] = useState(() => (typeof window !== "undefined" ? window.innerWidth : 900));
  useEffect(() => {
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  // On narrow screens the around-the-table seating doesn't fit — seat every opponent in a compact
  // horizontal row at the top instead, so nothing overlaps the centre piles.
  const isNarrow = vw < 600;

  // Whenever YOUR hand grows (drew 1, or absorbed a +4/+8/+16 bomb), fly the new cards in one-by-one.
  // useLayoutEffect sets the marker before paint so the cards never flash in their final spot first.
  const yourCount = yourHand.length;
  const [drawAnim, setDrawAnim] = useState<{ from: number; count: number; id: number } | null>(null);
  const prevCountRef = useRef(yourCount);
  const animIdRef = useRef(0);
  useLayoutEffect(() => {
    const grew = yourCount - prevCountRef.current;
    prevCountRef.current = yourCount;
    if (grew > 0) setDrawAnim({ from: yourCount - grew, count: grew, id: ++animIdRef.current });
  }, [yourCount]);
  useEffect(() => {
    if (!drawAnim) return;
    const total = 540 + (drawAnim.count - 1) * 95 + 160;
    const t = setTimeout(() => setDrawAnim((d) => (d && d.id === drawAnim.id ? null : d)), total);
    return () => clearTimeout(t);
  }, [drawAnim]);

  // Opening deal — runs once when the match mounts: cards stream out to every seat round-robin, each
  // with a soft tick. `dealing` drives the staggered `.dealt` entrance on every card.
  const [dealing, setDealing] = useState(true);
  const dealStride = n * DEAL_PER_CARD;
  useEffect(() => {
    const done = setTimeout(() => setDealing(false), DEAL_DURATION);
    const counts = [yourHand.length, ...opponents.map((p) => Math.min(state.hands[p]?.length ?? 0, 12))];
    const ticks: ReturnType<typeof setTimeout>[] = [];
    const rounds = Math.max(0, ...counts);
    let order = 0;
    for (let c = 0; c < rounds; c++) {
      for (let s = 0; s < counts.length; s++) {
        if (c < counts[s]) {
          ticks.push(setTimeout(() => Sound.play("draw", 0.22), order * DEAL_PER_CARD));
          order++;
        }
      }
    }
    return () => {
      clearTimeout(done);
      ticks.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Single-row hand layout: card size depends on the viewport; the STEP between cards shrinks as the
  // hand grows so the whole row always fits `budget` — cards slide together (overlap) instead of wrapping
  // or spilling off-screen. The last card always shows full width; earlier cards reveal a `step` sliver.
  const handCount = yourHand.length;
  const budget = Math.min(vw - 28, 900);
  const cardW = Math.round(Math.max(44, Math.min(76, budget / 7)));
  const cardStep =
    handCount > 1 ? Math.max(12, Math.min(cardW + 8, (budget - cardW) / (handCount - 1))) : cardW;

  return (
    <div className="uno-table">
      <div className="felt" aria-hidden />

      {/* Opponents — seated around the table on wide screens, in a compact top row on narrow ones. */}
      <div className={isNarrow ? "opp-row" : "opp-around"}>
        {opponents.map((p, i) => (
          <OpponentSeat
            key={p}
            name={names[p] ?? "Player"}
            count={state.hands[p]?.length ?? 0}
            active={state.currentPlayer === p && state.winner === -1}
            color={SEAT_HEX[p % 4]}
            pos={isNarrow ? "row" : slots[i] ?? "top"}
            deadlineSec={Number(state.deadline)}
            skipped={state.lastSkipped === p}
            topCard={top}
            narrow={isNarrow}
            deal={{ on: dealing, base: (i + 1) * DEAL_PER_CARD, stride: dealStride }}
          />
        ))}
      </div>

      {/* Centre: draw + discard piles, active colour & direction */}
      <div className="table-center">
        <div className="pile-group">
          <button
            className={`draw-pile${drawable ? " drawable" : ""}`}
            onClick={() => drawable && onDraw()}
            disabled={!drawable}
            title={drawable ? "Draw a card" : "Draw pile"}
          >
            <Card faceDown width={76} />
            <Card faceDown width={76} className="pile-shadow" />
            <span className="pile-count">{state.drawCount}</span>
            {mustDraw && <span className="draw-arrow" aria-hidden />}
          </button>

          <div className="discard-pile">
            <div className="discard-anim" key={fly.key} style={FLY_VARS[fly.dir]}>
              <Card code={top} width={84} ring={activeHex} className="discard-top" />
            </div>
            {isWild(top) && <span className="discard-wildtag" style={{ color: activeHex }}>●</span>}
            {state.pendingDraw > 0 && <span className="stack-badge">💣 +{state.pendingDraw}</span>}
            {state.winner !== -1 && (
              <div className="win-flash" aria-hidden>
                <span className="win-burst" style={{ borderColor: SEAT_HEX[state.winner % 4] }} />
                <span className="win-flash-text" style={{ color: SEAT_HEX[state.winner % 4] }}>
                  {state.winner === yourActor ? "You win!" : `${names[state.winner] ?? "Player"} wins!`}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="table-badges">
          <span className="color-badge" style={{ background: activeHex }}>
            {COLOR_NAMES[state.activeColor]?.toUpperCase() ?? "WILD"}
          </span>
          <span className="dir-badge" title={state.direction === 0 ? "Clockwise" : "Counter-clockwise"}>
            {dirGlyph}
          </span>
        </div>
      </div>

      {/* Your hand (you sit at the bottom) */}
      <div className={`your-area${canAct ? " active" : ""}`}>
        {state.lastSkipped === yourActor && <SkipFlash topCard={top} />}
        {/* YOUR ONU button — directly above your own timer bar; only you see it (opponents have none).
            Always present + unchanging, so it never hints WHEN to press; only shows ✓ after you call. */}
        <button
          className={`onu-table-btn${state.onuCalled === 1 ? " called" : ""}`}
          onClick={onCallOnu}
          title="Call ONU"
        >
          ONU{state.onuCalled === 1 ? " ✓" : ""}
        </button>
        {canAct && <TurnBar deadlineSec={Number(state.deadline)} color={SEAT_HEX[yourActor % 4]} />}
        <div className="your-hand">
          {yourHand.map((code, i) => {
            const playable = legalSet.has(i);
            const inDraw = !!drawAnim && i >= drawAnim.from && i < drawAnim.from + drawAnim.count;
            return (
              <div
                key={`${i}-${code}`}
                className={`hand-slot${dealing ? " dealt" : ""}`}
                style={{
                  width: i === yourHand.length - 1 ? cardW : cardStep,
                  ...(dealing ? { animationDelay: `${i * dealStride}ms` } : {}),
                }}
              >
                <Card
                  code={code}
                  width={cardW}
                  playable={playable}
                  dimmed={canAct && !playable}
                  onClick={playable ? () => onPlay(i, code) : undefined}
                  className={inDraw ? "drawn" : ""}
                  style={inDraw ? { animationDelay: `${(i - drawAnim!.from) * 95}ms` } : undefined}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
