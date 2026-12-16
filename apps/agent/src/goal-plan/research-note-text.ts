import type { GoalResearchNote } from "./goal-plan-values.ts";

export const researchNoteText: Readonly<Record<GoalResearchNote, string>> = {
  retry:
    "The last research that Billy did for this goal failed. Billy tries once more on another day.",
  nothing_useful: "Billy did research for this goal and found nothing useful.",
  failed:
    "Billy tried to do research for this goal two times, and it failed both times.",
};
