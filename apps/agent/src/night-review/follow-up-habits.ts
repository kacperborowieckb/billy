import { eq, notInArray } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { followUpGroups } from "./follow-up-habit-values.ts";
import type { FollowUpHabit } from "./follow-up-habit-values.ts";
import { followUpHabits } from "./night-review-schema.ts";

const makeFollowUpHabits = Effect.gen(function* makeFollowUpHabitsEffect() {
  const { database } = yield* AgentStorage;

  const active = database
    .select({
      habitId: followUpHabits.habitId,
      habit: followUpHabits.habit,
      group: followUpHabits.group,
    })
    .from(followUpHabits)
    .pipe(
      Effect.map((habits): readonly FollowUpHabit[] =>
        habits.toSorted(
          (first, second) =>
            followUpGroups.indexOf(first.group) -
            followUpGroups.indexOf(second.group)
        )
      )
    );

  const isActive = (habitId: string) =>
    active.pipe(
      Effect.map((habits) => habits.some((habit) => habit.habitId === habitId))
    );

  const learn = Effect.fnUntraced(function* learn(
    learned: Pick<FollowUpHabit, "habit" | "group">
  ) {
    const habit: FollowUpHabit = { habitId: crypto.randomUUID(), ...learned };
    yield* database.insert(followUpHabits).values({
      ...habit,
      learnedAt: DateTime.formatIso(yield* DateTime.now),
    });
    return habit;
  });

  const remove = (habitId: string) =>
    database
      .delete(followUpHabits)
      .where(eq(followUpHabits.habitId, habitId))
      .returning({ habitId: followUpHabits.habitId })
      .pipe(Effect.map((removed) => removed.length > 0));

  const keepOnly = (habits: readonly FollowUpHabit[]) =>
    database
      .delete(followUpHabits)
      .where(
        notInArray(
          followUpHabits.habitId,
          habits.map(({ habitId }) => habitId)
        )
      )
      .pipe(Effect.asVoid);

  return { active, isActive, learn, remove, keepOnly };
});

export class FollowUpHabits extends Context.Service<
  FollowUpHabits,
  Effect.Success<typeof makeFollowUpHabits>
>()("FollowUpHabits") {
  static readonly layer = Layer.effect(FollowUpHabits, makeFollowUpHabits);
}
