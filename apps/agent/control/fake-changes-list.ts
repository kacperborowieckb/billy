import { Option, Schema } from "effect";

import { changesToolName } from "../src/receipt/changes-tool-names.ts";
import { fakeUndoCall, fakeUndoMessage } from "./fake-undo.ts";

export const fakeChangesListRequest = "what did you change?";

export const fakeMemoryUndoPrefix = "undo memory change: ";

const ChangesListSchema = Schema.fromJsonString(
  Schema.Struct({
    changes: Schema.Array(
      Schema.Struct({
        undoItemId: Schema.optionalKey(Schema.String),
        changedAt: Schema.String,
        madeIn: Schema.Literals(["chat_or_job", "night"]),
        change: Schema.String,
        about: Schema.optionalKey(Schema.NullOr(Schema.String)),
        replacedBy: Schema.optionalKey(Schema.String),
        reason: Schema.optionalKey(Schema.String),
        undo: Schema.String,
      })
    ),
    followUpHabits: Schema.Array(
      Schema.Struct({
        habit: Schema.String,
        numbers: Schema.Struct({
          usefulPercent: Schema.NullOr(Schema.Int),
          clearLabels: Schema.Int,
          usefulPercentOfOthers: Schema.NullOr(Schema.Int),
          clearLabelsOfOthers: Schema.Int,
        }),
      })
    ),
  })
);

const decodeChangesList = Schema.decodeUnknownOption(ChangesListSchema);

export const isFakeChangesListRequest = (ownerText: string) =>
  ownerText === fakeChangesListRequest ||
  ownerText.startsWith(fakeMemoryUndoPrefix);

const listCall = {
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "call-list-changes",
      type: "function",
      function: {
        name: changesToolName,
        arguments: JSON.stringify({ op: "list" }),
      },
    },
  ],
};

type ChangesList = typeof ChangesListSchema.Type;

const habitText = ({ habit, numbers }: ChangesList["followUpHabits"][number]) =>
  `${habit}: ${numbers.usefulPercent}% of ${numbers.clearLabels} useful, others ${numbers.usefulPercentOfOthers}% of ${numbers.clearLabelsOfOthers}.`;

const changeText = ({
  changedAt,
  madeIn,
  change,
  about,
  replacedBy,
  reason,
  undo,
}: ChangesList["changes"][number]) => {
  const names = [about, replacedBy].filter(Boolean).join(" -> ");
  const what = [change, names].filter(Boolean).join(": ");
  return `${[`${changedAt} (${madeIn}): ${what}`, reason].filter(Boolean).join(". ")} (${undo}).`;
};

const changesText = ({ changes }: ChangesList) =>
  changes.length === 0
    ? "I changed nothing."
    : changes.map(changeText).join("\n");

const listedText = (listed: ChangesList) =>
  [changesText(listed), ...listed.followUpHabits.map(habitText)].join("\n");

export const fakeChangesListMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult === undefined) {
    return listCall;
  }
  const listed = decodeChangesList(toolResult);
  if (Option.isNone(listed)) {
    return fakeUndoMessage(toolResult, systemText);
  }
  if (ownerText === fakeChangesListRequest) {
    return { role: "assistant", content: listedText(listed.value) };
  }
  const wanted = ownerText.slice(fakeMemoryUndoPrefix.length);
  const found = listed.value.changes.find(({ about }) =>
    about?.includes(wanted)
  );
  return found?.undoItemId === undefined
    ? { role: "assistant", content: "Nothing to undo." }
    : fakeUndoCall(found.undoItemId);
};
