import { Effect, Option, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import {
  noDecidingValues,
  targetArguments,
  textArgument,
} from "../approval/deciding-values.ts";
import {
  savedTexts,
  savingRunOfCall,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { SavingRun } from "../approval/saved-value-trust.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import {
  noteSourceOfBurst,
  ownerWordsOfBurst,
  ownerWordsOfTurn,
  trustLevelOfBurst,
} from "../personal-agent/burst.ts";
import type { Burst, BurstNoteSource } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { knownNotesOf } from "./known-notes.ts";
import { noteIdListSchema } from "./note-id-list-schema.ts";
import { noteRecordsOf } from "./note-records.ts";
import { noteText, openLoopText } from "./note-summary.ts";
import { noteToolFailureMessage } from "./note-tool-failure-message.ts";
import type { NoteToolServices } from "./note-tool-services.ts";
import { leastTrusted } from "./note.ts";
import type { NoteSource } from "./note.ts";
import { isStillKeptAs } from "./notes.ts";
import {
  newOpenLoopArguments,
  OpenLoopInputSchema,
  openLoopRequestOf,
} from "./open-loop-input.ts";
import { openLoopForModel, textForModel } from "./recalled-note.ts";

export const captureNoteToolName = "capture_note";

export const noteNotKeptMessage =
  "The Note was not kept. Tell the Owner that you could not keep it.";

export const messageNotNamedMessage =
  "These Owner messages hold a forwarded message together with other messages, so the Note must name the message it keeps. Nothing was kept. Call capture_note again with message set to the number in the [Message n of m] label of the message to keep.";

export const messageOutsideBurstMessage = (message: number, count: number) =>
  `There is no Owner message ${message} in this Turn: its Owner messages are numbered 1 to ${count}. Nothing was kept. Call capture_note again with message set to the number in the [Message n of m] label of the message to keep.`;

export const noteChangedSinceKeptMessage =
  "A Note from this Owner message was kept before and differs now, so nothing was changed. Tell the Owner this, and call search_notes to see the Note.";

export const noOwnerMessageMessage =
  "This Turn has no Owner message to keep, so nothing was kept. Ask the Owner to send what to keep.";

const CaptureNoteInput = Schema.Struct({
  text: Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u)),
    Schema.annotate({
      description:
        "What to keep, in the Owner's words. For a link, the comment.",
    })
  ),
  url: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(Schema.isPattern(/^https?:\/\/\S+$/u)),
      Schema.annotate({
        description: "The link to keep, when the Owner sent one.",
      })
    )
  ),
  message: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.annotate({
        description:
          "The number in the [Message n of m] label of the Owner message to keep, when the Owner messages are numbered. The Note keeps that message as its source, and for a forwarded message its forwarded text.",
      })
    )
  ),
  linkedNoteIds: Schema.optionalKey(
    noteIdListSchema(
      "Note ids of existing Notes that this Note relates to. Use ids that search_notes or capture_note returned."
    )
  ),
  openLoop: Schema.optionalKey(OpenLoopInputSchema),
});

const keptTextOf = (source: NoteSource, text: string) =>
  source.forwardedText ?? text;

const refusalOfSource = (
  chosen: Exclude<BurstNoteSource, { readonly _tag: "Named" }>,
  message: number | undefined
) =>
  chosen._tag === "NotNamed"
    ? messageNotNamedMessage
    : messageOutsideBurstMessage(message ?? 0, chosen.count);

export interface NoteOrigin {
  readonly burst: Option.Option<Burst>;
  readonly sourceWithNoBurst?: Effect.Effect<Option.Option<NoteSource>>;
}

const sourceOrRefusal = Effect.fnUntraced(function* sourceOrRefusal(
  { burst, sourceWithNoBurst = Effect.succeedNone }: NoteOrigin,
  message: number | undefined
) {
  if (Option.isNone(burst)) {
    const source = yield* sourceWithNoBurst;
    return Option.isSome(source)
      ? source.value
      : yield* new ToolFailed({ message: noOwnerMessageMessage });
  }
  const chosen = noteSourceOfBurst(burst.value, message);
  return chosen._tag === "Named"
    ? chosen.source
    : yield* new ToolFailed({ message: refusalOfSource(chosen, message) });
});

const resolveCapture = (
  { notes, ownerTimeZone }: Pick<NoteToolServices, "notes" | "ownerTimeZone">,
  origin: NoteOrigin
) =>
  Effect.fnUntraced(function* resolveCaptureEffect({
    text,
    url,
    message,
    linkedNoteIds = [],
    openLoop,
  }: typeof CaptureNoteInput.Type) {
    const source = yield* sourceOrRefusal(origin, message);
    const openLoopRequest = yield* openLoopRequestOf(openLoop, ownerTimeZone, {
      toolName: captureNoteToolName,
      consequence: "Nothing was kept.",
    });
    const linkedNotes = yield* knownNotesOf(notes, linkedNoteIds, {
      consequence: "Nothing was kept.",
      readFailed: noteNotKeptMessage,
    });
    return {
      text: keptTextOf(source, text),
      url,
      source,
      linkedNoteIds,
      linkedNotes,
      openLoop,
      openLoopRequest,
    };
  });

const recordedTextOf = (
  burst: Option.Option<Burst>,
  { text, message }: typeof CaptureNoteInput.Type
) =>
  Option.match(burst, {
    onNone: () => ({ text, trustLevel: "untrusted" as const }),
    onSome: (messages) => {
      const chosen = noteSourceOfBurst(messages, message);
      return {
        text: chosen._tag === "Named" ? keptTextOf(chosen.source, text) : text,
        trustLevel: trustLevelOfBurst(messages),
      };
    },
  });

const savedSourceOf = (
  source: NoteSource,
  saved: {
    readonly text: string;
    readonly url: string | undefined;
    readonly openLoopKind: string | undefined;
  },
  run: SavingRun
): NoteSource => ({
  ...source,
  trustLevel: leastTrusted([
    source.trustLevel,
    trustLevelOfSavedValues(
      savedTexts([saved.text, saved.url, saved.openLoopKind]),
      run
    ),
  ]),
});

const keepsOnlyTheSentMessage = (
  burst: Option.Option<Burst>,
  { linkedNoteIds = [] }: typeof CaptureNoteInput.Type
) =>
  linkedNoteIds.length === 0 &&
  Option.exists(
    burst,
    (messages) =>
      ownerWordsOfBurst(messages) === undefined &&
      messages.every(({ file }) => file === undefined)
  );

export const captureNoteTool = (
  { notes, ownerTimeZone, progress, redactor, undos }: NoteToolServices,
  origin: NoteOrigin,
  eventId: string
) => {
  const { burst } = origin;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: captureNoteToolName,
      callClass: "Undoable",
      change: changing("new Note"),
      createsNew: true,
      undoable: () => true,
      resolve: resolveCapture({ notes, ownerTimeZone }, origin),
      decidingValues: (input) =>
        keepsOnlyTheSentMessage(burst, input)
          ? noDecidingValues()
          : noteRecordsOf(notes).pipe(
              Effect.map((records) => [
                ...textArgument("text", recordedTextOf(burst, input).text),
                ...textArgument("url", input.url),
                ...targetArguments(
                  "linkedNoteIds",
                  input.linkedNoteIds ?? [],
                  records
                ),
                ...newOpenLoopArguments(input.openLoop),
              ])
            ),
      targetLabel: ({ text }) => ({
        ran: `Note ${targetTitle(text)}`,
        spoken: {
          ran: spokenChange("save", `the note ${targetTitle(text)}`, [
            spokenNameOf(text),
          ]),
        },
      }),
      approvalSummary: ({ text, url, openLoop, linkedNotes }) =>
        [
          `Keep Note ${quoted(text)}`,
          ...(url === undefined ? [] : [`with link ${quoted(url)}`]),
          ...(openLoop === undefined ? [] : [openLoopText(openLoop)]),
          ...(linkedNotes.length === 0
            ? []
            : [`link to ${linkedNotes.map(noteText).join(", ")}`]),
        ].join(", "),
      ability: {
        group: "Notes",
        hint: "Keep a note, a task, a text, or a link.",
        core: true,
      },
      description:
        'Keep a Note for the Owner: a task, a text, a link, or a text with a link. Does not open the link. Give openLoop when the Note is something to do or to come back to, with a short kind, for example task, and localDueTime when it has a due date. A fact, such as "Tom likes Osteria", gets no Open Loop. Fails with a message when a due time is given and the time zone of the Owner is not known.',
      inputSchema: CaptureNoteInput,
      failureMessage: (cause) =>
        noteToolFailureMessage(cause, {
          unknownNotesConsequence: "Nothing was kept.",
          otherwise: noteNotKeptMessage,
        }),
      recordedInput: (input) => {
        const { text, trustLevel } = recordedTextOf(burst, input);
        return {
          ...input,
          text: textForModel({ text, trustLevel }),
          ...(input.openLoop === undefined
            ? {}
            : {
                openLoop: {
                  ...input.openLoop,
                  kind: textForModel({
                    text: input.openLoop.kind,
                    trustLevel,
                  }),
                },
              }),
        };
      },
      work: Effect.fnUntraced(function* captureNoteEffect(
        { text, url, source, linkedNoteIds, openLoopRequest },
        call
      ) {
        const { ownerApproval, toolCallId } = call;
        const request = {
          text,
          url,
          linkedNoteIds,
          openLoop: openLoopRequest,
        };
        const capture = yield* notes.capture({
          ...request,
          source: savedSourceOf(
            source,
            { text, url, openLoopKind: openLoopRequest?.kind },
            savingRunOfCall(call, ownerWordsOfTurn(burst))
          ),
        });
        const { note, alreadyKept, linkedNoteIds: linked } = capture;
        if (
          ownerApproval !== undefined &&
          alreadyKept &&
          !isStillKeptAs(capture, request)
        ) {
          return yield* new ToolFailed({
            message: noteChangedSinceKeptMessage,
            reasonForOwner: "The Note changed after this was offered",
          });
        }
        if (!alreadyKept) {
          yield* undos
            .record({
              eventId,
              toolCallId,
              inverse: {
                _tag: "RemoveNote",
                ...(yield* notes.captureStateOf(note)),
              },
            })
            .pipe(Effect.orDie);
        }
        return {
          noteId: note.noteId,
          text: textForModel(note),
          url: note.url ?? null,
          alreadyKept,
          linkedNoteIds: linked,
          openLoop: openLoopForModel(note, yield* ownerTimeZone),
        };
      }),
    }
  );
};
