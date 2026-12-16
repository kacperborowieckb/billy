import type { SelfStartedKind } from "./goal-lesson-values.ts";

export const helpKindWords = {
  research: "Research of Billy",
  draft: "Drafts of Billy",
  watch: "Watches that Billy suggests",
} as const satisfies Record<SelfStartedKind, string>;
