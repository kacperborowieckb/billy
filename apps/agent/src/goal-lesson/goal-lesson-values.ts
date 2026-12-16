export const goalJobKinds = ["research", "draft"] as const;

export type GoalJobKind = (typeof goalJobKinds)[number];

export const selfStartedKinds = [...goalJobKinds, "watch"] as const;

export type SelfStartedKind = (typeof selfStartedKinds)[number];

export const notUsefulBeforeStop = 3;

export const daysKindStops = 30;
