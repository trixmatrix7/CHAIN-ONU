import type { CSSProperties } from "react";
import { isWild, cardColor, cardKind } from "../game/clientRules";

export const COLOR_NAMES = ["red", "yellow", "green", "blue"] as const;
export const COLOR_HEX = ["#ff3b3b", "#ffce1e", "#3ad06a", "#3d8bff"] as const;
export const CARD_RATIO = 32 / 22; // source sprites are 22×32

/** Map a card code to its sprite filename under /assets/uno. */
export function cardAsset(code: number): string {
  if (code === 64) return "/assets/uno/wild.png";
  if (code === 65) return "/assets/uno/wild4.png";
  const color = COLOR_NAMES[cardColor(code)] ?? "red";
  const kind = cardKind(code);
  const face = kind <= 9 ? String(kind) : kind === 10 ? "skip" : kind === 11 ? "reverse" : "draw2";
  return `/assets/uno/${color}-${face}.png`;
}

/** A short human label for a card (used for alt text / tooltips). */
export function cardLabel(code: number): string {
  if (code === 64) return "Wild";
  if (code === 65) return "Wild Draw Four";
  const color = COLOR_NAMES[cardColor(code)] ?? "?";
  const kind = cardKind(code);
  const face = kind <= 9 ? String(kind) : kind === 10 ? "Skip" : kind === 11 ? "Reverse" : "Draw Two";
  return `${color[0].toUpperCase()}${color.slice(1)} ${face}`;
}

export function Card({
  code,
  width = 64,
  faceDown = false,
  playable = false,
  dimmed = false,
  ring,
  onClick,
  style,
  className = "",
}: {
  code?: number;
  width?: number;
  faceDown?: boolean;
  playable?: boolean;
  dimmed?: boolean;
  ring?: string; // colour ring (used for the active colour on the discard top)
  onClick?: () => void;
  style?: CSSProperties;
  className?: string;
}) {
  const src = faceDown || code === undefined ? "/assets/uno/back.png" : cardAsset(code);
  const height = Math.round(width * CARD_RATIO);
  return (
    <div
      className={`uno-card${playable ? " playable" : ""}${dimmed ? " dimmed" : ""}${onClick ? " clickable" : ""} ${className}`}
      style={{
        width,
        height,
        ...(ring ? { boxShadow: `0 0 0 3px ${ring}, 0 8px 22px rgba(0,0,0,0.5)` } : undefined),
        ...style,
      }}
      onClick={onClick}
      title={!faceDown && code !== undefined ? cardLabel(code) : undefined}
    >
      <img src={src} width={width} height={height} alt={!faceDown && code !== undefined ? cardLabel(code) : "card"} draggable={false} />
    </div>
  );
}

export { isWild };
