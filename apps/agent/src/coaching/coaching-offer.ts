import { Option } from "effect";

import type {
  ProposalChoice,
  ProposalOffer,
  ProposedAction,
} from "../approval/proposal.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import { changeRoutineToolName } from "../routine/routine-tool-names.ts";
import type { CoachingPlan } from "./coaching-plan.ts";
import type { CoachingSignal, SuggestedChange } from "./coaching-signal.ts";
import type { ReviewFocus } from "./sunday-review.ts";

export const coachingChoiceNames = {
  keep: "Keep",
  lower: "Lower the target",
  pause: "Pause",
  notNow: "Not now",
} as const;

const changeAction = (
  op: "change" | "pause",
  { line, values }: Pick<SuggestedChange, "line" | "values">
): ProposedAction => ({
  toolName: changeRoutineToolName,
  frozenInput: { op, values },
  summary: line,
  shortLine: unmarkUntrustedContent(line),
  callClass: "Undoable",
  quick: false,
});

const suggestionChoices = (
  suggestions: readonly CoachingSignal[]
): readonly ProposalChoice[] =>
  suggestions.flatMap(({ change }) =>
    change === undefined
      ? []
      : [{ name: change.choiceName, actions: [changeAction("change", change)] }]
  );

const reviewChoices = ({ series, lowerTarget }: ReviewFocus) => [
  { name: coachingChoiceNames.keep, actions: [] },
  ...Option.match(
    Option.flatMap(lowerTarget, ({ change }) => Option.fromNullishOr(change)),
    {
      onNone: () => [],
      onSome: (change) => [
        {
          name: coachingChoiceNames.lower,
          actions: [changeAction("change", change)],
        },
      ],
    }
  ),
  {
    name: coachingChoiceNames.pause,
    actions: [
      changeAction("pause", {
        line: `Pause the Routine ${series.name}`,
        values: { routineId: series.routineId, version: series.version },
      }),
    ],
  },
];

const uniqueNames = (choices: readonly ProposalChoice[]) => {
  const seen = new Set<string>();
  return choices.filter(({ name }) => {
    const key = name.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
};

export const coachingOfferOf = (
  plan: CoachingPlan
): Option.Option<ProposalOffer> => {
  const suggested = suggestionChoices(plan.suggestions);
  const focus = plan.review?.focus;
  if (focus !== undefined) {
    return Option.some({
      choices: uniqueNames([...reviewChoices(focus), ...suggested]),
    });
  }
  return suggested.length === 0
    ? Option.none()
    : Option.some({
        choices: uniqueNames([
          ...suggested,
          { name: coachingChoiceNames.notNow, actions: [] },
        ]),
      });
};
