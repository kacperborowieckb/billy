import { Option, Schema } from "effect";

import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { nextLocalMinute } from "./fake-schedule.ts";

export const fakeFollowUpRequestPrefix = "follow up: ";
export const fakeFollowUpClosePrefix = "close from the follow-up: ";
export const fakeNextCheckPrefix = "next check: ";

const ListedOpenLoopsSchema = Schema.fromJsonString(
  Schema.Struct({
    openLoops: Schema.Array(
      Schema.Struct({ noteId: Schema.String, text: Schema.String })
    ),
  })
);

const SetFollowUpSchema = Schema.fromJsonString(
  Schema.Struct({
    action: Schema.Struct({ prompt: Schema.String }),
    due: Schema.String,
  })
);

const decodeListed = Schema.decodeUnknownOption(ListedOpenLoopsSchema);
const decodeSet = Schema.decodeUnknownOption(SetFollowUpSchema);

const toolCall = (name: string, input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-follow-up-${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const say = (content: string) => ({ role: "assistant", content });

const followUpCall = (noteId: string, prompt: string, localDueTime: string) =>
  toolCall(schedulesToolName, {
    op: "set",
    action: { _tag: "RunPrompt", prompt },
    localDueTime,
    openLoopIds: [noteId],
  });

const followUpWithFocusCall = (
  noteId: string,
  focus: string,
  localDueTime: string
) =>
  toolCall(schedulesToolName, {
    op: "set",
    action: { _tag: "RunPrompt", prompt: focus },
    localDueTime,
    openLoopIds: [noteId],
    focus,
  });

export const fakeFollowUpRequest = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  const words = ownerText.slice(fakeFollowUpRequestPrefix.length);
  if (toolResult === undefined) {
    return toolCall(notesToolName, { op: "open_loops" });
  }
  const set = decodeSet(toolResult);
  if (Option.isSome(set)) {
    return say(`Follow-up set for ${set.value.due}`);
  }
  const match = decodeListed(toolResult).pipe(
    Option.flatMapNullishOr(({ openLoops }) =>
      openLoops.find(({ text }) => text.includes(words))
    )
  );
  return Option.isSome(match)
    ? followUpWithFocusCall(
        match.value.noteId,
        `${fakeFollowUpClosePrefix}${match.value.noteId}`,
        Option.getOrElse(nextLocalMinute(systemText), () => "")
      )
    : say(`Nothing open matches: ${words}`);
};

export const fakeFollowUpRun = (
  prompt: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? toolCall(notesToolName, {
        op: "close_loop",
        noteIds: [
          prompt.slice(
            prompt.indexOf(fakeFollowUpClosePrefix) +
              fakeFollowUpClosePrefix.length
          ),
        ],
        reason: "done",
      })
    : say(`Follow-up run: ${toolResult}`);

export const fakeNextCheck = (
  openLoopLine: string,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    const [, noteId = ""] = openLoopLine.split(" ");
    return followUpCall(
      noteId,
      openLoopLine.slice(openLoopLine.indexOf(fakeNextCheckPrefix)),
      "2099-01-01T09:00"
    );
  }
  return Option.match(decodeSet(toolResult), {
    onNone: () => say(`Follow-up not set: ${toolResult}`),
    onSome: ({ action }) => say(`Stored follow-up prompt: ${action.prompt}`),
  });
};
