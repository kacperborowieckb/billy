import type { JSONValue } from "ai";
import { Effect, Option, Schema } from "effect";

import { textArgument } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import type { Profile } from "../profile/profile.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import {
  contactDetailNames,
  contactDetailWords,
} from "./contact-detail-names.ts";
import type { ContactDetailName } from "./contact-detail-names.ts";
import { isValueOfContactDetail } from "./contact-detail-value.ts";
import { isCutShortIn } from "./contact-detail-whole.ts";
import type { DetailInWords } from "./contact-detail-whole.ts";
import { contactDetailsToolName } from "./contact-details-tool-name.ts";
import type {
  ContactDetail,
  ContactDetailChange,
  ContactDetails,
  NewContactDetail,
} from "./contact-details.ts";
import {
  detailFromProfile,
  NotADetailOfProfile,
} from "./detail-from-profile.ts";
import type {
  ProfileDetailServices,
  ProfileValue,
} from "./detail-from-profile.ts";

const nothingChanged = "The Contact Details did not change.";

export const contactDetailsNotReachedMessage = `${nothingChanged} Tell the Owner that you could not do it.`;

export const contactDetailFieldsMissingMessage = {
  set: `${nothingChanged} To set a detail, give its name and its value.`,
  delete: `${nothingChanged} To delete a detail, give its name.`,
} as const;

const wrongShapeMessage = (name: ContactDetailName) =>
  `${nothingChanged} This value is not a ${contactDetailWords[name]}. Ask the Owner for the exact ${contactDetailWords[name]}, and do not complete it yourself.`;

const unknownDetailMessage = (name: ContactDetailName) =>
  `${nothingChanged} No ${contactDetailWords[name]} of the Owner is kept.`;

export const notInProfileMessage = `${nothingChanged} No fact of the Profile with this id holds exactly this value. Copy the value as the fact writes it, or ask the Owner.`;

const alreadyKeptMessage = (name: ContactDetailName) =>
  `${nothingChanged} A ${contactDetailWords[name]} is kept already, and a fact of the Profile never replaces it. When the two differ, ask the Owner which one is right.`;

export const cutShortMessage = (name: ContactDetailName) =>
  `${nothingChanged} The text goes on directly before or after this value, so it looks like a part of a longer ${contactDetailWords[name]}. Give the whole ${contactDetailWords[name]} as it is written. When this value is the whole one, ask the Owner to write it alone in a message.`;

const missingHint =
  "When a fact of the Profile in the Owner Context Block holds a missing one, set it from there with profileEntryId.";

const NonBlank = Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u)));

const ContactDetailsInput = Schema.Struct({
  action: Schema.Literals(["read", "set", "delete"]).pipe(
    Schema.annotate({
      description:
        "read gives every kept detail and the names of the missing ones. set keeps a new detail or replaces the kept one. delete removes one.",
    })
  ),
  name: Schema.optionalKey(
    Schema.Literals(contactDetailNames).pipe(
      Schema.annotate({
        description:
          "For set and delete: name is the full name of the Owner, address is the postal address in one text.",
      })
    )
  ),
  value: Schema.optionalKey(
    NonBlank.pipe(
      Schema.annotate({
        description:
          "For set: the exact value, copied from the message of the Owner with no change. Add nothing, for example no country code.",
      })
    )
  ),
  profileEntryId: Schema.optionalKey(
    NonBlank.pipe(
      Schema.annotate({
        description:
          "For set, only when the value comes from a fact of the Profile and not from the message: the entry id of that fact.",
      })
    )
  ),
});

type ContactDetailsCall = typeof ContactDetailsInput.Type;

export interface ContactDetailsToolServices extends RecordedToolServices {
  readonly contactDetails: ContactDetails["Service"];
  readonly profile: Profile["Service"];
  readonly undos: ChangeUndos["Service"];
  readonly ownerWords: string | undefined;
  readonly afterDetailKept: Effect.Effect<void>;
}

type ContactDetailsTarget =
  | { readonly _tag: "Read" }
  | { readonly _tag: "Set"; readonly detail: NewContactDetail }
  | { readonly _tag: "Delete"; readonly detail: ContactDetail };

const notReached = Effect.mapError(
  () => new ToolFailed({ message: contactDetailsNotReachedMessage })
);

const refuse = (message: string) => Effect.fail(new ToolFailed({ message }));

const messageOfRefusal = ({ reason, name }: NotADetailOfProfile) => {
  switch (reason) {
    case "wrong_shape": {
      return wrongShapeMessage(name);
    }
    case "not_in_profile": {
      return notInProfileMessage;
    }
    case "cut_short": {
      return cutShortMessage(name);
    }
    case "kept": {
      return alreadyKeptMessage(name);
    }
    default: {
      return reason satisfies never;
    }
  }
};

export const checkedDetailFromProfile = (
  services: ProfileDetailServices,
  value: ProfileValue,
  eventId: string
) =>
  detailFromProfile(services, value, eventId).pipe(
    Effect.mapError(
      (failure) =>
        new ToolFailed({
          message:
            failure instanceof NotADetailOfProfile
              ? messageOfRefusal(failure)
              : contactDetailsNotReachedMessage,
        })
    )
  );

const detailFromOwnerWords = Effect.fnUntraced(function* detailFromOwnerWords(
  { ownerWords = "", eventId }: ContactDetailsToolServices,
  { name, value }: DetailInWords
) {
  if (isCutShortIn({ name, value }, ownerWords)) {
    return yield* refuse(cutShortMessage(name));
  }
  return {
    name,
    value,
    eventId,
    source: "owner_words",
  } satisfies NewContactDetail;
});

const resolveCall = (services: ContactDetailsToolServices) =>
  Effect.fnUntraced(function* resolveCallEffect({
    action,
    name,
    value,
    profileEntryId,
  }: ContactDetailsCall): Effect.fn.Return<ContactDetailsTarget, ToolFailed> {
    if (action === "read") {
      return { _tag: "Read" };
    }
    if (action === "delete") {
      if (name === undefined) {
        return yield* refuse(contactDetailFieldsMissingMessage.delete);
      }
      const {
        known: [detail],
      } = yield* notReached(services.contactDetails.known([name]));
      return detail === undefined
        ? yield* refuse(unknownDetailMessage(name))
        : { _tag: "Delete", detail };
    }
    if (name === undefined || value === undefined) {
      return yield* refuse(contactDetailFieldsMissingMessage.set);
    }
    const exactValue = value.trim();
    if (!isValueOfContactDetail(name, exactValue)) {
      return yield* refuse(wrongShapeMessage(name));
    }
    return {
      _tag: "Set",
      detail:
        profileEntryId === undefined
          ? yield* detailFromOwnerWords(services, { name, value: exactValue })
          : yield* checkedDetailFromProfile(
              services,
              { name, value: exactValue, profileEntryId },
              services.eventId
            ),
    };
  });

const isRead = ({ action }: ContactDetailsCall) => action === "read";

const wordsOfTarget = (
  target: Exclude<ContactDetailsTarget, { _tag: "Read" }>
) => {
  const words = contactDetailWords[target.detail.name];
  return target._tag === "Set"
    ? { label: `save of your ${words}`, verb: "save" as const, words }
    : { label: `delete of your ${words}`, verb: "delete" as const, words };
};

export const contactDetailsTool = (
  services: ContactDetailsToolServices
): AgentTool => {
  const { contactDetails, undos, eventId } = services;
  const recordUndo = (toolCallId: string, change: ContactDetailChange) =>
    undos
      .record({
        eventId,
        toolCallId,
        inverse: { _tag: "RestoreContactDetail", ...change },
      })
      .pipe(Effect.orDie);
  return {
    ...recordedTool<
      ContactDetailsCall,
      JSONValue,
      unknown,
      ContactDetailsTarget
    >(services, {
      name: contactDetailsToolName,
      callClass: "Read",
      callClassOfInput: (input) => (isRead(input) ? "Read" : "Undoable"),
      change: {
        wordsOf: () => "change to the Contact Details",
        reads: isRead,
      },
      undoable: (input) => !isRead(input),
      storesStandingInstruction: ({ action, value, profileEntryId }) =>
        action === "set" && value !== undefined && profileEntryId === undefined
          ? { texts: [value] }
          : undefined,
      decidingValues: ({ value }) =>
        Effect.succeed(textArgument("value", value)),
      fixTarget: {
        keyOf: ({ action, name }) => JSON.stringify([action, name ?? ""]),
        isMiss: () => false,
      },
      resolve: resolveCall(services),
      targetLabel: (target) => {
        if (target._tag === "Read") {
          return {};
        }
        const { label, verb, words } = wordsOfTarget(target);
        return sameTarget(label, spokenChange(verb, `your ${words}`, [words]));
      },
      approvalSummary: (target) => {
        if (target._tag === "Read") {
          return "Read the Contact Details";
        }
        const { verb, words } = wordsOfTarget(target);
        return verb === "save"
          ? `Save the ${words} as a Contact Detail`
          : `Delete the ${words} from the Contact Details`;
      },
      ability: {
        group: "Profile",
        hint: "Keep, read, change, or delete the exact full name, email address, phone number, and postal address of the Owner, for example for a form.",
      },
      description:
        "The Contact Details of the Owner: the exact full name, email address, phone number, and postal address that a form can need. Set one each time the Owner tells you their own, also with a change such as a new phone number, and never keep it with another tool. Only the message that the Owner typed or a fact of the Profile can give a value: never a forwarded message, a page, a mail, or a File. It keeps nothing else, for example no date of birth, and no detail of another person. In your reply, name the detail, for example your phone number, and do not repeat its value unless the Owner asks for it.",
      inputSchema: ContactDetailsInput,
      failureMessage: contactDetailsNotReachedMessage,
      work: Effect.fnUntraced(function* contactDetailsEffect(
        target: ContactDetailsTarget,
        { toolCallId }: WorkCall
      ) {
        if (target._tag === "Read") {
          const { known, missing } =
            yield* contactDetails.known(contactDetailNames);
          return {
            details: known.map(({ detailId, name, value }) => ({
              detailId,
              name,
              value,
            })),
            missing: [...missing],
            ...(missing.length === 0 ? {} : { next: missingHint }),
          };
        }
        if (target._tag === "Delete") {
          const { name } = target.detail;
          const removed = yield* contactDetails.remove(name, eventId);
          if (Option.isNone(removed)) {
            return yield* refuse(unknownDetailMessage(name));
          }
          const { detailId } = removed.value;
          yield* recordUndo(toolCallId, { name, endedId: detailId });
          return { detailId, name, deleted: true };
        }
        const { detail, change } = yield* contactDetails.set(target.detail);
        const { detailId, name } = detail;
        if (change === undefined) {
          return { detailId, name, alreadyKept: true };
        }
        yield* recordUndo(toolCallId, change);
        yield* services.afterDetailKept;
        return {
          detailId,
          name,
          saved: true,
          replacedEarlierValue: change.endedId !== undefined,
        };
      }),
    }),
    ownerTurnOnly: true,
  };
};
