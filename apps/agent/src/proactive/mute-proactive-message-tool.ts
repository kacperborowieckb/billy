import { Effect, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import {
  targetArguments,
  textArgument,
  valueArgument,
} from "../approval/deciding-values.ts";
import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { noteRecordsOf } from "../notes/note-records.ts";
import { noteText } from "../notes/note-summary.ts";
import type { Note, Notes } from "../notes/notes.ts";
import { textForModel } from "../notes/recalled-note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { targetTitle } from "../receipt/target-label.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { ProactiveMessages } from "./proactive-messages.ts";
import { normalizeKind } from "./proactive-mutes.ts";
import type { ProactiveMutes } from "./proactive-mutes.ts";
import { muteProactiveMessageToolName } from "./proactive-tool-names.ts";

export { muteProactiveMessageToolName };

export const muteNotChangedMessage =
  "The mute was not changed. Tell the Owner that you could not change it.";

export const nothingToMuteMessage = `No Proactive Message is connected to this message, and no target was given. Ask the Owner which Open Loop or which kind they mean, then call ${muteProactiveMessageToolName} again with openLoopIds or kind. Use ${muteProactiveMessageToolName} with action list to see what is muted.`;

export const unknownOpenLoopsMessage = (noteIds: readonly string[]) =>
  `These ids are not Notes of the Owner: ${noteIds.join(", ")}. Nothing was changed. Use ids from list_open_loops or search_notes.`;

export interface MuteProactiveMessageToolServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly notes: Notes["Service"];
  readonly proactiveMessages: ProactiveMessages["Service"];
  readonly undos: ChangeUndos["Service"];
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

const MuteInput = Schema.Struct({
  action: Schema.Literals(["mute", "undo", "list"]).pipe(
    Schema.annotate({
      description:
        "mute: the Owner wants less of this. undo: the Owner wants the mute removed. list: show what is muted.",
    })
  ),
  scope: Schema.optionalKey(
    Schema.Literals(["open_loops", "kind"]).pipe(
      Schema.annotate({
        description:
          "open_loops (default): the Open Loops of the Proactive Message that this message follows, or those in openLoopIds. kind: all Open Loops of their kinds, or of the kind that you give.",
      })
    )
  ),
  openLoopIds: Schema.optionalKey(
    Schema.Array(Schema.String).pipe(
      Schema.annotate({
        description:
          "The Open Loop ids to mute or unmute. Leave them out to use the Open Loops of the Proactive Message that this message follows.",
      })
    )
  ),
  kind: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "With scope kind: the Open Loop kind, for example task. Leave it out to use the kinds of the Proactive Message that this message follows.",
      })
    )
  ),
});

const kindsOf = (loops: readonly Pick<Note, "openLoop">[]) => [
  ...new Set(
    loops.flatMap(({ openLoop }) =>
      openLoop === undefined ? [] : [normalizeKind(openLoop.kind)]
    )
  ),
];

const allOfKindText = (kind: string) =>
  `all Open Loops of kind ${quoted(kind)}`;

export const muteProactiveMessageTool = (
  {
    preferences,
    notes,
    proactiveMessages,
    undos,
    progress,
    redactor,
  }: MuteProactiveMessageToolServices,
  eventId: string,
  ownerMessageEventIds: readonly string[] = [eventId]
) => {
  const connectedProactiveMessage = Effect.fnUntraced(
    function* connectedProactiveMessage() {
      const connections = yield* Effect.all(
        ownerMessageEventIds.map((ownerMessageEventId) =>
          proactiveMessages.connectedTo(ownerMessageEventId)
        )
      );
      return connections.find((connection) => connection !== undefined);
    }
  );

  const targetsOf = Effect.fnUntraced(function* targetsOf(
    input: typeof MuteInput.Type
  ) {
    const connected = yield* connectedProactiveMessage();
    const loops = yield* notes.byIds(
      input.openLoopIds ?? connected?.openLoopIds ?? []
    );
    const noteIds = input.openLoopIds ?? loops.map(({ noteId }) => noteId);
    const found = new Set(loops.map(({ noteId }) => noteId));
    const unknown = noteIds.filter((noteId) => !found.has(noteId));
    if (unknown.length > 0) {
      return yield* new ToolFailed({
        message: unknownOpenLoopsMessage(unknown),
      });
    }
    const targets: ProactiveMutes =
      input.scope === "kind"
        ? {
            openLoopIds: [],
            kinds:
              input.kind === undefined
                ? kindsOf(loops)
                : [normalizeKind(input.kind)],
          }
        : { openLoopIds: noteIds, kinds: [] };
    if (targets.openLoopIds.length === 0 && targets.kinds.length === 0) {
      return yield* new ToolFailed({ message: nothingToMuteMessage });
    }
    return { targets, loops };
  });

  const withMutedOpenLoopsOfKinds = Effect.fnUntraced(
    function* withMutedOpenLoopsOfKinds(requested: ProactiveMutes) {
      const mutes = yield* preferences.proactiveMutes;
      const mutedLoops = yield* notes.byIds(mutes.openLoopIds);
      const coveredIds = mutedLoops
        .filter(
          ({ openLoop }) =>
            openLoop !== undefined &&
            requested.kinds.includes(normalizeKind(openLoop.kind))
        )
        .map(({ noteId }) => noteId);
      return {
        openLoopIds: [...new Set([...requested.openLoopIds, ...coveredIds])],
        kinds: requested.kinds,
      } satisfies ProactiveMutes;
    }
  );

  const resolveMuteTargets = Effect.fnUntraced(function* resolveMuteTargets(
    input: typeof MuteInput.Type
  ) {
    if (input.action === "list") {
      return { _tag: "List" } as const;
    }
    const { targets: requested, loops } = yield* targetsOf(input);
    const targets =
      input.action === "undo" && input.scope === "kind"
        ? yield* withMutedOpenLoopsOfKinds(requested)
        : requested;
    return {
      _tag: "Change",
      action: input.action,
      targets,
      openLoops: loops.filter(({ noteId }) =>
        requested.openLoopIds.includes(noteId)
      ),
      kindSources:
        input.scope === "kind" && input.kind === undefined ? loops : [],
    } as const;
  });

  type MuteRequest = Effect.Success<ReturnType<typeof resolveMuteTargets>>;

  const muteLineOf = (
    request: MuteRequest,
    kindTextsOf: (
      change: Extract<MuteRequest, { readonly _tag: "Change" }>
    ) => readonly string[]
  ) => {
    if (request._tag === "List") {
      return "Show what is muted";
    }
    const verb = request.action === "mute" ? "Mute" : "Remove the Mute of";
    const named = [...request.openLoops.map(noteText), ...kindTextsOf(request)];
    return `${verb} ${named.join(", ")}`;
  };

  const muteTargetLabelOf = (request: MuteRequest) => {
    if (request._tag === "List") {
      return {};
    }
    const verb =
      request.action === "mute" ? "Mute of" : "removal of the Mute of";
    const loops = request.openLoops.map(({ text }) => targetTitle(text));
    const labelOf = (kinds: readonly string[]) =>
      `${verb} ${[...loops, ...kinds].join(", ")}`;
    const storedKinds = request.targets.kinds.map(
      (kind) => `all Open Loops of kind ${targetTitle(kind)}`
    );
    const kindsFromNotes = request.kindSources.length > 0;
    return {
      ran: labelOf(storedKinds),
      notRun: labelOf(
        kindsFromNotes || storedKinds.length === 0
          ? storedKinds
          : ["a kind of Open Loop"]
      ),
    };
  };

  const resolveMute = (input: typeof MuteInput.Type) =>
    resolveMuteTargets(input).pipe(
      Effect.mapError((failure) =>
        failure instanceof ToolFailed
          ? failure
          : new ToolFailed({ message: muteNotChangedMessage })
      )
    );

  return recordedTool(
    { eventId, progress, redactor },
    {
      name: muteProactiveMessageToolName,
      callClass: "Read",
      callClassOfInput: ({ action }) =>
        action === "list" ? "Read" : "Undoable",
      decidingValues: ({ action, scope, openLoopIds = [], kind }) =>
        noteRecordsOf(notes).pipe(
          Effect.map((records) => [
            ...valueArgument("action", MuteInput.fields.action, action),
            ...valueArgument("scope", MuteInput.fields.scope, scope),
            ...targetArguments("openLoopIds", openLoopIds, records),
            ...textArgument("kind", kind),
          ])
        ),
      change: {
        words: "change to a mute",
        reads: ({ action }) => action === "list",
      },
      resolve: resolveMute,
      targetLabel: muteTargetLabelOf,
      approvalSummary: (request) =>
        muteLineOf(request, ({ targets }) => targets.kinds.map(allOfKindText)),
      actionSummary: (request) =>
        muteLineOf(request, ({ targets, kindSources }) =>
          kindSources.length === 0
            ? targets.kinds.map(allOfKindText)
            : [
                `all Open Loops of the kind that ${kindSources.map(noteText).join(", ")} has at the tap, now ${targets.kinds.map((kind) => quoted(kind)).join(", ")}`,
              ]
        ),
      undoable: ({ action }) => action !== "list",
      fixTarget: {
        keyOf: ({ action, scope, kind, openLoopIds = [] }) =>
          JSON.stringify([
            action,
            scope ?? "open_loops",
            kind ?? null,
            [...new Set(openLoopIds)].toSorted(),
          ]),
        isMiss: () => false,
      },
      ability: {
        group: "Settings",
        hint: 'Send fewer follow-ups when the Owner says "less of this" about a Proactive Message, for its Open Loops or for their kind, and undo it.',
      },
      description: `Save, undo, or list the Owner's request for less of a kind of Proactive Message. Call it with action mute when the Owner says "less of this", "stop nagging me about this", or similar, as a message right after a Proactive Message. The default scope is the Open Loops of that message. It can be unclear whether the Owner means these Open Loops or all Open Loops of their kind. Then save the default now. Offer the whole kind with ${makeProposalToolName}, and ask no yes or no question. The action is this tool with action mute, scope kind, and the openLoopIds from the first result. Call it with that input yourself only when the Owner asks for the whole kind in words. A later message is not connected to the Proactive Message. An undo with scope kind also removes the Open Loop mutes of those kinds. A muted Open Loop or kind gets no follow-up of its own and appears only in the Brief. This means less often, not never. When the Owner wants it to stop for good, close the Open Loop or cancel the Schedule with the other tools instead. Call it with action undo when the Owner wants the mute removed. Say that you changed a mute only after the tool succeeded.`,
      inputSchema: MuteInput,
      failureMessage: muteNotChangedMessage,
      work: Effect.fnUntraced(function* muteEffect(
        request: MuteRequest,
        { toolCallId }
      ) {
        if (request._tag === "List") {
          const mutes = yield* preferences.proactiveMutes;
          const loops = yield* notes.byIds(mutes.openLoopIds);
          return {
            kinds: mutes.kinds,
            openLoops: loops.map((note) => ({
              noteId: note.noteId,
              text: textForModel(note),
            })),
          };
        }
        const { action, targets } = request;
        const result = yield* withPreferenceUndo(
          { preferences, undos },
          { key: "muted_proactive_messages", eventId, toolCallId },
          preferences.changeProactiveMutes(
            {
              change: action === "mute" ? "muted" : "unmuted",
              targets,
            },
            eventId
          )
        );
        return {
          action,
          openLoopIds: targets.openLoopIds,
          kinds: targets.kinds,
          changed: result.changed,
          mutedOpenLoopIds: result.mutes.openLoopIds,
          mutedKinds: result.mutes.kinds,
        };
      }),
    }
  );
};
