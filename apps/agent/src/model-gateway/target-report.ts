import type { TargetLabelOf } from "../receipt/target-label.ts";

export interface TargetReport {
  readonly declaresUndoable?: boolean;
  readonly targetLabelOf?: TargetLabelOf;
}

export const targetReportOf = ({
  undoable,
  targetLabelOf,
}: {
  readonly undoable?: unknown;
  readonly targetLabelOf?: TargetLabelOf | undefined;
}): TargetReport => ({
  declaresUndoable: undoable !== undefined,
  ...(targetLabelOf === undefined ? {} : { targetLabelOf }),
});
