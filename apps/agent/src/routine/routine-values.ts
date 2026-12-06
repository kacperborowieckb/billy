export const routineStates = ["active", "paused", "held"] as const;

export type RoutineState = (typeof routineStates)[number];

export const routineOrigins = ["owner_asked"] as const;

export const entryOrigins = ["check_in", "words"] as const;

export type EntryOrigin = (typeof entryOrigins)[number];

export const recordStates = ["confirmed", "draft"] as const;

export type RecordState = (typeof recordStates)[number];
