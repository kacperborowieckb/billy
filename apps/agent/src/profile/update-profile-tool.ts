import { Cause, Effect, Option, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { targetArguments, textArgument } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { profileEntryKinds } from "../personal-agent/storage-values.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { learnStyleToolName } from "../style-writer/learn-style-tool-name.ts";
import { isStyleRule } from "./learned-style-rule.ts";
import { ProfileFull } from "./profile-full.ts";
import { profileRecordsOf } from "./profile-records.ts";
import type { ProfileToolServices } from "./profile-tool-services.ts";
import { charactersUsedBy } from "./profile.ts";
import type { ProfileEntry } from "./profile.ts";
import { UnknownProfileEntry } from "./unknown-profile-entry.ts";

export const updateProfileToolName = "update_profile";

export const profileNotChangedMessage =
  "The Profile was not changed. Tell the Owner that you could not change it.";

export const profileEntryMissingFieldMessage = {
  add: "The Profile was not changed. To add an entry, give its kind and its text.",
  remove:
    "The Profile was not changed. To remove an entry, give its entry id from the Profile.",
} as const;

export const styleRuleWriteMessage = `The Profile was not changed. You cannot add, change, or remove a style rule with this tool. In the reply to a message of the Owner, call ${learnStyleToolName}: code writes the style rules from the Owner's own messages.`;

const NonBlank = Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u)));

const UpdateProfileInput = Schema.Struct({
  action: Schema.Literals(["add", "remove"]).pipe(
    Schema.annotate({ description: "Add one entry or remove one entry." })
  ),
  kind: Schema.optionalKey(
    Schema.Literals(profileEntryKinds).pipe(
      Schema.annotate({
        description: `For add: fact for a core fact about the Owner. A style_rule is refused here: call ${learnStyleToolName} for it.`,
      })
    )
  ),
  text: Schema.optionalKey(
    NonBlank.pipe(
      Schema.annotate({
        description:
          "For add: one short entry with one fact, in the words of the Owner.",
      })
    )
  ),
  entryId: Schema.optionalKey(
    NonBlank.pipe(
      Schema.annotate({
        description:
          "For remove: the entry id of the entry, as the Profile in the system prompt shows it.",
      })
    )
  ),
});

const profileFullMessage = ({
  charactersUsed,
  characterLimit,
}: Pick<ProfileFull, "charactersUsed" | "characterLimit">) =>
  `The Profile is full: it has ${charactersUsed} of ${characterLimit} characters. Nothing was added. Tell the Owner that the Profile is full and that they can ask you to remove an entry first.`;

const unknownProfileEntryMessage = (entryId: string) =>
  `The Profile has no entry with the id ${entryId}. Nothing was removed. Use an entry id from the Profile.`;

type ProfileChange =
  | { readonly _tag: "Add"; readonly text: string }
  | { readonly _tag: "Remove"; readonly entry: ProfileEntry };

const resolveChange = ({ profile, limits }: ProfileToolServices) =>
  Effect.fnUntraced(function* resolveChangeEffect({
    action,
    kind,
    text,
    entryId,
  }: typeof UpdateProfileInput.Type) {
    const current = yield* profile.read.pipe(
      Effect.mapError(
        () => new ToolFailed({ message: profileNotChangedMessage })
      )
    );
    if (action === "add") {
      if (kind === undefined || text === undefined) {
        return yield* new ToolFailed({
          message: profileEntryMissingFieldMessage.add,
        });
      }
      if (isStyleRule({ kind })) {
        return yield* new ToolFailed({ message: styleRuleWriteMessage });
      }
      const trimmed = text.trim();
      const kept = current.some(
        (entry) => entry.kind === kind && entry.text === trimmed
      );
      const charactersUsed = charactersUsedBy(current);
      if (!kept && charactersUsed + trimmed.length > limits.characters) {
        return yield* new ToolFailed({
          message: profileFullMessage({
            charactersUsed,
            characterLimit: limits.characters,
          }),
        });
      }
      return { _tag: "Add", text: trimmed } satisfies ProfileChange;
    }
    if (entryId === undefined) {
      return yield* new ToolFailed({
        message: profileEntryMissingFieldMessage.remove,
      });
    }
    const entry = current.find((candidate) => candidate.entryId === entryId);
    if (entry === undefined) {
      return yield* new ToolFailed({
        message: unknownProfileEntryMessage(entryId),
      });
    }
    if (isStyleRule(entry)) {
      return yield* new ToolFailed({ message: styleRuleWriteMessage });
    }
    return { _tag: "Remove", entry } satisfies ProfileChange;
  });

const failureMessageOf = (cause: Cause.Cause<unknown>) => {
  const error = Cause.findErrorOption(cause);
  if (Option.isNone(error)) {
    return profileNotChangedMessage;
  }
  if (error.value instanceof ProfileFull) {
    return profileFullMessage(error.value);
  }
  if (error.value instanceof UnknownProfileEntry) {
    return unknownProfileEntryMessage(error.value.entryId);
  }
  return profileNotChangedMessage;
};

export const updateProfileTool = (
  services: ProfileToolServices,
  eventId: string
) => {
  const { profile, undos, progress, redactor, limits } = services;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: updateProfileToolName,
      change: changing("change to the Profile"),
      callClass: "Undoable",
      storesStandingInstruction: ({ action, text }) => ({
        texts: action === "add" && text !== undefined ? [text.trim()] : [],
      }),
      undoable: () => true,
      fixTarget: {
        keyOf: ({ action, text, entryId }) =>
          JSON.stringify([action, text?.trim() ?? null, entryId ?? null]),
        isMiss: () => false,
      },
      resolve: resolveChange(services),
      decidingValues: ({ action, text, entryId }) =>
        profileRecordsOf(profile).pipe(
          Effect.map((records) =>
            action === "add"
              ? textArgument("text", text?.trim())
              : targetArguments("entryId", [entryId], records)
          )
        ),
      targetLabel: (change) =>
        change._tag === "Add"
          ? {
              ran: `change to the Profile, ${targetTitle(change.text)}`,
              spoken: {
                ran: spokenChange(
                  "remember",
                  `this about you: ${targetTitle(change.text)}`,
                  [spokenNameOf(change.text)]
                ),
                notRun: spokenChange("remember", "that about you"),
              },
            }
          : sameTarget(
              `removal from the Profile of ${targetTitle(change.entry.text)}`,
              spokenChange(
                "remove",
                `this from what I know about you: ${targetTitle(change.entry.text)}`,
                [spokenNameOf(change.entry.text)]
              )
            ),
      approvalSummary: (change) =>
        change._tag === "Add"
          ? `Add to the Profile: ${quoted(change.text)}`
          : `Remove from the Profile: ${quoted(change.entry.text)}`,
      ability: {
        group: "Profile",
        hint: "Remember a core fact about the Owner, or remove an entry of the Profile.",
      },
      description: `Add or remove one core fact of the Profile about the Owner. The Profile is in every Turn, so keep only what the Owner states about themselves or asks you to keep, and keep it short. Fails when the Profile has no room, or when the text of an add has words that the Owner's message does not have. It refuses each add and removal of a style rule: ${learnStyleToolName} does that.`,
      inputSchema: UpdateProfileInput,
      failureMessage: failureMessageOf,
      work: Effect.fnUntraced(function* updateProfileEffect(
        change,
        { toolCallId }
      ) {
        const recordUndo = (
          done: "added" | "removed",
          { entryId, source, text, addedAt, sourceEventId }: ProfileEntry
        ) =>
          undos
            .record({
              eventId,
              toolCallId,
              inverse: {
                _tag: "RestoreProfileEntry",
                change: done,
                entry: { entryId, source, text, addedAt, sourceEventId },
              },
            })
            .pipe(Effect.orDie);
        if (change._tag === "Add") {
          const { entry, alreadyKept, charactersUsed } = yield* profile.add({
            kind: "fact",
            source: "owner",
            text: change.text,
            eventId,
            limits,
          });
          if (!alreadyKept) {
            yield* recordUndo("added", entry);
          }
          return {
            entryId: entry.entryId,
            kind: entry.kind,
            source: entry.source,
            text: entry.text,
            alreadyKept,
            charactersUsed,
            characterLimit: limits.characters,
          };
        }
        const entry = yield* profile.remove({
          entryId: change.entry.entryId,
          eventId,
        });
        yield* recordUndo("removed", entry);
        return { entryId: entry.entryId, removed: true };
      }),
    }
  );
};
