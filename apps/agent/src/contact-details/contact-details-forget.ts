import { inArray, sql } from "drizzle-orm";
import { Effect } from "effect";

import { sortedUnique } from "../forget/sorted-unique.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { profileEntries } from "../personal-agent/storage-schema.ts";
import { contactDetailMaskOf } from "./contact-detail-mask.ts";
import { contactDetailNames } from "./contact-detail-names.ts";
import type { ContactDetailName } from "./contact-detail-names.ts";
import { contactDetails } from "./contact-details-schema.ts";

export interface ContactDetailsPick {
  readonly names: readonly ContactDetailName[];
  readonly profileEntryIds: readonly string[];
}

const factsThatHold = Effect.fnUntraced(function* factsThatHold(
  details: readonly {
    readonly name: ContactDetailName;
    readonly value: string;
  }[]
) {
  const mask = contactDetailMaskOf(details);
  if (mask === undefined) {
    return [];
  }
  const { database } = yield* AgentStorage;
  const facts = yield* database
    .select({ entryId: profileEntries.entryId, text: profileEntries.text })
    .from(profileEntries)
    .where(sql`${profileEntries.kind} = 'fact'`);
  return facts
    .filter(({ text }) => mask(text) !== text)
    .map(({ entryId }) => entryId);
});

export const contactDetailsOfForget = Effect.fnUntraced(
  function* contactDetailsOfForget({
    names,
    profileEntryIds,
  }: ContactDetailsPick) {
    const { database } = yield* AgentStorage;
    const stored = yield* database.select().from(contactDetails);
    const ofNames = stored.filter(({ name }) => names.includes(name));
    const copiedFromFacts = stored.filter(
      ({ profileEntryId }) =>
        profileEntryId !== null && profileEntryIds.includes(profileEntryId)
    );
    return {
      areAllKept: names.every((name) =>
        ofNames.some((detail) => detail.name === name)
      ),
      contactDetailIds: sortedUnique(
        [...ofNames, ...copiedFromFacts].map(({ detailId }) => detailId)
      ),
      profileEntryIds: yield* factsThatHold(ofNames),
    };
  }
);

export const sourceTurnsOfContactDetails = Effect.fnUntraced(
  function* sourceTurnsOfContactDetails(detailIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const rows = yield* database
      .select({ eventId: contactDetails.sourceEventId })
      .from(contactDetails)
      .where(inArray(contactDetails.detailId, [...detailIds]));
    return rows.map(({ eventId }) => eventId);
  }
);

export const namesOfContactDetails = Effect.fnUntraced(
  function* namesOfContactDetails(detailIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const rows = yield* database
      .selectDistinct({ name: contactDetails.name })
      .from(contactDetails)
      .where(inArray(contactDetails.detailId, [...detailIds]));
    return contactDetailNames.filter((wanted) =>
      rows.some(({ name }) => name === wanted)
    );
  }
);
