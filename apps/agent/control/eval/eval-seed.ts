import type { SeedRequest } from "../../eval/eval-contract.ts";
import { defaultIdentityPreset } from "../../src/preferences/identity-preset.ts";
import type { EvalCase } from "./eval-case.ts";
import type { OwnerLabel } from "./owner-label.ts";

const recordsOf = (caseSeed: EvalCase["seed"]) => ({
  notes: caseSeed?.notes ?? [],
  profile: caseSeed?.profile ?? [],
  schedules: caseSeed?.schedules ?? [],
  trackers: caseSeed?.trackers ?? [],
  files: caseSeed?.files ?? [],
  proactiveMessages: caseSeed?.proactiveMessages ?? [],
  labelledFollowUps: caseSeed?.labelledFollowUps ?? [],
  followUpHabits: caseSeed?.followUpHabits ?? [],
  goals: caseSeed?.goals ?? [],
});

const pagesOf = (caseSeed: EvalCase["seed"]) => ({
  pages: caseSeed?.pages ?? [],
});

const identityOf = (caseSeed: EvalCase["seed"], newOwner: boolean) => ({
  ...(newOwner
    ? {}
    : { identityPreset: caseSeed?.identityPreset ?? defaultIdentityPreset }),
  ...(caseSeed?.detailLevel === undefined
    ? {}
    : { detailLevel: caseSeed.detailLevel }),
});

export const evalSeedOf = (
  { seed, newOwner }: EvalCase,
  label: OwnerLabel
): Omit<SeedRequest, "ownerId" | "conversationId"> => {
  const caseSeed = label === "A" ? seed : undefined;
  return {
    ...identityOf(caseSeed, newOwner === true),
    ...(caseSeed?.timeZone === undefined
      ? {}
      : { timeZone: caseSeed.timeZone }),
    ...(caseSeed?.quietHoursAwayFromNow === undefined
      ? {}
      : { quietHoursAwayFromNow: caseSeed.quietHoursAwayFromNow }),
    ...(caseSeed?.onboardingDone === undefined
      ? {}
      : { onboardingDone: caseSeed.onboardingDone }),
    ...recordsOf(caseSeed),
    ...pagesOf(caseSeed),
    ...(caseSeed?.chat === undefined ? {} : { chat: caseSeed.chat }),
    ...(caseSeed?.notionPages === undefined
      ? {}
      : { notionPages: caseSeed.notionPages }),
    ...(caseSeed?.gmailThreads === undefined
      ? {}
      : { gmailThreads: caseSeed.gmailThreads }),
    ...(caseSeed?.calendarEvents === undefined
      ? {}
      : { calendarEvents: caseSeed.calendarEvents }),
  };
};
