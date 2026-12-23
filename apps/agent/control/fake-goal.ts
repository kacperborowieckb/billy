import { Option, Schema } from "effect";

import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";

export const fakeGoalPrefix = "goal: ";

export const fakeGoalsRequest = "what are my goals?";

export const fakeGoalOpPrefix = "goal op: ";

export const fakeWhyGoalPrefix = "why goal: ";

export const fakeForgetGoalPrefix = "forget goal: ";

const ListedPlansSchema = Schema.fromJsonString(
  Schema.Struct({
    plans: Schema.Array(
      Schema.Struct({
        goalPlanId: Schema.String,
        goal: Schema.String,
        state: Schema.String,
        nextStep: Schema.String,
        learned: Schema.optionalKey(
          Schema.Array(
            Schema.Struct({ kind: Schema.String, reason: Schema.String })
          )
        ),
        lastLooks: Schema.optionalKey(
          Schema.Array(
            Schema.Struct({ at: Schema.String, reason: Schema.String })
          )
        ),
      })
    ),
  })
);

const decodeListed = Schema.decodeUnknownOption(ListedPlansSchema);

const says = (content: string) => ({ role: "assistant", content });

const toolCall = (name: string, input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-${name}-${String(input["op"] ?? "goal")}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

export const fakeGoalNotesOf = (goal: string) => ({
  why: `You want to ${goal}.`,
  doneWhen: `You can say: I did ${goal}.`,
  nextStep: `Pick a first day to ${goal}.`,
  billyCan: "Remind you and look things up.",
});

export const isFakeGoalMessage = (ownerText: string) =>
  ownerText === fakeGoalsRequest ||
  [
    fakeGoalPrefix,
    fakeGoalOpPrefix,
    fakeWhyGoalPrefix,
    fakeForgetGoalPrefix,
  ].some((prefix) => ownerText.startsWith(prefix));

const fakeStartMessage = (goal: string, toolResult: string | undefined) => {
  if (toolResult === undefined) {
    return toolCall(goalPlanToolName, {
      op: "start",
      goal,
      ...fakeGoalNotesOf(goal),
    });
  }
  return says(
    toolResult.includes('"started"')
      ? `Plan ready: ${goal}.`
      : `No new plan: ${toolResult}`
  );
};

const callForPlan = (ownerText: string, goalPlanId: string) => {
  if (ownerText.startsWith(fakeForgetGoalPrefix)) {
    return toolCall("forget_preview", {
      noteIds: [],
      profileEntryIds: [],
      goalPlanIds: [goalPlanId],
    });
  }
  const [op = "", , json] = ownerText.slice(fakeGoalOpPrefix.length).split("|");
  return toolCall(goalPlanToolName, {
    op,
    goalPlanId,
    ownerSaid: ownerText,
    ...(json === undefined ? {} : JSON.parse(json)),
  });
};

const goalNamedIn = (ownerText: string) => {
  const prefix = [fakeForgetGoalPrefix, fakeWhyGoalPrefix].find((start) =>
    ownerText.startsWith(start)
  );
  return prefix === undefined
    ? (ownerText.slice(fakeGoalOpPrefix.length).split("|")[1] ?? "")
    : ownerText.slice(prefix.length);
};

export const fakeGoalMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  if (ownerText.startsWith(fakeGoalPrefix)) {
    return fakeStartMessage(ownerText.slice(fakeGoalPrefix.length), toolResult);
  }
  if (toolResult === undefined) {
    return toolCall(goalPlanToolName, { op: "list" });
  }
  const listed = decodeListed(toolResult);
  if (Option.isNone(listed)) {
    return says(
      toolResult.includes("preview_waits_for_tap")
        ? "Preview ready, tap Approve to delete."
        : `Result: ${toolResult}`
    );
  }
  const { plans } = listed.value;
  if (ownerText === fakeGoalsRequest) {
    return says(
      plans.length === 0
        ? "You have no goals."
        : plans
            .flatMap(({ goal, state, nextStep, learned = [] }) => [
              `${goal} (${state}): ${nextStep}`,
              ...learned.map(({ kind, reason }) => `- ${kind}: ${reason}`),
            ])
            .join("\n")
    );
  }
  const plan = plans.find(({ goal }) => goal === goalNamedIn(ownerText));
  if (plan === undefined) {
    return says("I found no plan for this goal.");
  }
  if (ownerText.startsWith(fakeWhyGoalPrefix)) {
    const looks = (plan.lastLooks ?? []).map(
      ({ at, reason }) => `- ${at}: ${reason}`
    );
    return says(
      looks.length === 0
        ? "I have not looked at this goal yet."
        : [`My last looks at ${plan.goal}:`, ...looks].join("\n")
    );
  }
  return callForPlan(ownerText, plan.goalPlanId);
};
