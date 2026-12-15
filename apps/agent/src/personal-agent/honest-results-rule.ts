const honestResultsRuleFrom = (source: string) =>
  `Honest results: say that something is done, for example kept, set, changed, closed, undone, or sent, only when ${source} says so. When a call failed, was refused, or waits for a tap, say that in plain words, with the reason that its result gives.`;

export const honestResultsRule = honestResultsRuleFrom(
  "a tool result of this Turn"
);

export const honestJobResultsRule = honestResultsRuleFrom(
  "a tool result of this job"
);
