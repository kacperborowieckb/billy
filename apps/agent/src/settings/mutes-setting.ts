import { Effect, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import {
  targetArguments,
  textArgument,
  valueArgument,
} from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import { noteRecordsOf } from "../notes/note-records.ts";
import { noteText } from "../notes/note-summary.ts";
import type { Note, Notes } from "../notes/notes.ts";
import { textForModel } from "../notes/recalled-note.ts";
import type { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { normalizeKind } from "../proactive/proactive-mutes.ts";
import type { ProactiveMutes } from "../proactive/proactive-mutes.ts";
import { withPreferenceUndo } from "../receipt/preference-undo.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { failingWith } from "./setting.ts";
import type { Setting, SettingServices, SettingTarget } from "./setting.ts";
import { settingsWith } from "./settings-names.ts";

export const muteNotChangedMessage =
  "The mute was not changed. Tell the Owner that you could not change it.";

export const nothingToMuteMessage = `No Proactive Message is connected to this message, and no target was given. Ask the Owner which Open Loop or which kind they mean, then call ${settingsWith("mutes")} again with openLoopIds or kind. Use action list to see what is muted.`;

export const unknownOpenLoopsMessage = (noteIds: readonly string[]) =>
  `These ids are not Notes of the Owner: ${noteIds.join(", ")}. Nothing was changed. Use ids from list_open_loops or search_notes.`;

export interface MutesServices extends SettingServices {
  readonly notes: Notes["Service"];
  readonly proactiveMessages: ProactiveMessages["Service"];
  readonly ownerMessageEventIds: readonly string[];
}

export const mutesFields = {
  action: Schema.Literals(["mute", "undo", "list"]).pipe(
    Schema.annotate({
      description:
        "With op mutes. mute: the Owner wants less of this. undo: the Owner wants the mute removed. list: show what is muted.",
    })
  ),
  scope: Schema.optionalKey(
    Schema.Literals(["open_loops", "kind"]).pipe(
      Schema.annotate({
        description:
          "With op mutes. open_loops (default): the Open Loops of the Proactive Message that this message follows, or those in openLoopIds. kind: all Open Loops of their kinds, or of the kind that you give.",
      })
    )
  ),
  openLoopIds: Schema.optionalKey(
    Schema.Array(Schema.String).pipe(
      Schema.annotate({
        description:
          "With op mutes: the Open Loop ids to mute or unmute. Leave them out to use the Open Loops of the Proactive Message that this message follows.",
      })
    )
  ),
  kind: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "With op mutes and scope kind: the Open Loop kind, for example task. Leave it out to use the kinds of the Proactive Message that this message follows.",
      })
    )
  ),
};

const MutesInputSchema = Schema.Struct(mutesFields);

type MutesInput = typeof MutesInputSchema.Type;

const kindsOf = (loops: readonly Pick<Note, "openLoop">[]) => [
  ...new Set(
    loops.flatMap(({ openLoop }) =>
      openLoop === undefined ? [] : [normalizeKind(openLoop.kind)]
    )
  ),
];

const allOfKindText = (kind: string) =>
  `all Open Loops of kind ${quoted(kind)}`;

const failing = failingWith(() => muteNotChangedMessage);

export const mutesSetting = (
  services: MutesServices,
  input: MutesInput
): Setting => {
  const {
    preferences,
    notes,
    proactiveMessages,
    eventId,
    ownerMessageEventIds,
  } = services;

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

  const targetsOf = Effect.fnUntraced(function* targetsOf() {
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

  const resolveMuteTargets = Effect.gen(function* resolveMuteTargetsEffect() {
    if (input.action === "list") {
      return { _tag: "List" } as const;
    }
    const { targets: requested, loops } = yield* targetsOf();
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

  type MuteRequest = Effect.Success<typeof resolveMuteTargets>;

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

  const listMutes = Effect.gen(function* listMutesEffect() {
    const mutes = yield* preferences.proactiveMutes;
    const loops = yield* notes.byIds(mutes.openLoopIds);
    return {
      kinds: mutes.kinds,
      openLoops: loops.map((note) => ({
        noteId: note.noteId,
        text: textForModel(note),
      })),
    };
  });

  const changeMutes = Effect.fnUntraced(function* changeMutes(
    { action, targets }: Extract<MuteRequest, { readonly _tag: "Change" }>,
    toolCallId: string
  ) {
    const result = yield* withPreferenceUndo(
      services,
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
  });

  const targetOf = (request: MuteRequest): SettingTarget => ({
    label: muteTargetLabelOf(request),
    approvalSummary: muteLineOf(request, ({ targets }) =>
      targets.kinds.map(allOfKindText)
    ),
    actionSummary: muteLineOf(request, ({ targets, kindSources }) =>
      kindSources.length === 0
        ? targets.kinds.map(allOfKindText)
        : [
            `all Open Loops of the kind that ${kindSources.map(noteText).join(", ")} has at the tap, now ${targets.kinds.map((kind) => quoted(kind)).join(", ")}`,
          ]
    ),
    work: ({ toolCallId }) =>
      request._tag === "List"
        ? listMutes.pipe(failing)
        : changeMutes(request, toolCallId).pipe(failing),
  });

  const { action, scope, openLoopIds = [], kind } = input;
  const reads = action === "list";
  return {
    reads,
    undoable: !reads,
    decidingValues: noteRecordsOf(notes).pipe(
      Effect.map((records) => [
        ...valueArgument("action", mutesFields.action, action),
        ...valueArgument("scope", mutesFields.scope, scope),
        ...targetArguments("openLoopIds", openLoopIds, records),
        ...textArgument("kind", kind),
      ])
    ),
    fixKey: JSON.stringify([
      action,
      scope ?? "open_loops",
      kind ?? null,
      [...new Set(openLoopIds)].toSorted(),
    ]),
    target: resolveMuteTargets.pipe(failing, Effect.map(targetOf)),
  };
};
