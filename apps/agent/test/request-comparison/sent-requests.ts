import { wrapLanguageModel } from "ai";
import { Effect, Schema } from "effect";

import {
  browserTaskSystemText,
  formTaskSystemText,
} from "../../src/browser-task/browser-task-prompt.ts";
import { partSystemText } from "../../src/job-part/part-context.ts";
import type {
  ModelTask,
  ResolvedRoute,
} from "../../src/model-gateway/model-provider.ts";
import { leftOutFileMarkOf } from "../../src/tracing/left-out-files.ts";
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

const bytesOfBase64 = Schema.decodeSync(Schema.Uint8ArrayFromBase64);

type SentUserPart = Extract<
  ProviderCall["prompt"][number],
  { readonly role: "user" }
>["content"][number];

const partWithFileMark = async (part: SentUserPart): Promise<SentUserPart> =>
  part.type === "file" && part.data.type === "data"
    ? {
        type: "text",
        text: await Effect.runPromise(
          leftOutFileMarkOf(
            part.mediaType,
            typeof part.data.data === "string"
              ? bytesOfBase64(part.data.data)
              : part.data.data
          )
        ),
      }
    : part;

const withFileMarks = async (call: ProviderCall): Promise<ProviderCall> => ({
  ...call,
  prompt: await Promise.all(
    call.prompt.map(async (message) =>
      message.role === "user"
        ? {
            ...message,
            content: await Promise.all(message.content.map(partWithFileMark)),
          }
        : message
    )
  ),
});

const sentRequestOf = async (
  { task, call }: RecordedCall,
  index: number,
  calls: readonly RecordedCall[]
): Promise<SentRequest> => ({
  task,
  kind: kindOf(task, call),
  step: calls
    .slice(0, index)
    .some((earlier) => isLaterStepOf({ task, call }, earlier))
    ? "later"
    : "first",
  bytes: requestBytesOf(await withFileMarks(call)),
});

export const requestsSentDuring = async <Result>(
  work: () => Promise<Result>
) => {
  recorder.calls = [];
  recorder.isOn = true;
  try {
    return {
      result: await work(),
      sent: await Promise.all(recorder.calls.map(sentRequestOf)),
    };
  } finally {
    recorder.isOn = false;
  }
};
