import { useState } from "react";
import { Card } from "./Card";
import { Sound } from "../sound/sounds";

/** Special cards with the actual sprite + what they do (card codes match the engine encoding). */
const SPECIALS: Array<{ code: number; title: string; desc: string }> = [
  { code: 10, title: "Skip", desc: "The next player is skipped — they lose their turn." },
  { code: 11, title: "Reverse", desc: "Reverses the turn direction. With only 2 players it acts like a Skip." },
  { code: 12, title: "Draw Two (+2)", desc: "The next player draws 2 cards and is skipped." },
  { code: 64, title: "Wild", desc: "Play it on anything, then choose the colour that continues." },
  {
    code: 65,
    title: "Wild Draw Four (+4)",
    desc: "Choose the colour; the next player draws 4 cards and is skipped. Only legal if you hold no card of the current colour.",
  },
];

export function RulesButton() {
  const [open, setOpen] = useState(false);
  return (
    <div className="rules-ctl">
      <button
        className="topbar-btn"
        onClick={() => {
          setOpen(true);
          Sound.play("click");
        }}
      >
        Rules
      </button>
      {open && (
        <div className="rules-overlay" onClick={() => setOpen(false)}>
          <div className="rules-modal" onClick={(e) => e.stopPropagation()}>
            <div className="rules-head">
              <h2 className="rules-title">
                ONU — <span className="brand-accent">Rules</span>
              </h2>
              <button className="rules-close" onClick={() => setOpen(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <p className="rules-note">
              ONU is our trademark-safe name for the classic colour-card game. Standard rules apply.
            </p>

            <h3 className="rules-h3">🎯 Goal</h3>
            <p className="rules-p">Be the first to get rid of all your cards — the winner takes the whole pot.</p>

            <h3 className="rules-h3">▶ How to play</h3>
            <ul className="rules-list">
              <li>Everyone is dealt <b>7 cards</b>; the top card of the deck starts the discard pile.</li>
              <li>
                On your turn, play a card matching the top card by <b>colour</b>, <b>number</b> or{" "}
                <b>symbol</b> — or play a Wild.
              </li>
              <li>Can't or don't want to play? <b>Draw one card</b>. If it fits you may play it, otherwise pass.</li>
              <li>Number cards <b>0–9</b> have no effect — they just set the colour/number to follow.</li>
              <li>Drained the draw pile? It's reshuffled from the discard automatically.</li>
            </ul>

            <h3 className="rules-h3">✨ Special cards</h3>
            <div className="rules-cards">
              {SPECIALS.map((s) => (
                <div key={s.code} className="rules-card-row">
                  <Card code={s.code} width={50} />
                  <div className="rules-card-text">
                    <div className="rules-card-title">{s.title}</div>
                    <div className="rules-card-desc">{s.desc}</div>
                  </div>
                </div>
              ))}
            </div>

            <h3 className="rules-h3">🔔 The ONU button</h3>
            <p className="rules-p">
              When you play your <b>second-to-last</b> card (one card left), you must call <b>ONU</b> by
              pressing your <b>ONU</b> button. It sits right above <b>your own timer bar</b>, in front of you
              — only you see yours, never your opponents'. If you play your last card <i>without</i> having
              pressed ONU in time, your win is <b>voided</b> and you draw <b>2 penalty cards</b>. So don't forget!
            </p>

            <h3 className="rules-h3">🏆 Winning</h3>
            <p className="rules-p">
              The first player to play their last card — after calling ONU — wins the round and the pot.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
