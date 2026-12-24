import { Effect, Schema } from "effect";

import {
  calendarEventRoute,
  JobWaitReportSchema,
  jobWaitRoute,
  NightReportSchema,
  nightRoute,
  PlannedJobReportSchema,
  plannedJobRoute,
  quietLookRoute,
  QuietLookReportSchema,
  WatchHourReportSchema,
  watchHourRoute,
} from "../look-steps/look-contract.ts";
import type { FakeModelCall } from "./fake-model-call.ts";
import { readWakeReasons, renderWakeReasons } from "./wake-reasons.ts";

const lookStep = "look";
const lookLaterPrefix = "look after days: ";
const nightLaterPrefix = "night after days: ";
const watchHourPrefix = "watch hour with places: ";
const calendarEventPrefix = "calendar event: ";
const wakeReasonsStep = "wake reasons";
const plannedJobStep = "run planned job";
const endJobWaitStep = "end job wait";
const endJobWaitWithoutInstanceStep = "end job wait without instance";

export const workerMainWithLooks = "look-steps/worker.ts";

export const isLookStep = (text: string) =>
  text === lookStep ||
  text === wakeReasonsStep ||
  text === plannedJobStep ||
  text === endJobWaitStep ||
  text === endJobWaitWithoutInstanceStep ||
  text.startsWith(lookLaterPrefix) ||
  text.startsWith(nightLaterPrefix) ||
  text.startsWith(watchHourPrefix) ||
  text.startsWith(calendarEventPrefix);

interface LookOfOwner {
  readonly workerUrl: URL;
  readonly operatorToken: string;
  readonly ownerId: string;
  readonly modelCalls: () => readonly FakeModelCall[];
}

const decodeNight = Schema.decodeUnknownSync(NightReportSchema);

const decodeJobWait = Schema.decodeUnknownSync(JobWaitReportSchema);

const decodePlannedJob = Schema.decodeUnknownSync(PlannedJobReportSchema);

const decodeWatchHour = Schema.decodeUnknownSync(WatchHourReportSchema);

const decodeReport = Schema.decodeUnknownSync(QuietLookReportSchema);

const post = (
  { workerUrl, operatorToken, ownerId }: LookOfOwner,
  route: string,
  body: Readonly<Record<string, unknown>>
) =>
  Effect.promise(async () => {
    const response = await fetch(new URL(route, workerUrl), {
      method: "POST",
      headers: { authorization: `Bearer ${operatorToken}` },
      body: JSON.stringify({ ownerId, ...body }),
    });
    if (!response.ok) {
      throw new Error(`${route} answered ${response.status}`);
    }
    return response.json();
  });

const daysLaterOf = (text: string) =>
  text === lookStep ? 0 : Number(text.slice(lookLaterPrefix.length));

const budgetWaitText = (until: string | null) =>
  until === null ? "" : `, waits for the Budget until ${until}`;

const runLook = Effect.fnUntraced(function* runLook(
  look: LookOfOwner,
  daysLater: number
) {
  const callsBefore = look.modelCalls().length;
  const { result, usageRows, calendarCalls, goalJob } = decodeReport(
    yield* post(look, quietLookRoute, { daysLater })
  );
  const modelCalls = look.modelCalls().slice(callsBefore);
  return [
    `Quiet Look${daysLater === 0 ? "" : ` ${daysLater} days later`}: ${result ?? "did not start"}`,
    `  model calls: ${modelCalls.length}, Usage rows: ${usageRows}, tool calls of the model: ${modelCalls.flatMap(({ toolCalls }) => toolCalls).join(", ") || "none"}`,
    `  calendar server calls in total: ${calendarCalls.join(", ") || "none"}`,
    goalJob === null
      ? "  goal job: none"
      : `  goal job: ${goalJob.status}${budgetWaitText(goalJob.waitsForBudgetUntil)}, Usage rows: ${goalJob.usageRows}, cost: $${goalJob.costUsd.toFixed(4)}`,
  ];
});

const runNight = Effect.fnUntraced(function* runNight(
  look: LookOfOwner,
  daysLater: number
) {
  const callsBefore = look.modelCalls().length;
  const { helps } = decodeNight(yield* post(look, nightRoute, { daysLater }));
  const reviews = look
    .modelCalls()
    .slice(callsBefore)
    .filter(({ purpose }) => purpose === "goal-help-review");
  return [
    `Night Review ${daysLater} days later: ${reviews.length} label calls for self-started help`,
    ...helps.map(
      ({ goal, kind, label }) =>
        `  ${kind} for "${goal}": ${label ?? "no label"}`
    ),
  ];
});

const runWatchHour = Effect.fnUntraced(function* runWatchHour(
  look: LookOfOwner,
  places: number
) {
  const { watches, readsBefore, readsAfter } = decodeWatchHour(
    yield* post(look, watchHourRoute, { places })
  );
  return [
    `One hour later, the page shows ${places} places: ${readsAfter - readsBefore} page reads`,
    ...(watches.length === 0
      ? ["  watches: none"]
      : watches.map(({ label, state }) => `  watch "${label}": ${state}`)),
  ];
});

const endJobWait = Effect.fnUntraced(function* endJobWait(
  look: LookOfOwner,
  withoutInstance: boolean
) {
  const callsBefore = look.modelCalls().length;
  const { waitedUntil, runnerBefore, runner, status, steps } = decodeJobWait(
    yield* post(look, jobWaitRoute, { withoutInstance })
  );
  if (waitedUntil === null) {
    return ["No job waits"];
  }
  const calls = look.modelCalls().length - callsBefore;
  return [
    `End of a job Wait until ${waitedUntil}${withoutInstance ? ", after its Workflow instance was deleted" : ""}`,
    `  job: ${status}, steps done: ${steps}, model calls after the Wait: ${calls}, new instance: ${runner === runnerBefore ? "no" : "yes"}`,
  ];
});

const runPlannedJob = Effect.fnUntraced(function* runPlannedJob(
  look: LookOfOwner
) {
  const { planned } = decodePlannedJob(yield* post(look, plannedJobRoute, {}));
  return planned === null
    ? ["No job is planned"]
    : [
        `The time of the Planned Job "${planned.task}" came: ${planned.state}, job: ${planned.job ?? "none"}`,
      ];
});

const dayIn = (timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());

const showWakeReasonsOfToday = Effect.fnUntraced(
  function* showWakeReasonsOfToday(look: LookOfOwner) {
    const read = (day: string) =>
      readWakeReasons({
        workerUrl: look.workerUrl.href,
        token: look.operatorToken,
        ownerId: look.ownerId,
        day,
      });
    const { timeZone } = yield* read(dayIn("UTC"));
    return [renderWakeReasons(yield* read(dayIn(timeZone)))];
  }
);

export const runLookStep = Effect.fnUntraced(function* runLookStep(
  text: string,
  look: LookOfOwner
) {
  if (text === wakeReasonsStep) {
    return yield* showWakeReasonsOfToday(look);
  }
  if (text === plannedJobStep) {
    return yield* runPlannedJob(look);
  }
  if (text === endJobWaitStep || text === endJobWaitWithoutInstanceStep) {
    return yield* endJobWait(look, text === endJobWaitWithoutInstanceStep);
  }
  if (text.startsWith(watchHourPrefix)) {
    return yield* runWatchHour(
      look,
      Number(text.slice(watchHourPrefix.length))
    );
  }
  if (text.startsWith(nightLaterPrefix)) {
    return yield* runNight(look, Number(text.slice(nightLaterPrefix.length)));
  }
  if (!text.startsWith(calendarEventPrefix)) {
    return yield* runLook(look, daysLaterOf(text));
  }
  const title = text.slice(calendarEventPrefix.length);
  const outcome = yield* post(look, calendarEventRoute, { title });
  return [`Calendar event in 3 days: "${title}" (connection ${outcome})`];
});
