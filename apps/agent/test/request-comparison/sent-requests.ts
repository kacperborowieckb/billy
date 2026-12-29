import { wrapLanguageModel } from "ai";

import {
  browserTaskSystemText,
  formTaskSystemText,
} from "../../src/browser-task/browser-task-prompt.ts";
import { partSystemText } from "../../src/job-part/part-context.ts";
import type {
  ModelTask,
  ResolvedRoute,
} from "../../src/model-gateway/model-provider.ts";
import { requestBytesOf } from "./request-bytes.ts";
import type { ProviderCall } from "./request-bytes.ts";
import type { SentRequest } from "./request-comparison.ts";

interface RecordedCall {
  readonly task: ModelTask;
  readonly call: ProviderCall;
}

const recorder = { isOn: false, calls: [] as RecordedCall[] };

const jobRunKinds = [
  { kind: "browser_task", systemText: browserTaskSystemText },
  { kind: "browser_task", systemText: formTaskSystemText },
  { kind: "job_part", systemText: partSystemText },
  { kind: "job_turn", systemText: "You do one step of a Background Job" },
];

const kindOf = (task: ModelTask, { prompt }: ProviderCall) => {
  if (task !== "background_job") {
    return task;
  }
  const systemText = prompt
    .flatMap(({ role, content }) => (role === "system" ? [content] : []))
    .join("\n");
  return (
    jobRunKinds.find((run) => systemText.includes(run.systemText))?.kind ?? task
  );
};

const messagesOf = ({ prompt }: ProviderCall) =>
  prompt.filter(({ role }) => role !== "system");

const isLaterStepOf = (
  { task, call }: RecordedCall,
  { task: earlierTask, call: earlier }: RecordedCall
) => {
  const messages = messagesOf(call);
  const earlierMessages = messagesOf(earlier);
  const added = messages.slice(earlierMessages.length);
  return (
    task === earlierTask &&
    added.length > 0 &&
    added[0]?.role === "assistant" &&
    (task === "background_job" || added.every(({ role }) => role !== "user")) &&
    JSON.stringify(messages.slice(0, earlierMessages.length)) ===
      JSON.stringify(earlierMessages)
  );
};

export const recordedModel = (
  task: ModelTask,
  model: ResolvedRoute["model"]
): ResolvedRoute["model"] =>
  recorder.isOn
    ? wrapLanguageModel({
        model,
        middleware: {
          wrapGenerate: ({ doGenerate, params }) => {
            recorder.calls.push({ task, call: params });
            return doGenerate();
          },
        },
      })
    : model;

const sentRequestOf = (
  { task, call }: RecordedCall,
  index: number,
  calls: readonly RecordedCall[]
): SentRequest => ({
  task,
  kind: kindOf(task, call),
  step: calls
    .slice(0, index)
    .some((earlier) => isLaterStepOf({ task, call }, earlier))
    ? "later"
    : "first",
  bytes: requestBytesOf(call),
});

export const requestsSentDuring = async <Result>(
  work: () => Promise<Result>
) => {
  recorder.calls = [];
  recorder.isOn = true;
  try {
    return {
      result: await work(),
      sent: recorder.calls.map(sentRequestOf),
    };
  } finally {
    recorder.isOn = false;
  }
};
