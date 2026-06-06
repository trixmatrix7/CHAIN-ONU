import { useState } from "react";
import { useHost } from "./sdk/useHost";
import { LobbyBrowser, WaitingRoom, MatchScreen, ResultScreen } from "./ui/screens";
import { DebugConsole } from "./ui/DebugConsole";
import { BackgroundSwitcher } from "./ui/BackgroundSwitcher";
import { RulesButton } from "./ui/RulesModal";

function TopBar() {
  return (
    <div className="topbar">
      <RulesButton />
      <BackgroundSwitcher />
    </div>
  );
}

export function App() {
  const { snapshot, hostApi, debug, notice } = useHost();
  const [name, setName] = useState("");
  const youName = name.trim() || "You";

  const mine = snapshot?.lobbies.items.find((l) => l.players.some((p) => p.isYou));

  if (!snapshot || !hostApi) {
    return (
      <div className="shell">
        <div className="screen lobby-screen">
          <div className="lobby-bg" aria-hidden />
          {debug && !debug.active ? (
            <div className="col center" style={{ gap: 14, position: "relative", zIndex: 1 }}>
              <h1 className="brand-word" style={{ fontSize: "clamp(34px,9vw,54px)" }}>
                CHAIN<span className="brand-accent">ONU</span>
              </h1>
              <span className="muted">No live host here — this is the standalone demo.</span>
              <button className="demo-cta" onClick={debug.startMock}>
                🃏 Play vs bots
              </button>
              <span className="muted" style={{ fontSize: 12, maxWidth: 320, textAlign: "center" }}>
                Real on-chain games run inside chain.wtf. This page just lets you try the game vs bots.
              </span>
            </div>
          ) : (
            <span className="muted" style={{ position: "relative", zIndex: 1 }}>Connecting to host…</span>
          )}
        </div>
        <TopBar />
        <DebugConsole debug={debug} />
      </div>
    );
  }

  const phase = mine?.phaseName ?? "NONE";

  let screen;
  if (!mine) {
    screen = <LobbyBrowser hostApi={hostApi} snapshot={snapshot} name={name} setName={setName} />;
  } else if (phase === "RESOLVED" || phase === "CANCELLED") {
    screen = <ResultScreen hostApi={hostApi} lobby={mine} youName={youName} />;
  } else if (mine.raw.gameState) {
    screen = <MatchScreen hostApi={hostApi} lobby={mine} youName={youName} />;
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
      {notice && <div className="toast">{notice}</div>}
      <TopBar />
      <DebugConsole debug={debug} />
    </div>
  );
}
