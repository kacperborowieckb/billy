export type SyncGate = "idle" | "syncing" | "syncingThenAgain";

export const idleSync: SyncGate = "idle";

export const syncWanted = (gate: SyncGate) =>
  gate === "idle"
    ? { gate: "syncing" as const, sends: true }
    : { gate: "syncingThenAgain" as const, sends: false };

export const syncDone = (gate: SyncGate) =>
  gate === "syncingThenAgain"
    ? { gate: "syncing" as const, sendsAgain: true }
    : { gate: idleSync, sendsAgain: false };
