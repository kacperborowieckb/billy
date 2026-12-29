import { notesOperationKey } from "../notes/notes-tool-names.ts";
import { updateProfileToolName } from "../profile/update-profile-tool.ts";
import { cancelledSetNameOf } from "../schedule/cancelled-kinds.ts";
import { schedulesOperationKey } from "../schedule/schedules-tool-names.ts";
import { meteredSettingOf } from "../settings/settings-names.ts";
import type { ReversedChangeWords } from "./reversed-change.ts";
import { recordCountOf, reversesSeveral } from "./set-inverse.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export const profileWordsOf = (
  inverse: Extract<UndoInverse, { readonly _tag: "RestoreProfileEntry" }>
): ReversedChangeWords => {
  if (reversesSeveral(inverse)) {
    const facts = `${recordCountOf(inverse)} facts`;
    return {
      tool: updateProfileToolName,
      change: `${facts} were removed from the Profile`,
      undo: `put the ${facts} back into the Profile`,
    };
  }
  return {
    tool: updateProfileToolName,
    change: `A fact was ${inverse.change === "added" ? "added to" : "removed from"} the Profile`,
    undo:
      inverse.change === "added"
        ? "remove the added fact from the Profile"
        : "put the removed fact back into the Profile",
  };
};

export const cancelWordsOf = (
  inverse: Extract<UndoInverse, { readonly _tag: "RestoreSchedule" }>
): ReversedChangeWords => {
  const { kind, more = [] } = inverse;
  if (kind === "Brief") {
    return {
      tool: meteredSettingOf("brief"),
      change: "The Brief was turned off",
      undo: "turn the Brief on again",
    };
  }
  if (more.length === 0) {
    return {
      tool: schedulesOperationKey("cancel"),
      change: `A ${kind} was cancelled`,
      undo: `put the ${kind} back`,
    };
  }
  const cancelled = `${more.length + 1} ${cancelledSetNameOf([kind, ...more.map((part) => part.kind)])}`;
  return {
    tool: schedulesOperationKey("cancel"),
    change: `${cancelled} were cancelled`,
    undo: `put the ${cancelled} back`,
  };
};

export const closeWordsOf = (
  inverse: Extract<UndoInverse, { readonly _tag: "ReopenOpenLoop" }>
): ReversedChangeWords => {
  const { reason } = inverse.closed;
  const count = recordCountOf(inverse);
  return reversesSeveral(inverse)
    ? {
        tool: notesOperationKey("close_loop"),
        change: `${count} Open Loops were closed with the reason ${reason}`,
        undo: `open the ${count} Open Loops again`,
      }
    : {
        tool: notesOperationKey("close_loop"),
        change: `An Open Loop was closed with the reason ${reason}`,
        undo: "open the Open Loop again",
      };
};
