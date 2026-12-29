import { momentOfStep } from "../../control/lab/page/moment-of-step.ts";
import type { Moment, OpenedLabRun } from "../../src/lab/lab-run-schema.ts";
import { sentLimitsOf } from "../../src/model-gateway/sent-limits.ts";
import { labRunsOf, openLabRun } from "../lab-routes.ts";
import { bytesWhenSentAgain } from "./request-bytes.ts";
import type { StoredRequest } from "./request-comparison.ts";

const problemsOf = ({ system, toolDefinitions, messages }: Moment) =>
  [
    { part: "system", ...system },
    { part: "tool_definitions", ...toolDefinitions },
    ...messages.map(({ section, ...part }) => ({ part: section, ...part })),
  ].flatMap(({ part, marks }) => marks.map((mark) => `${part} ${mark}`));

const marksWithComparedRest: ReadonlySet<string> = new Set([
  "tail redacted",
  "tail file_left_out",
]);

const storedStepOf = async (
  task: StoredRequest["task"],
  moment: Moment
): Promise<StoredRequest> => {
  const step = {
    task,
    step: moment.step === 1 ? ("first" as const) : ("later" as const),
  };
  const { system, toolDefinitions, messages } = moment;
  const problems = problemsOf(moment);
  return problems.some((problem) => !marksWithComparedRest.has(problem)) ||
    system.content === null ||
    toolDefinitions.content === null
    ? { ...step, problems }
    : {
        ...step,
        marks: problems,
        bytes: await bytesWhenSentAgain({
          system: system.content,
          toolDefinitions: toolDefinitions.content,
          messages: messages.flatMap(({ content }) => content ?? []),
          ...sentLimitsOf(moment),
        }),
      };
};

const kindsOfJobs: ReadonlySet<string> = new Set(["job_turn", "browser_task"]);

const taskOf = ({ run }: OpenedLabRun) =>
  kindsOfJobs.has(run.kind) ? "background_job" : run.kind;

const storedRequestsOfRun = (opened: OpenedLabRun) => {
  const { request, steps } = opened;
  return request.state === "kept"
    ? [
        storedStepOf(taskOf(opened), request.moment),
        ...steps
          .slice(1)
          .map(({ step }) =>
            storedStepOf(
              taskOf(opened),
              momentOfStep(request.moment, steps, step)
            )
          ),
      ]
    : [];
};

export const storedRequestsOf = async (ownerId: string) => {
  const runs = await labRunsOf(ownerId);
  const opened = await Promise.all(
    runs.map(({ id }) => openLabRun(ownerId, id))
  );
  return Promise.all(opened.flatMap(storedRequestsOfRun));
};
