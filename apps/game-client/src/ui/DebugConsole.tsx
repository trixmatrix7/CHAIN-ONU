import type { DebugControls } from "../sdk/useHost";

/**
 * Local-dev debug console. Renders nothing unless `debug` is provided, and `debug` is only ever
 * defined when `import.meta.env.DEV` is true — so this panel (and the bot/mock it loads) cannot
 * appear on a hosted production build. It exists purely to imitate smart-contract results locally.
 */
export function DebugConsole({ debug }: { debug?: DebugControls }) {
  if (!debug) return null;
  return (
    <div className="debug-console">
      <span className="debug-tag">DEV</span>
      {debug.active ? (
        <button className="debug-btn" onClick={debug.stopMock}>
          ■ Stop mock — back to real host
        </button>
      ) : (
        <button className="debug-btn" onClick={debug.startMock}>
          ▶ Start mock match (bots)
        </button>
      )}
    </div>
  );
}
