import type { UndoInverse } from "./undo-inverse.ts";

type ScheduleInverse = Extract<UndoInverse, { _tag: "RestoreSchedule" }>;
type OpenLoopInverse = Extract<UndoInverse, { _tag: "ReopenOpenLoop" }>;
type ProfileInverse = Extract<UndoInverse, { _tag: "RestoreProfileEntry" }>;

export type SetInverse = ScheduleInverse | OpenLoopInverse | ProfileInverse;

export const isSetInverse = (inverse: UndoInverse): inverse is SetInverse =>
  inverse._tag === "RestoreSchedule" ||
  inverse._tag === "ReopenOpenLoop" ||
  inverse._tag === "RestoreProfileEntry";

const scheduleParts = ({
  more = [],
  ...first
}: ScheduleInverse): readonly ScheduleInverse[] => [
  first,
  ...more.map((part) => ({ _tag: "RestoreSchedule" as const, ...part })),
];

export const openLoopParts = ({
  more = [],
  ...first
}: OpenLoopInverse): readonly OpenLoopInverse[] => [
  first,
  ...more.map((part) => ({ _tag: "ReopenOpenLoop" as const, ...part })),
];

const profileParts = ({
  more = [],
  ...first
}: ProfileInverse): readonly ProfileInverse[] => [
  first,
  ...more.map((part) => ({ _tag: "RestoreProfileEntry" as const, ...part })),
];

export const partsOfSet = (inverse: SetInverse): readonly SetInverse[] => {
  switch (inverse._tag) {
    case "RestoreSchedule": {
      return scheduleParts(inverse);
    }
    case "ReopenOpenLoop": {
      return openLoopParts(inverse);
    }
    case "RestoreProfileEntry": {
      return profileParts(inverse);
    }
    default: {
      return inverse satisfies never;
    }
  }
};

export const recordCountOf = ({ more = [] }: SetInverse) => more.length + 1;

export const reversesSeveral = (inverse: SetInverse) =>
  recordCountOf(inverse) > 1;
