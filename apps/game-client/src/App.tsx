import { useMemo, useState } from "react";
import { useHost } from "./sdk/useHost";
import { LobbyBrowser, WaitingRoom, MatchScreen, ResultScreen, SKINS } from "./ui/screens";
import { DebugConsole } from "./ui/DebugConsole";

/** Per-actor skins: the human's pick first, bots get the remaining skins deterministically. */
function skinsForMatch(human: string, n: number): string[] {
  const others = SKINS.filter((s) => s !== human);
  return [human, ...others].slice(0, Math.max(1, n));
}

export function App() {
  const { snapshot, hostApi, rollDice, rolloff, debug } = useHost();
  const [skin, setSkin] = useState(SKINS[0]);
  const [name, setName] = useState("");
  const [theme, setTheme] = useState("meadow");
  const youName = name.trim() || "You";

  const mine = snapshot?.lobbies.items.find((l) => l.players.some((p) => p.isYou));
  const playerCount = mine?.players.length ?? 4;
  // Stable per-match so BoardCanvas doesn't re-run its effect on every snapshot/countdown tick.
  const skins = useMemo(() => skinsForMatch(skin, playerCount), [skin, playerCount]);

  if (!snapshot || !hostApi) {
    return (
      <div className="shell">
        <div className="screen lobby-screen">
          <div className="lobby-bg" aria-hidden />
          {debug && !debug.active ? (
            <div className="col center" style={{ gap: 14, position: "relative", zIndex: 1 }}>
              <h1 className="brand-word" style={{ fontSize: "clamp(34px,9vw,54px)" }}>
                CHAIN<span className="brand-accent">LUDO</span>
              </h1>
              <span className="muted">No live host here — this is the standalone demo.</span>
              <button className="demo-cta" onClick={debug.startMock}>
                🎲 Play vs bots
              </button>
              <span className="muted" style={{ fontSize: 12, maxWidth: 320, textAlign: "center" }}>
                Real on-chain games run inside chain.wtf. This page just lets you try the game vs bots.
              </span>
            </div>
          ) : (
            <span className="muted" style={{ position: "relative", zIndex: 1 }}>Connecting to host…</span>
          )}
        </div>
        <DebugConsole debug={debug} />
      </div>
    );
  }

  // `mine` (the lobby I'm in) is computed above; it decides the screen, else I browse.
  const phase = mine?.phaseName ?? "NONE";

  let screen;
  if (!mine) {
    screen = (
      <LobbyBrowser
        hostApi={hostApi}
        snapshot={snapshot}
        skin={skin}
        setSkin={setSkin}
        name={name}
        setName={setName}
        theme={theme}
        setTheme={setTheme}
      />
    );
  } else if (phase === "RESOLVED" || phase === "CANCELLED") {
    screen = <ResultScreen hostApi={hostApi} lobby={mine} youName={youName} />;
  } else if (mine.raw.gameState) {
    screen = (
      <MatchScreen
        hostApi={hostApi}
        lobby={mine}
        rollDice={rollDice}
        skins={skins}
        youName={youName}
        theme={theme}
        rolloff={rolloff}
      />
    );
  } else if (phase === "WAITING_FOR_PLAYERS") {
    screen = <WaitingRoom hostApi={hostApi} snapshot={snapshot} lobby={mine} youName={youName} />;
  } else {
    screen = (
      <div className="screen">
        <span className="muted">Starting…</span>
      </div>
    );
  }

  return (
    <div className="shell">
      {screen}
      <DebugConsole debug={debug} />
    </div>
  );
}
