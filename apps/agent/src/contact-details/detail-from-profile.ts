import { Data, Effect } from "effect";

import { isStyleRule } from "../profile/learned-style-rule.ts";
import type { Profile } from "../profile/profile.ts";
import { textFoundInWords } from "../routine/owner-words.ts";
import type { ContactDetailName } from "./contact-detail-names.ts";
import { isValueOfContactDetail } from "./contact-detail-value.ts";
import { isCutShortIn } from "./contact-detail-whole.ts";
import type { ContactDetails, NewContactDetail } from "./contact-details.ts";

export interface ProfileValue {
  readonly name: ContactDetailName;
  readonly value: string;
  readonly profileEntryId: string;
}

export class NotADetailOfProfile extends Data.TaggedError(
  "NotADetailOfProfile"
)<{
  readonly reason: "wrong_shape" | "not_in_profile" | "cut_short" | "kept";
  readonly name: ContactDetailName;
}> {}

export interface ProfileDetailServices {
  readonly contactDetails: Pick<ContactDetails["Service"], "known">;
  readonly profile: Pick<Profile["Service"], "read">;
}

export const detailFromProfile = Effect.fnUntraced(function* detailFromProfile(
  { contactDetails, profile }: ProfileDetailServices,
  { name, value, profileEntryId }: ProfileValue,
  eventId: string
) {
  const refuse = (reason: NotADetailOfProfile["reason"]) =>
    new NotADetailOfProfile({ reason, name });
  if (!isValueOfContactDetail(name, value)) {
    return yield* refuse("wrong_shape");
  }
  const facts = yield* profile.read;
  const fact = facts.find(
    (entry) =>
      entry.entryId === profileEntryId &&
      !isStyleRule(entry) &&
      textFoundInWords(value, entry.text)
  );
  if (fact === undefined) {
    return yield* refuse("not_in_profile");
  }
  if (isCutShortIn({ name, value }, fact.text)) {
    return yield* refuse("cut_short");
  }
  const { known } = yield* contactDetails.known([name]);
  if (known.some((detail) => detail.value !== value)) {
    return yield* refuse("kept");
  }
  return {
    name,
    value,
    eventId,
    source: "profile",
    profileEntryId,
  } satisfies NewContactDetail;
});
