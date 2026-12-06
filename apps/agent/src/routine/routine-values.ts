export const routineStates = ["active"] as const;

export const routineOrigins = ["owner_asked"] as const;

export const entryOrigins = ["check_in"] as const;

export const recordStates = ["confirmed", "draft"] as const;

export type RecordState = (typeof recordStates)[number];
