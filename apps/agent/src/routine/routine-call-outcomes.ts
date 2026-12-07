import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { changing } from "../receipt/tool-change.ts";
import type { ToolChange } from "../receipt/tool-change.ts";
import {
  entryGoneReasonForOwner,
  routineGoneReasonForOwner,
  routineNotChangedMessage,
  staleRoutineReasonForOwner,
} from "./change-routine-input.ts";
import type { ChangeRoutineCall } from "./change-routine-input.ts";
import type { CurrentRoutine } from "./routine-changes.ts";
import { labelsFoundInWords } from "./routine-labels.ts";
import type { RoutineChangeKind } from "./routine-receipt.ts";
import type { RoutineTarget } from "./routine-target.ts";

const labelsAreTheOwners = (
  {
    markedUntrusted,
    ownerWords,
  }: Pick<WorkCall, "markedUntrusted" | "ownerWords">,
  target: RoutineTarget
) =>
  !markedUntrusted ||
  (ownerWords !== undefined && labelsFoundInWords(target, ownerWords));

export const sourceTrustOf = (
  call: Pick<WorkCall, "ownerApproval" | "markedUntrusted" | "ownerWords">,
  target: RoutineTarget
) =>
  call.ownerApproval?.questionTurn.trustLevel ??
  (labelsAreTheOwners(call, target) ? "owner" : "untrusted");

export const checkedValuesTrustOf = ({
  ownerApproval,
}: Pick<WorkCall, "ownerApproval">) =>
  ownerApproval?.questionTurn.trustLevel ?? "owner";

export const stateChangeKindOf = (
  target: Extract<RoutineTarget, { readonly op: "pause" | "hold" | "resume" }>
): RoutineChangeKind => {
  if (target.op === "hold") {
    return { _tag: "Held", until: target.until };
  }
  return { _tag: target.op === "pause" ? "Paused" : "Resumed" };
};

export const notCurrentFailure = (
  current: Exclude<CurrentRoutine, { readonly _tag: "Current" }>
) =>
  new ToolFailed({
    message: routineNotChangedMessage,
    reasonForOwner:
      current._tag === "RoutineGone"
        ? routineGoneReasonForOwner
        : staleRoutineReasonForOwner,
  });

export const refusedFailure = (problems: readonly string[]) =>
  new ToolFailed({
    message: `${routineNotChangedMessage} ${problems.join("; ")}`,
  });

export const entryGoneFailure = () =>
  new ToolFailed({
    message: routineNotChangedMessage,
    reasonForOwner: entryGoneReasonForOwner,
  });

export const changeOfCall = ({ op }: ChangeRoutineCall): ToolChange => {
  if (op === "set_up") {
    return changing("new Routine");
  }
  if (op === "coaching") {
    return changing("change to coaching");
  }
  return op === "log" || op === "confirm"
    ? changing("Routine log")
    : changing("change to a Routine");
};
