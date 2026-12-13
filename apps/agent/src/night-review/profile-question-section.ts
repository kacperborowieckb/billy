import { Option } from "effect";

import type { ProfileEntry } from "../profile/profile.ts";
import { updateProfileToolName } from "../profile/update-profile-tool.ts";

export const profileQuestionSection = (fact: Option.Option<ProfileEntry>) =>
  Option.match(fact, {
    onNone: () => [],
    onSome: ({ entryId, text }) => [
      `Profile question: the Owner said something that does not fit the Profile fact ${entryId}: ${JSON.stringify(text)}. End the Brief with one short, natural question that asks if this fact is still true, for example "Are you still at the old job?". This one question is the only question in the Brief, and it needs a reply. Do not say that the fact is wrong, and do not show its id. Send the Brief with this question also when there is nothing else to say.`,
    ],
  });

export const askedProfileFactSection = (fact: Option.Option<ProfileEntry>) =>
  Option.match(fact, {
    onNone: () => [],
    onSome: ({ entryId }) => [
      `It asked if the Profile fact ${entryId} is still true. When the Owner answers that it is not, change it with ${updateProfileToolName}. When the Owner does not answer, do not ask again.`,
    ],
  });
