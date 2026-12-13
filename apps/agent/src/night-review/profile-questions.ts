import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { Profile } from "../profile/profile.ts";
import type { ProfileEntry } from "../profile/profile.ts";
import { profileQuestions } from "./night-review-schema.ts";

export interface NewProfileQuestion {
  readonly entryId: string;
  readonly turnEventId: string;
}

const makeProfileQuestions = Effect.gen(function* makeProfileQuestionsEffect() {
  const { database } = yield* AgentStorage;
  const journal = yield* Journal;
  const profile = yield* Profile;

  const factOf = Effect.fnUntraced(function* factOf(entryId: string) {
    return Option.fromNullishOr(
      (yield* profile.read).find(
        (entry) => entry.kind === "fact" && entry.entryId === entryId
      )
    );
  });

  const openFact = Effect.gen(function* openFactEffect() {
    const [row] = yield* database
      .select()
      .from(profileQuestions)
      .where(isNull(profileQuestions.askedAt));
    if (row === undefined) {
      return Option.none();
    }
    const fact = yield* factOf(row.entryId);
    if (Option.isNone(fact)) {
      yield* database
        .delete(profileQuestions)
        .where(eq(profileQuestions.entryId, row.entryId));
    }
    return fact;
  });

  const open = Effect.fnUntraced(function* open({
    entryId,
    turnEventId,
  }: NewProfileQuestion) {
    if (
      Option.isSome(yield* openFact) ||
      Option.isNone(yield* factOf(entryId))
    ) {
      return false;
    }
    const opened = yield* database
      .insert(profileQuestions)
      .values({
        entryId,
        turnEventId,
        openedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .onConflictDoNothing()
      .returning();
    return opened.length > 0;
  });

  const planForBrief = Effect.fnUntraced(function* planForBrief(
    briefEventId: string
  ) {
    const fact = yield* openFact;
    if (Option.isSome(fact)) {
      yield* database
        .update(profileQuestions)
        .set({ briefEventId })
        .where(eq(profileQuestions.entryId, fact.value.entryId));
    }
    return fact;
  });

  const recordAsked = (briefEventId: string) =>
    database.transaction(() =>
      Effect.gen(function* recordAskedEffect() {
        const asked = yield* database
          .update(profileQuestions)
          .set({ askedAt: DateTime.formatIso(yield* DateTime.now) })
          .where(
            and(
              eq(profileQuestions.briefEventId, briefEventId),
              isNull(profileQuestions.askedAt)
            )
          )
          .returning();
        for (const { entryId } of asked) {
          yield* journal.append({
            _tag: "ProfileQuestionAsked",
            eventId: briefEventId,
            entryId,
          });
        }
      })
    );

  const factAskedIn = Effect.fnUntraced(function* factAskedIn(
    briefEventId: string
  ) {
    const [row] = yield* database
      .select()
      .from(profileQuestions)
      .where(
        and(
          eq(profileQuestions.briefEventId, briefEventId),
          isNotNull(profileQuestions.askedAt)
        )
      );
    return row === undefined
      ? Option.none<ProfileEntry>()
      : yield* factOf(row.entryId);
  });

  return { factAskedIn, openFact, open, planForBrief, recordAsked };
});

export class ProfileQuestions extends Context.Service<
  ProfileQuestions,
  Effect.Success<typeof makeProfileQuestions>
>()("ProfileQuestions") {
  static readonly layer = Layer.effect(ProfileQuestions, makeProfileQuestions);
}
