import { Cause, Effect, Option, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { targetArguments, textArgument } from "../approval/deciding-values.ts";
import { distinctIdsOf, namesSeveral } from "../approval/distinct-ids.ts";
import { contactDetailsToolName } from "../contact-details/contact-details-tool-name.ts";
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
    "The Profile was not changed. To remove an entry, give its entry id from the Profile, or entryIds with the id of each entry to remove.",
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
          "For remove: the entry id of the entry, as the Profile in the system prompt shows it. For more than one, use entryIds.",
      })
    )
  ),
  entryIds: Schema.optionalKey(
    Schema.Array(NonBlank).pipe(
      Schema.check(Schema.isMinLength(1)),
      Schema.annotate({
        description:
          "For remove: the entry id of each entry that goes, all in one call, so that one undo brings all of them back.",
      })
    )
  ),
});

type UpdateProfileCall = typeof UpdateProfileInput.Type;

const idsToRemove = ({ entryId, entryIds }: UpdateProfileCall) =>
  distinctIdsOf(entryId, entryIds);

const removesSeveral = ({ action, entryId, entryIds }: UpdateProfileCall) =>
  action === "remove" && namesSeveral(entryId, entryIds);

export const setRemovedNext =
  "Say it in one short sentence, with the number of removed facts in digits. Do not list them, and do not offer an undo.";

const profileFullMessage = ({
  charactersUsed,
  characterLimit,
}: Pick<ProfileFull, "charactersUsed" | "characterLimit">) =>
  `The Profile is full: it has ${charactersUsed} of ${characterLimit} characters. Nothing was added. Tell the Owner that the Profile is full and that they can ask you to remove an entry first.`;

const unknownProfileEntryMessage = (...entryIds: readonly string[]) =>
  `The Profile has no entry with the id ${entryIds.join(", ")}. Nothing was removed. Use an entry id from the Profile.`;

type ProfileEntries = readonly [ProfileEntry, ...ProfileEntry[]];

const entriesToRemove = Effect.fnUntraced(function* entriesToRemove(
  current: readonly ProfileEntry[],
  entryIds: readonly string[]
) {
  const found = current.filter(({ entryId }) => entryIds.includes(entryId));
  const unknown = entryIds.filter(
    (entryId) => !found.some((entry) => entry.entryId === entryId)
  );
  if (unknown.length > 0) {
    return yield* new ToolFailed({
      message: unknownProfileEntryMessage(...unknown),
    });
  }
  if (found.some(isStyleRule)) {
    return yield* new ToolFailed({ message: styleRuleWriteMessage });
  }
  const [first, ...more] = found;
  return first === undefined
    ? yield* new ToolFailed({ message: profileEntryMissingFieldMessage.remove })
    : ([first, ...more] satisfies ProfileEntries);
});

type ProfileChange =
  | { readonly _tag: "Add"; readonly text: string }
  | { readonly _tag: "Remove"; readonly entries: ProfileEntries };

const resolveChange = ({ profile, limits }: ProfileToolServices) =>
  Effect.fnUntraced(function* resolveChangeEffect(call: UpdateProfileCall) {
    const { action, kind, text } = call;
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
    return {
      _tag: "Remove",
      entries: yield* entriesToRemove(current, idsToRemove(call)),
    } satisfies ProfileChange;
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

const removalLabelOf = (entries: ProfileEntries) => {
  const [{ text }] = entries;
  const count = entries.length;
  return count === 1
    ? sameTarget(
        `removal from the Profile of ${targetTitle(text)}`,
        spokenChange(
          "remove",
          `this from what I know about you: ${targetTitle(text)}`,
          [spokenNameOf(text)]
        )
      )
    : sameTarget(
        `removal of ${count} facts from the Profile`,
        spokenChange("remove", `${count} facts from what I know about you`, [
          String(count),
        ])
      );
};

const removalSummaryOf = (entries: ProfileEntries) =>
  entries.length === 1
    ? `Remove from the Profile: ${quoted(entries[0].text)}`
    : [
        `Remove ${entries.length} facts from the Profile:`,
        ...entries.map(({ text }) => `- ${quoted(text)}`),
      ].join("\n");

const storedPartOf = (
  change: "added" | "removed",
  { entryId, source, text, addedAt, sourceEventId }: ProfileEntry
) => ({ change, entry: { entryId, source, text, addedAt, sourceEventId } });

const severalEntries = "several";

const removalKeyOf = (call: UpdateProfileCall) =>
  removesSeveral(call) ? severalEntries : idsToRemove(call).join(",");

export const updateProfileTool = (
  services: ProfileToolServices,
  eventId: string
) => {
  const { profile, undos, progress, redactor, limits } = services;
  const removeOne = ({ entryId }: ProfileEntry) =>
    profile.remove({ entryId, eventId });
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
      changesSeveralRecords: removesSeveral,
      fixTarget: {
        keyOf: (call) =>
          JSON.stringify([
            call.action,
            call.text?.trim() ?? null,
            removalKeyOf(call),
          ]),
        isMiss: () => false,
      },
      resolve: resolveChange(services),
      decidingValues: (call) =>
        profileRecordsOf(profile).pipe(
          Effect.map((records) =>
            call.action === "add"
              ? textArgument("text", call.text?.trim())
              : targetArguments(
                  call.entryIds === undefined ? "entryId" : "entryIds",
                  idsToRemove(call),
                  records
                )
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
          : removalLabelOf(change.entries),
      approvalSummary: (change) =>
        change._tag === "Add"
          ? `Add to the Profile: ${quoted(change.text)}`
          : removalSummaryOf(change.entries),
      ability: {
        group: "Profile",
        hint: "Remember a core fact about the Owner, or remove entries of the Profile.",
      },
      description: `Add one core fact about the Owner to the Profile, remove one, or remove several in one call with entryIds. The Profile is in every Turn, so keep only what the Owner states about themselves or asks you to keep, and keep it short. Fails when the Profile has no room, or when the text of an add has words that the Owner's message does not have. It refuses each add and removal of a style rule: ${learnStyleToolName} does that. The email address, phone number, postal address, and full name of the Owner go to ${contactDetailsToolName}, not here.`,
      inputSchema: UpdateProfileInput,
      failureMessage: failureMessageOf,
      work: Effect.fnUntraced(function* updateProfileEffect(
        change,
        { toolCallId }
      ) {
        const recordUndo = (
          done: "added" | "removed",
          [first, ...more]: ProfileEntries
        ) =>
          undos
            .record({
              eventId,
              toolCallId,
              inverse: {
                _tag: "RestoreProfileEntry",
                ...storedPartOf(done, first),
                ...(more.length === 0
                  ? {}
                  : { more: more.map((entry) => storedPartOf(done, entry)) }),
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
            yield* recordUndo("added", [entry]);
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
        const [first, ...others] = change.entries;
        const entry = yield* removeOne(first);
        const more = yield* Effect.forEach(others, removeOne);
        yield* recordUndo("removed", [entry, ...more]);
        return more.length === 0
          ? { entryId: entry.entryId, removed: true }
          : {
              removed: true,
              removedCount: more.length + 1,
              next: setRemovedNext,
            };
      }),
    }
  );
};
