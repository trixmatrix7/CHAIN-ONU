// Vendored verbatim from @chain/pvp-sdk (lib/pvp-sdk/guest.ts).
import { WindowMessenger, connect } from "penpal";
import type { Connection } from "penpal";
import type { PvpGuestApiV1, PvpHostApiV1 } from "./types";

export type { PvpGuestApiV1, PvpHostApiV1, PvpHostSnapshotV1 } from "./types";
export type PvpGuestBridgeConnection = Connection<PvpHostApiV1>;

const getAllowedParentOrigins = (): string[] => {
  if (typeof document === "undefined" || !document.referrer) return ["*"];
  try {
    return [new URL(document.referrer).origin];
  } catch {
    return ["*"];
  }
};

export const connectGameToHost = (methods: PvpGuestApiV1): PvpGuestBridgeConnection =>
  connect<PvpHostApiV1>({
    messenger: new WindowMessenger({
      remoteWindow: window.parent,
      allowedOrigins: getAllowedParentOrigins(),
    }),
    methods,
  });
