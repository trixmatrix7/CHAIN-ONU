import { useEffect, useState } from "react";
import { Sound } from "../sound/sounds";

/** Switchable table backgrounds. `id` maps to `body[data-bg="…"]` CSS in theme.css; `swatch` is a
 *  lightweight preview gradient for the thumbnail. All pure-CSS — no external images needed. */
const BACKGROUNDS: Array<{ id: string; label: string; swatch: string }> = [
  { id: "felt", label: "Felt", swatch: "radial-gradient(circle at 50% 38%, #1d6b3f, #0b3a22 75%)" },
  {
    id: "neon",
    label: "Neon Grid",
    swatch:
      "repeating-linear-gradient(90deg, rgba(215,255,58,0.18) 0 1px, transparent 1px 9px), linear-gradient(0deg, rgba(215,255,58,0.32), transparent 60%), #0a0b0d",
  },
  {
    id: "aurora",
    label: "Aurora",
    swatch:
      "radial-gradient(circle at 28% 30%, #3ad06a, transparent 55%), radial-gradient(circle at 76% 62%, #3d8bff, transparent 55%), #07100c",
  },
  { id: "vapor", label: "Vapor", swatch: "linear-gradient(160deg, #2a0f4a, #c0357a 55%, #2bbecf)" },
  { id: "midnight", label: "Midnight", swatch: "radial-gradient(circle at 50% 12%, #16336f, #05060f 78%)" },
  { id: "ember", label: "Ember", swatch: "radial-gradient(circle at 50% 112%, #ff7a1e, #1a0a06 62%)" },
  {
    id: "carbon",
    label: "Carbon",
    swatch: "repeating-linear-gradient(45deg, rgba(255,255,255,0.06) 0 2px, transparent 2px 6px), #0e0f12",
  },
  { id: "royal", label: "Royal", swatch: "radial-gradient(circle at 50% 32%, #5a2da6, #1a0c33 76%)" },
  { id: "ocean", label: "Ocean", swatch: "radial-gradient(circle at 50% 8%, #0b9bb0, #04121f 80%)" },
  { id: "sunset", label: "Sunset", swatch: "linear-gradient(180deg, #ff7e4d, #d6457e 50%, #5b2a8c)" },
  {
    id: "cyber",
    label: "Cyber",
    swatch:
      "radial-gradient(circle at 24% 24%, #ff00c8, transparent 55%), radial-gradient(circle at 80% 80%, #00dcff, transparent 55%), #0a0a14",
  },
  {
    id: "slate",
    label: "Slate",
    swatch: "radial-gradient(rgba(255,255,255,0.18) 1px, transparent 1px) 0 0 / 8px 8px, #16181d",
  },
];

const STORE_KEY = "onu-bg";

export function BackgroundSwitcher() {
  const [open, setOpen] = useState(false);
  const [bg, setBg] = useState<string>(() => {
    try {
      return localStorage.getItem(STORE_KEY) || "felt";
    } catch {
      return "felt";
    }
  });

  useEffect(() => {
    document.body.dataset.bg = bg;
    try {
      localStorage.setItem(STORE_KEY, bg);
    } catch {
      /* ignore */
    }
  }, [bg]);

  return (
    <div className="bg-switch">
      <button
        className="topbar-btn"
        onClick={() => {
          setOpen((o) => !o);
          Sound.play("click");
        }}
        title="Change background"
      >
        Background changer
      </button>
      {open && (
        <>
          <div className="bg-panel-scrim" onClick={() => setOpen(false)} />
          <div className="bg-panel">
            <div className="bg-panel-title">Table background</div>
            <div className="bg-grid">
              {BACKGROUNDS.map((b) => (
                <button
                  key={b.id}
                  className={`bg-thumb${bg === b.id ? " active" : ""}`}
                  onClick={() => {
                    setBg(b.id);
                    Sound.play("click");
                  }}
                  title={b.label}
                >
                  <span className="bg-thumb-preview" style={{ background: b.swatch }} />
                  <span className="bg-thumb-label">{b.label}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
