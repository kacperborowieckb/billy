import type { NightReviewChangeKind } from "./night-review-values.ts";

interface MemoryChangeWords {
  readonly change: string;
  readonly reason: string;
}

export const memoryChangeWords = {
  save: {
    change: "A fact was saved as a new Note",
    reason: "The Owner said it in a message, and Billy had not kept it",
  },
  replace: {
    change: "A Note was replaced by another Note",
    reason: "The other Note holds everything that is still true in it",
  },
  close: {
    change: "An Open Loop was closed",
    reason: "The Owner said in a message that it is done or dropped",
  },
  habit: {
    change: "A Follow-up Habit was learned",
    reason:
      "The labels of your follow-ups showed a clear difference at that time. The numbers of an active habit are in followUpHabits",
  },
} as const satisfies Record<NightReviewChangeKind, MemoryChangeWords>;
