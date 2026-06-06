import { useEffect, useState } from "react";
import type { PvpHostApiV1, PvpHostSnapshotV1, PvpGuestApiV1 } from "@pvp-sdk";

/** Dev-only controls, exposed by the local debug console. `undefined` in production builds. */
export interface DebugControls {
  active: boolean;
  startMock: () => void; // spin up the local contract-imitating host (adds bots)
  stopMock: () => void; // hand control back to the real host
}

/**
 * Production: the app is the PVP guest. The real chain.wtf host pushes snapshots over penpal, and
 * ALL authority lives on-chain / in the host — randomness, move validation, escrow, the protocol
 * fee and payouts. This client only renders snapshots and submits the player's action.
 *
 * Standalone / dev: when there is NO real host (the app is the top window — local dev or the Vercel
 * URL opened directly), a "Play vs bots" demo can load `MockHost`, which merely *imitates* what the
 * smart contract would return (same rules, same encoded bytes). It is dynamically imported and only
 * offered when `window.parent === window`; embedded inside chain.wtf the real host always wins and
 * the demo never appears, so the on-chain path is never affected.
 */
export function useHost() {
  const [snapshot, setSnapshot] = useState<PvpHostSnapshotV1 | null>(null);
  const [hostApi, setHostApi] = useState<PvpHostApiV1 | null>(null);
  const [mockActive, setMockActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null); // transient toast (e.g. "no ONU called")

  // Real host connection (skipped only while a dev mock has deliberately taken over).
  useEffect(() => {
    if (mockActive) return;
    let alive = true;
    let cleanup = () => {};
    const guest: PvpGuestApiV1 = { async setState(s) { if (alive) setSnapshot(s); } };
    import("@pvp-sdk/guest").then(({ connectGameToHost }) => {
      if (!alive) return;
      const conn = connectGameToHost(guest);
      conn.promise.then((parent) => {
        if (!alive) return;
        setHostApi(parent as PvpHostApiV1);
      });
      cleanup = () => conn.destroy();
    });
    return () => {
      alive = false;
      cleanup();
    };
  }, [mockActive]);

  // The vs-bots mock is offered ONLY when there is no real host to break: in local dev, or when the
  // app is the TOP window (opened standalone — not embedded in chain.wtf). Inside the chain.wtf
  // iframe `window.parent !== window`, so this is false and the on-chain integration is untouched.
  const standalone = typeof window !== "undefined" && window.parent === window && window.top === window;
  const demoAllowed = import.meta.env.DEV || standalone;
  const debug: DebugControls | undefined = demoAllowed
    ? {
        active: mockActive,
        startMock: async () => {
          const { MockHost } = await import("../mock/mockHost");
          let clearTimer: ReturnType<typeof setTimeout> | undefined;
          const mock = new MockHost(setSnapshot, (msg) => {
            setNotice(msg);
            if (clearTimer) clearTimeout(clearTimer);
            clearTimer = setTimeout(() => setNotice(null), 3800);
          });
          setHostApi(mock.api());
          setMockActive(true);
        },
        stopMock: () => {
          setMockActive(false);
          setSnapshot(null);
          setHostApi(null);
          setNotice(null);
        },
      }
    : undefined;

  return { snapshot, hostApi, debug, notice };
}
