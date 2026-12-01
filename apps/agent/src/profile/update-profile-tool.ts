import { Cause, Effect, Option, Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import {
  profileEntryKinds,
  profileEntrySources,
} from "../personal-agent/storage-values.ts";
import { changing } from "../receipt/tool-change.ts";
import { isLearnedStyleRule } from "./learned-style-rule.ts";
import { LearnedStyleRulesFull } from "./learned-style-rules-full.ts";
import { ProfileFull } from "./profile-full.ts";
import type { ProfileToolServices } from "./profile-tool-services.ts";
import { charactersUsedBy } from "./profile.ts";
import type { ProfileEntry } from "./profile.ts";
import { UnknownProfileEntry } from "./unknown-profile-entry.ts";

export const updateProfileToolName = "update_profile";

export const profileNotChangedMessage =
  "The Profile was not changed. Tell the Owner that you could not change it.";

export const profileEntryMissingFieldMessage = {
  add: "The Profile was not changed. To add an entry, give its kind, its source, and its text.",
  remove:
    "The Profile was not changed. To remove an entry, give its entry id from the Profile.",
} as const;

export const agentFactMessage =
  "The Profile was not changed. Only a style rule can have the source agent. A fact has the source owner.";

const noRuleUnderAnotherSource =
  "Nothing was added. Do not add this rule with the source owner. Follow the words of the Owner in this reply.";

export const learnedStyleRuleUntrustedMessage = `You cannot add a Learned Style Rule in a run that read text from outside. ${noRuleUnderAnotherSource}`;

export const learnedStyleRuleOtherTurnMessage = `You can add a Learned Style Rule only in the reply to a message of the Owner. ${noRuleUnderAnotherSource}`;

export const learnedStyleRuleActionMessage =
  "A button cannot add a Learned Style Rule. Add it with its own call in the reply to a message of the Owner.";

const NonBlank = Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u)));

const UpdateProfileInput = Schema.Struct({
  action: Schema.Literals(["add", "remove"]).pipe(
    Schema.annotate({ description: "Add one entry or remove one entry." })
  ),
  kind: Schema.optionalKey(
    Schema.Literals(profileEntryKinds).pipe(
      Schema.annotate({
        description:
          "For add: fact for a core fact about the Owner, style_rule for how the Owner wants you to write or act.",
      })
    )
  ),
  source: Schema.optionalKey(
    Schema.Literals(profileEntrySources).pipe(
      Schema.annotate({
        description:
          "For add: owner for a fact or a rule that the Owner states or asks you to keep. agent only for a Learned Style Rule, a style rule that you write from a correction or from a repeated pattern of the Owner.",
      })
    )
  ),
  text: Schema.optionalKey(
    NonBlank.pipe(
      Schema.annotate({
        description:
          "For add: one short entry, one fact or one rule. With source owner, use the words of the Owner.",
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

const learnedStyleRulesFullMessage = ({
  learnedStyleRules,
  learnedStyleRuleLimit,
}: Pick<
  LearnedStyleRulesFull,
  "learnedStyleRules" | "learnedStyleRuleLimit"
>) =>
  `The Profile has ${learnedStyleRules} of ${learnedStyleRuleLimit} Learned Style Rules. Nothing was added. Remove one entry of the source agent that the new rule replaces, or the one that matters least, then add the new rule. Never remove an entry of the source owner for this.`;

type ProfileChange =
  | {
      readonly _tag: "Add";
      readonly kind: ProfileEntry["kind"];
      readonly source: ProfileEntry["source"];
      readonly text: string;
    }
  | { readonly _tag: "Remove"; readonly entry: ProfileEntry };

const addsLearnedStyleRule = ({
  action,
  kind,
  source,
}: typeof UpdateProfileInput.Type) =>
  action === "add" &&
  kind !== undefined &&
  source !== undefined &&
  isLearnedStyleRule({ kind, source });

const resolveChange = ({
  profile,
  limits,
  addsLearnedStyleRules,
}: ProfileToolServices) =>
  Effect.fnUntraced(function* resolveChangeEffect({
    action,
    kind,
    source,
    text,
    entryId,
  }: typeof UpdateProfileInput.Type) {
    const current = yield* profile.read.pipe(
      Effect.mapError(
        () => new ToolFailed({ message: profileNotChangedMessage })
      )
    );
    if (action === "add") {
      if (kind === undefined || source === undefined || text === undefined) {
        return yield* new ToolFailed({
          message: profileEntryMissingFieldMessage.add,
        });
      }
      if (source === "agent" && kind !== "style_rule") {
        return yield* new ToolFailed({ message: agentFactMessage });
      }
      if (isLearnedStyleRule({ kind, source }) && !addsLearnedStyleRules) {
        return yield* new ToolFailed({
          message: learnedStyleRuleOtherTurnMessage,
        });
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
      return {
        _tag: "Add",
        kind,
        source,
        text: trimmed,
      } satisfies ProfileChange;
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
  if (error.value instanceof LearnedStyleRulesFull) {
    return learnedStyleRulesFullMessage(error.value);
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
  const { profile, progress, redactor, limits } = services;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: updateProfileToolName,
      changeOf: changing("change to the Profile"),
      riskClass: "change",
      resolve: resolveChange(services),
      refusalWhenUntrusted: (input) =>
        addsLearnedStyleRule(input)
          ? learnedStyleRuleUntrustedMessage
          : undefined,
      actionInputOf: (input) =>
        addsLearnedStyleRule(input)
          ? Effect.fail(
              new ToolFailed({ message: learnedStyleRuleActionMessage })
            )
          : Effect.succeed(input),
      approvalSummary: (change) =>
        change._tag === "Add"
          ? `Add to the Profile${change.kind === "style_rule" ? " as a style rule" : ""}: ${quoted(change.text)}`
          : `Remove from the Profile: ${quoted(change.entry.text)}`,
      description:
        "Add or remove one entry of the Profile: a core fact or a style rule about the Owner. The Profile is in every Turn, so keep only what the Owner states about themselves, asks for, or shows you about your style, and keep it short. Fails when the Profile has no room. A Learned Style Rule (source agent) also fails when you have too many of them, in a run that read text from outside, and outside the reply to a message of the Owner.",
      inputSchema: UpdateProfileInput,
      failureMessage: failureMessageOf,
      work: Effect.fnUntraced(function* updateProfileEffect(change) {
        if (change._tag === "Add") {
          const { entry, alreadyKept, charactersUsed } = yield* profile.add({
            kind: change.kind,
            source: change.source,
            text: change.text,
            eventId,
            limits,
          });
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
        return { entryId: entry.entryId, removed: true };
      }),
    }
  );
};
