import { useEffect, useState } from "react";
import type { PvpHostApiV1, PvpHostSnapshotV1, PvpGuestApiV1 } from "@pvp-sdk";
import { MockHost, type RollOff } from "../mock/mockHost";

// Local dev runs against the MockHost (you vs 3 bots, no chain). When embedded in chain.wtf,
// flip USE_REAL: the real host pushes snapshots over penpal via connectGameToHost.
const USE_REAL = false;

export function useHost() {
  const [snapshot, setSnapshot] = useState<PvpHostSnapshotV1 | null>(null);
  const [hostApi, setHostApi] = useState<PvpHostApiV1 | null>(null);
  // Local-demo only: lets the human trigger their own roll. On a real host the roll is automatic
  // per-roll randomness (no player action), so this stays undefined and the UI shows "Rolling…".
  const [rollDice, setRollDice] = useState<(() => void) | undefined>(undefined);
  const [rolloff, setRolloff] = useState<RollOff | null>(null);

  useEffect(() => {
    if (!USE_REAL) {
      const mock = new MockHost(setSnapshot, setRolloff);
      setHostApi(mock.api());
      setRollDice(() => mock.roll);
      return;
    }
    let alive = true;
    let cleanup = () => {};
    const guest: PvpGuestApiV1 = { async setState(s) { if (alive) setSnapshot(s); } };
    // dynamic import keeps penpal out of the local-dev bundle path
    import("@pvp-sdk/guest").then(({ connectGameToHost }) => {
      const conn = connectGameToHost(guest);
      conn.promise.then((parent) => { if (alive) setHostApi(parent as PvpHostApiV1); });
      cleanup = () => conn.destroy();
    });
    return () => {
      alive = false;
      cleanup();
    };
  }, []);

  return { snapshot, hostApi, rollDice, rolloff };
}
