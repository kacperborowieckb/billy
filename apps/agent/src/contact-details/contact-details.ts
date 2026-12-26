import { and, eq, isNull } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { ContactDetailName } from "./contact-detail-names.ts";
import { ContactDetailsNotReached } from "./contact-details-not-reached.ts";
import { contactDetails } from "./contact-details-schema.ts";

export interface ContactDetail {
  readonly detailId: string;
  readonly name: ContactDetailName;
  readonly value: string;
}

export interface KnownContactDetails {
  readonly known: readonly ContactDetail[];
  readonly missing: readonly ContactDetailName[];
}

export type NewContactDetail = {
  readonly name: ContactDetailName;
  readonly value: string;
  readonly eventId: string;
} & (
  | { readonly source: "owner_words" }
  | { readonly source: "profile"; readonly profileEntryId: string }
);

export interface ContactDetailChange {
  readonly name: ContactDetailName;
  readonly setId?: string;
  readonly endedId?: string;
}

export interface KeptContactDetail {
  readonly detail: ContactDetail;
  readonly change: ContactDetailChange | undefined;
}

const toContactDetail = ({
  detailId,
  name,
  value,
}: typeof contactDetails.$inferSelect): ContactDetail => ({
  detailId,
  name,
  value,
});

const withoutTheValueInTheError = Effect.mapError(
  () => new ContactDetailsNotReached()
);

const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

const makeContactDetails = Effect.fnUntraced(function* makeContactDetails(
  ownerId: OwnerId
) {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;

  const readCurrent = database
    .select()
    .from(contactDetails)
    .where(
      and(eq(contactDetails.ownerId, ownerId), isNull(contactDetails.endedAt))
    )
    .pipe(Effect.map((rows) => rows.map(toContactDetail)));

  const currentOf = (name: ContactDetailName) =>
    readCurrent.pipe(
      Effect.map((details) => details.find((detail) => detail.name === name))
    );

  const known = (names: readonly ContactDetailName[]) =>
    readCurrent.pipe(
      Effect.map((details): KnownContactDetails => ({
        known: names.flatMap((name) =>
          details.filter((detail) => detail.name === name)
        ),
        missing: names.filter(
          (name) => !details.some((detail) => detail.name === name)
        ),
      })),
      withoutTheValueInTheError
    );

  const end = Effect.fnUntraced(function* end(
    { detailId, name }: Pick<ContactDetail, "detailId" | "name">,
    eventId: string
  ) {
    yield* database
      .update(contactDetails)
      .set({ endedAt: yield* nowIso })
      .where(eq(contactDetails.detailId, detailId));
    yield* journal.append({
      _tag: "ContactDetailEnded",
      eventId,
      detailId,
      name,
    });
  });

  const reopen = Effect.fnUntraced(function* reopen(
    { detailId, name }: Pick<ContactDetail, "detailId" | "name">,
    eventId: string
  ) {
    yield* database
      .update(contactDetails)
      .set({ endedAt: null })
      .where(eq(contactDetails.detailId, detailId));
    yield* journal.append({
      _tag: "ContactDetailSet",
      eventId,
      detailId,
      name,
    });
  });

  const set = (request: NewContactDetail) =>
    database
      .transaction(() =>
        Effect.gen(function* setEffect() {
          const { name, value, eventId, source } = request;
          const current = yield* currentOf(name);
          if (current?.value === value) {
            return {
              detail: current,
              change: undefined,
            } satisfies KeptContactDetail;
          }
          if (current !== undefined) {
            yield* end(current, eventId);
          }
          const detail = { detailId: crypto.randomUUID(), name, value };
          yield* database.insert(contactDetails).values({
            ...detail,
            ownerId,
            source,
            sourceEventId: eventId,
            profileEntryId:
              request.source === "profile" ? request.profileEntryId : null,
            setAt: yield* nowIso,
          });
          yield* journal.append({
            _tag: "ContactDetailSet",
            eventId,
            detailId: detail.detailId,
            name,
          });
          return {
            detail,
            change: {
              name,
              setId: detail.detailId,
              ...(current === undefined ? {} : { endedId: current.detailId }),
            },
          } satisfies KeptContactDetail;
        })
      )
      .pipe(withoutTheValueInTheError);

  const remove = (name: ContactDetailName, eventId: string) =>
    database
      .transaction(() =>
        Effect.gen(function* removeEffect() {
          const current = yield* currentOf(name);
          if (current === undefined) {
            return Option.none<ContactDetail>();
          }
          yield* end(current, eventId);
          return Option.some(current);
        })
      )
      .pipe(withoutTheValueInTheError);

  const isKept = (detailId: string) =>
    database
      .select({ detailId: contactDetails.detailId })
      .from(contactDetails)
      .where(eq(contactDetails.detailId, detailId))
      .pipe(Effect.map((rows) => rows.length > 0));

  const canPutBack = Effect.fnUntraced(function* canPutBack({
    name,
    setId,
    endedId,
  }: ContactDetailChange) {
    const current = yield* currentOf(name);
    return (
      current?.detailId === setId &&
      (endedId === undefined || (yield* isKept(endedId)))
    );
  });

  const isUnchangedSince = (change: ContactDetailChange) =>
    canPutBack(change).pipe(withoutTheValueInTheError);

  const putBackIfUnchanged = (change: ContactDetailChange, eventId: string) =>
    database
      .transaction(() =>
        Effect.gen(function* putBackIfUnchangedEffect() {
          if (!(yield* canPutBack(change))) {
            return false;
          }
          const { name, setId, endedId } = change;
          if (setId !== undefined) {
            yield* end({ detailId: setId, name }, eventId);
          }
          if (endedId !== undefined) {
            yield* reopen({ detailId: endedId, name }, eventId);
          }
          return true;
        })
      )
      .pipe(withoutTheValueInTheError);

  return { known, set, remove, isUnchangedSince, putBackIfUnchanged };
});

export class ContactDetails extends Context.Service<
  ContactDetails,
  Effect.Success<ReturnType<typeof makeContactDetails>>
>()("ContactDetails") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(ContactDetails, makeContactDetails(ownerId));
}
