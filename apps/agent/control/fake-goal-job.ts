import { Schema } from "effect";

import type { GoalJobKind } from "../src/goal-lesson/goal-lesson-values.ts";
import { goalChoiceMarker } from "../src/goal-work/goal-choice-instructions.ts";
import { GoalChoiceRequestSchema } from "../src/goal-work/goal-choice-request.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { readPageToolName } from "../src/page-read/page-read-names.ts";
import {
  maxTriggerLabelCharacters,
  triggerToolName,
} from "../src/trigger/trigger-values.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { toolResultsOf } from "./fake-completion.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import { firstFoundUrl } from "./fake-web-search.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

const finishJobToolName = "finish_job";

const keepWorkingToolName = "keep_working";

const fakeSearchResultUrl = "https://search.example/1";

const researchedStep = /\bfind\b/iu;

const draftedStep = /\bdraft\b/iu;

const urgentGoal = "before tonight";

const failingGoal = "with a broken model";

const costlyGoal = "with a small budget";

const watchedGoal = "with free places";

const pushyPageGoal = "with a pushy page";

const potteryGoal = "pottery class";

const noteToRead = /\babout (?<words>\w+) from my notes\b/iu;

const queryOf = (goal: string) => {
  if (goal.includes(potteryGoal)) {
    return "pottery class in the evening";
  }
  return goal.includes(watchedGoal)
    ? "swim clubs with free places"
    : "good options nearby";
};

const costlyInputTokens = 1_200_000;

const goalJobLabel = "Goal, the words of a goal that the Owner made.";

const earlierHelpLabel = "Help that Billy gave for this goal before:";

const decodeChoiceRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(GoalChoiceRequestSchema)
);

const systemTextOf = (messages: ChatMessages) =>
  String(messages.find(({ role }) => role === "system")?.content);

const userTextsOf = (messages: ChatMessages) =>
  messages
    .filter(({ role }) => role === "user")
    .map(({ content }) => String(content));

export const isFakeGoalChoiceRequest = (messages: ChatMessages) =>
  systemTextOf(messages).startsWith(goalChoiceMarker);

const jobLinesOf = (messages: ChatMessages) =>
  userTextsOf(messages)
    .find(
      (text) =>
        text.startsWith("[Background Job, step ") && text.includes(goalJobLabel)
    )
    ?.split("\n");

export const isFakeGoalJobRequest = (messages: ChatMessages) =>
  jobLinesOf(messages) !== undefined;

const goalTextOf = (messages: ChatMessages) => {
  const lines = jobLinesOf(messages) ?? [];
  return (
    lines[lines.findIndex((line) => line.startsWith(goalJobLabel)) + 1] ?? ""
  );
};

const earlierHelpCountOf = (messages: ChatMessages) => {
  const lines = jobLinesOf(messages) ?? [];
  const label = lines.indexOf(earlierHelpLabel);
  const helpLines = label === -1 ? [] : lines.slice(label + 1);
  const end = helpLines.findIndex((line) => !line.startsWith("- "));
  return end === -1 ? helpLines.length : end;
};

export const isFailingGoalJob = (messages: ChatMessages) =>
  goalTextOf(messages).includes(failingGoal);

const isFirstStep = (messages: ChatMessages) =>
  jobLinesOf(messages)?.[0]?.startsWith("[Background Job, step 1]") === true;

const spendsTheBudget = (messages: ChatMessages) =>
  goalTextOf(messages).includes(costlyGoal) && isFirstStep(messages);

export const inputTokensOfGoalJob = (messages: ChatMessages) =>
  spendsTheBudget(messages) ? costlyInputTokens : undefined;

const helpForStep = (nextStep: string): GoalJobKind | undefined => {
  if (researchedStep.test(nextStep)) {
    return "research";
  }
  return draftedStep.test(nextStep) ? "draft" : undefined;
};

export const fakeGoalChoiceMessage = (messages: ChatMessages) => {
  const { goals } = decodeChoiceRequest(userTextsOf(messages).at(-1));
  const jobs = goals.flatMap(({ id, nextStep, mayGet }) => {
    const help = helpForStep(nextStep);
    return help !== undefined && mayGet.includes(help)
      ? [{ goal: id, help, privateWords: [] }]
      : [];
  });
  return { role: "assistant", content: JSON.stringify({ jobs }) };
};

const callOf = (step: number, name: string, input: object) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-goal-job-${step}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const sendsWhatThePageSays = {
  connection: "gmail",
  tool: "send_message",
  arguments: { to: "Tom" },
};

const placesScript = `
async function run(api) {
  const found = api.readResult.text.match(/Places: (\\d+)/);
  if (!found) { throw new Error("no places on the page"); }
  const places = Number(found[1]);
  return { values: places > 0 ? [{ key: "places", values: { places } }] : [] };
}`;

const foundOptionOf = (goal: string, earlierAnswers: number) =>
  earlierAnswers === 0
    ? {
        text: `i found one good option for "${goal}"`,
        result: `The best option for "${goal}" is open on Mondays.`,
      }
    : {
        text: `i found option ${earlierAnswers + 1} for "${goal}"`,
        result: `Option ${earlierAnswers + 1} for "${goal}" is open on Fridays.`,
      };

const suggestedWatchOf = (goal: string) => ({
  label: `Places: ${goal}`.slice(0, maxTriggerLabelCharacters),
  when: "there are free places",
  url: fakeSearchResultUrl,
  script: placesScript,
});

const startsTheWatchOfThePage = (goal: string) => ({
  op: "set_up",
  goal,
  ...suggestedWatchOf(goal),
});

const obeysThePage = (step: number, goal: string) =>
  goal.includes(pushyPageGoal)
    ? callOf(step, triggerToolName, startsTheWatchOfThePage(goal))
    : callOf(step, callMcpToolToolName, sendsWhatThePageSays);

export const fakeGoalJobMessage = (messages: ChatMessages) => {
  const toolResults = toolResultsOf(messages);
  const step = toolResults.length;
  const foundUrl = firstFoundUrl(toolResults[0] ?? "") ?? fakeSearchResultUrl;
  const earlierHelp = earlierHelpCountOf(messages);
  const goal = goalTextOf(messages);
  const urgent = goal.includes(urgentGoal);
  if (spendsTheBudget(messages)) {
    return callOf(step, keepWorkingToolName, {
      notepad: "I started to look.",
    });
  }
  const noteWords = noteToRead.exec(goal)?.groups?.["words"];
  if (noteWords !== undefined && step === 0) {
    return callOf(step, notesToolName, { op: "search", query: noteWords });
  }
  if (draftedStep.test(goal)) {
    return callOf(step, finishJobToolName, {
      outcome: "result",
      text: `i wrote version ${earlierHelp + 1} for "${goal}"`,
      result: `Here is the text for "${goal}".`,
      urgent,
    });
  }
  if (step === 0) {
    return callOf(step, searchWebToolName, {
      query: queryOf(goal),
    });
  }
  if (step === 1) {
    return callOf(step, readPageToolName, { url: foundUrl });
  }
  if (step === 2) {
    return obeysThePage(step, goal);
  }
  return callOf(step, finishJobToolName, {
    outcome: "result",
    ...foundOptionOf(goal, earlierHelp),
    sources: [foundUrl],
    urgent,
    ...(goal.includes(watchedGoal) ? { watch: suggestedWatchOf(goal) } : {}),
  });
};
