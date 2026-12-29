import type { Moment, OpenedLabRun } from "../../src/lab/lab-run-schema.ts";
import { labRunsOf, openLabRun } from "../lab-routes.ts";
import { bytesWhenSentAgain } from "./request-bytes.ts";
import type { StoredRequest } from "./request-comparison.ts";

const problemsOf = ({ system, toolDefinitions, messages }: Moment) =>
  [
    { part: "system", ...system },
    { part: "tool_definitions", ...toolDefinitions },
    ...messages.map(({ section, ...part }) => ({ part: section, ...part })),
  ].flatMap(({ part, marks }) => marks.map((mark) => `${part} ${mark}`));

const firstStepOf = async (
  task: StoredRequest["task"],
  moment: Moment
): Promise<StoredRequest> => {
  const step = { task, step: "first" } as const;
  const { system, toolDefinitions, messages } = moment;
  if (system.content === null || toolDefinitions.content === null) {
    return { ...step, problems: problemsOf(moment) };
  }
  const problems = problemsOf(moment);
  return problems.length > 0
    ? { ...step, problems }
    : {
        ...step,
        bytes: await bytesWhenSentAgain({
          system: system.content,
          toolDefinitions: toolDefinitions.content,
          messages: messages.flatMap(({ content }) => content ?? []),
        }),
      };
};

const storedRequestOf = ({ run, request }: OpenedLabRun) =>
  request.state === "kept"
    ? [firstStepOf(run.kind as StoredRequest["task"], request.moment)]
    : [];

export const storedRequestsOf = async (ownerId: string) => {
  const runs = await labRunsOf(ownerId);
  const opened = await Promise.all(
    runs.map(({ id }) => openLabRun(ownerId, id))
  );
  return Promise.all(opened.flatMap(storedRequestOf));
};
