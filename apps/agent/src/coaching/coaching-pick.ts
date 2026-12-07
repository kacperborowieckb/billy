import {
  briefSuggestionsOf,
  dailySuggestionsOf,
  effectiveLevelOf,
} from "./coaching-level.ts";
import type { CoachingLevel } from "./coaching-level.ts";
import type { CoachingSignalState } from "./coaching-signal-states.ts";
import { onceOnlyKinds } from "./coaching-signal.ts";
import type { CoachingSignal, CoachingSignalKind } from "./coaching-signal.ts";

export interface SignalMemory {
  readonly state: CoachingSignalState;
  readonly coolDownUntil: string | undefined;
}

export interface PickRequest {
  readonly candidates: readonly CoachingSignal[];
  readonly memory: ReadonlyMap<string, SignalMemory>;
  readonly mutedKinds: readonly CoachingSignalKind[];
  readonly ownerLevel: CoachingLevel;
  readonly routineLevels: ReadonlyMap<string, CoachingLevel | undefined>;
  readonly sentToday: number;
  readonly now: string;
}

export const levelOfSignal = (
  request: Pick<PickRequest, "ownerLevel" | "routineLevels">,
  signal: Pick<CoachingSignal, "routineId">
) =>
  effectiveLevelOf(
    request.ownerLevel,
    request.routineLevels.get(signal.routineId)
  );

const isCoolingDown = (memory: SignalMemory | undefined, now: string) =>
  memory?.coolDownUntil !== undefined && memory.coolDownUntil > now;

const wasOffered = (signal: CoachingSignal, memory: SignalMemory | undefined) =>
  onceOnlyKinds.has(signal.kind) &&
  memory !== undefined &&
  memory.state !== "new";

export const isOfferable = (signal: CoachingSignal, request: PickRequest) => {
  const memory = request.memory.get(signal.key);
  return (
    !request.mutedKinds.includes(signal.kind) &&
    !isCoolingDown(memory, request.now) &&
    !wasOffered(signal, memory) &&
    levelOfSignal(request, signal) !== "off"
  );
};

const pickWithin = (
  request: PickRequest,
  allowanceOf: (level: CoachingLevel) => number
): readonly CoachingSignal[] => {
  const picked: CoachingSignal[] = [];
  for (const signal of request.candidates) {
    const allowance = allowanceOf(levelOfSignal(request, signal));
    if (
      isOfferable(signal, request) &&
      request.sentToday + picked.length < allowance
    ) {
      picked.push(signal);
    }
  }
  return picked;
};

export const pickDaily = (request: PickRequest) =>
  pickWithin(request, dailySuggestionsOf);

export const pickForBrief = (request: PickRequest) =>
  pickWithin(request, briefSuggestionsOf);

export const pickForReview = (request: PickRequest) =>
  request.candidates.find((signal) =>
    isOfferable(signal, { ...request, mutedKinds: [] })
  );
