import { Option, Schema } from "effect";

import { listMemoryChangesToolName } from "../src/night-review/list-memory-changes-tool-name.ts";
import { fakeUndoCall, fakeUndoMessage } from "./fake-undo.ts";

export const fakeMemoryChangesRequest = "what did you change in your memory?";

export const fakeMemoryUndoPrefix = "undo memory change: ";

const MemoryChangesSchema = Schema.fromJsonString(
  Schema.Struct({
    changes: Schema.Array(
      Schema.Struct({
        undoItemId: Schema.String,
        changedAt: Schema.String,
        change: Schema.String,
        about: Schema.NullOr(Schema.String),
        replacedBy: Schema.optionalKey(Schema.String),
        reason: Schema.String,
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

const decodeMemoryChanges = Schema.decodeUnknownOption(MemoryChangesSchema);

export const isFakeMemoryChangesRequest = (ownerText: string) =>
  ownerText === fakeMemoryChangesRequest ||
  ownerText.startsWith(fakeMemoryUndoPrefix);

const listCall = {
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "call-list-memory-changes",
      type: "function",
      function: { name: listMemoryChangesToolName, arguments: "{}" },
    },
  ],
};

type MemoryChanges = typeof MemoryChangesSchema.Type;

const habitText = ({
  habit,
  numbers,
}: MemoryChanges["followUpHabits"][number]) =>
  `${habit}: ${numbers.usefulPercent}% of ${numbers.clearLabels} useful, others ${numbers.usefulPercentOfOthers}% of ${numbers.clearLabelsOfOthers}.`;

const changesText = ({ changes }: MemoryChanges) =>
  changes.length === 0
    ? "I changed nothing."
    : changes
        .map(
          ({ changedAt, change, about, replacedBy, reason, undo }) =>
            `${changedAt}: ${change}: ${[about, replacedBy].filter(Boolean).join(" -> ")}. ${reason} (${undo}).`
        )
        .join("\n");

const listedText = (listed: MemoryChanges) =>
  [changesText(listed), ...listed.followUpHabits.map(habitText)].join("\n");

export const fakeMemoryChangesMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult === undefined) {
    return listCall;
  }
  const listed = decodeMemoryChanges(toolResult);
  if (Option.isNone(listed)) {
    return fakeUndoMessage(toolResult, systemText);
  }
  if (ownerText === fakeMemoryChangesRequest) {
    return { role: "assistant", content: listedText(listed.value) };
  }
  const wanted = ownerText.slice(fakeMemoryUndoPrefix.length);
  const found = listed.value.changes.find(({ about }) =>
    about?.includes(wanted)
  );
  return found === undefined
    ? { role: "assistant", content: "Nothing to undo." }
    : fakeUndoCall(found.undoItemId);
};
