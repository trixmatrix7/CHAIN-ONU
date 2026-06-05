import type { DebugControls } from "../sdk/useHost";

/**
 * Floating "exit demo" control, shown only while the local vs-bots mock is active. `debug` is only
 * defined when no real host is in charge (local dev or the standalone/Vercel page) — embedded inside
 * chain.wtf it is undefined, so this never shows and the real on-chain host is always used.
 */
export function DebugConsole({ debug }: { debug?: DebugControls }) {
  if (!debug || !debug.active) return null;
  return (
    <div className="debug-console">
      <span className="debug-tag">DEMO</span>
      <button className="debug-btn" onClick={debug.stopMock}>
        ■ Exit demo
      </button>
    </div>
  );
}
