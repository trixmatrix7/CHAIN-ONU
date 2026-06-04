import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Sound } from "../sound/sounds";

// Local stand-ins styled to the Chain black theme. In the real repo, swap these for the published
// components: `npx shadcn@latest add @chain/button @chain/card @chain/pill @chain/raised-surface`
// — the props line up (Surface→raised-surface/card, Pill→pill, Button→button).

export function Surface({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: "var(--radius)",
        padding: 16,
        boxShadow: "0 1px 0 rgba(255,255,255,0.03) inset, 0 8px 24px rgba(0,0,0,0.35)",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function Pill({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "5px 12px",
        borderRadius: 999,
        background: "var(--surface-2)",
        border: "1px solid var(--line)",
        fontSize: 13,
        fontWeight: 600,
        color: color ?? "var(--text)",
      }}
    >
      {children}
    </span>
  );
}

export function Button({
  children,
  onClick,
  variant = "primary",
  disabled,
  size = "md",
  block,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost";
  disabled?: boolean;
  size?: "md" | "lg";
  block?: boolean;
}) {
  const primary = variant === "primary";
  const lg = size === "lg";
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        padding: lg ? "13px 26px" : "10px 18px",
        width: block ? "100%" : undefined,
        borderRadius: lg ? 12 : 10,
        fontWeight: 800,
        fontSize: lg ? 16 : 14,
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.45 : 1,
        border: primary ? "none" : "1px solid var(--line)",
        background: primary ? "var(--accent)" : "transparent",
        color: primary ? "var(--accent-ink)" : "var(--text)",
        transition: "transform .08s ease",
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </button>
  );
}

export function MuteToggle() {
  const [muted, setMuted] = useState(Sound.isMuted());
  return (
    <button
      title={muted ? "Unmute" : "Mute"}
      onClick={() => {
        const next = !muted;
        Sound.setMuted(next);
        setMuted(next);
        if (!next) Sound.play("click");
      }}
      style={{
        border: "1px solid var(--line)",
        background: "var(--surface-2)",
        color: "var(--text)",
        borderRadius: 10,
        width: 38,
        height: 38,
        fontSize: 18,
        cursor: "pointer",
      }}
    >
      {muted ? "🔇" : "🔊"}
    </button>
  );
}

const DICE_SRC = (n: number) => `/assets/dice/dieWhite_border${Math.min(6, Math.max(1, n))}.png`;

/**
 * The dice face. While `rolling`, it cycles faces with a shake; when settled it shows `value`.
 * (On chain the value comes from per-roll randomness; here the cycling is pure UI flourish.)
 */
export function Dice({ value, rolling, size = 46 }: { value: number; rolling?: boolean; size?: number }) {
  const [face, setFace] = useState(value || 1);
  useEffect(() => {
    if (!rolling) {
      if (value) setFace(value);
      return;
    }
    const t = setInterval(() => setFace(1 + Math.floor(Math.random() * 6)), 90);
    return () => clearInterval(t);
  }, [rolling, value]);
  return (
    <img
      src={DICE_SRC(face)}
      width={size}
      height={size}
      className={rolling ? "dice rolling" : "dice"}
      alt={`Die showing ${face}`}
    />
  );
}

export function Stat({ label, value, color }: { label: string; value: ReactNode; color?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span className="muted">{label}</span>
      <span style={{ fontWeight: 800, fontSize: 18, color: color ?? "var(--text)" }}>{value}</span>
    </div>
  );
}
