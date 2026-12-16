import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { textForModel } from "../notes/recalled-note.ts";
import type { GoalHelp } from "./goal-help.ts";
import type { LookNews } from "./look-news.ts";

export const goalIdOf = (index: number) => `g${index + 1}`;

export const goalForModel = (id: string, plan: GoalPlan) => {
  const note = (text: string) =>
    textForModel({ text, trustLevel: plan.notesTrustLevel });
  return {
    id,
    goal: plan.goal,
    why: note(plan.why),
    doneWhen: note(plan.doneWhen),
    nextStep: note(plan.nextStep),
    billyCan: note(plan.billyCan),
  };
};

export const newsForModel = (
  id: string,
  news: LookNews,
  goalId: string | undefined
) => ({
  id,
  about: news.about,
  ...(goalId === undefined ? {} : { goal: goalId }),
  text: textForModel(news),
  ...(news.when === undefined ? {} : { when: news.when }),
});

export const earlierHelpNotShown =
  "Billy gave help that used outside text. Its text is not shown here.";

export const earlierHelpForModel = (help: GoalHelp) => {
  const answer = help.answer ?? help.outcome;
  return {
    text: help.trustLevel === "untrusted" ? earlierHelpNotShown : help.text,
    ...(answer === undefined ? {} : { answer }),
  };
};
