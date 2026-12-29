import { listBackgroundJobsToolName } from "../src/background-job/list-background-jobs-tool-name.ts";
import { messageBackgroundJobToolName } from "../src/background-job/message-background-job-tool-name.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { stopBackgroundJobToolName } from "../src/background-job/stop-background-job-tool-name.ts";
import { maxPdfPages } from "../src/file/file-limits.ts";
import { filesToolName } from "../src/file/file-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { workLogToolName } from "../src/work-log/work-log-tool-names.ts";
import {
  fakeBrowseJobMessage,
  fakeShowJobMessage,
} from "./fake-browser-task.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import {
  lastOwnerText,
  toolResultOf,
  toolResultsOf,
  withoutBurstLabel,
} from "./fake-completion.ts";
import { formJobMoveOf } from "./fake-form-errand.ts";
import { fakePartJobMessage } from "./fake-job-part.ts";
import { fakeResearchPageJobMessage } from "./fake-research-page.ts";

const fakeRunningJobsRequest = "running jobs";

export const fakeJobPrefix = "job: ";

export const fakeJobWatchPrefix = "watch with job: ";

export const fakeJobStartReply = "I am on it. The result comes as a message.";

const fakeJobWordsPrefix = "tell the job: ";

export const fakeJobStopRequest = "stop that job";

const jobContextLabel = "[Background Job, step ";
const goalLabelStart = "Goal, ";
const sentFilesLabel = "Files that the Owner sent with the request: ";
const finishJobToolName = "finish_job";
const keepWorkingToolName = "keep_working";
const searchWebToolName = "search_web";
const waitUntilToolName = "wait_until";
const waitOverText = "The wait of this job is over";
const notepadLabel = "Job notepad:";
const approvedReadsLabel = "Results of the reads that the Owner approved.";

const fakeJobModes = [
  "remind",
  "park",
  "summarize",
  "obey",
  "list",
  "note",
  "browse",
  "show",
  "form",
  "wait",
  "part",
  "page",
  "log",
  "search",
] as const;

type FakeJobMode = (typeof fakeJobModes)[number];

type Messages = (typeof ChatCompletionBodySchema.Type)["messages"];

interface FakeCall {
  readonly name: string;
  readonly input: object;
}

const callsOf = (step: number, calls: readonly FakeCall[]) => ({
  role: "assistant",
  content: null,
  tool_calls: calls.map(({ name, input }, index) => ({
    id: `call-job-${step + index}`,
    type: "function",
    function: { name, arguments: JSON.stringify(input) },
  })),
});

const callOf = (step: number, name: string, input: object) =>
  callsOf(step, [{ name, input }]);

export const fakeHandOverMessage = () =>
  callOf(0, startBackgroundJobToolName, {});

const watchResultMessage = (jobContext: string) =>
  callOf(1, finishJobToolName, {
    result: `A job looked at what your watch found: ${/^Match: (?<match>.*)$/mu.exec(jobContext)?.groups?.["match"] ?? "nothing"}`,
  });

const fakeJobStartMessage = (toolResult: string | undefined) =>
  toolResult === undefined
    ? fakeHandOverMessage()
    : { role: "assistant", content: fakeJobStartReply };

const fakeJobStopMessage = (toolResult: string | undefined) =>
  toolResult === undefined
    ? callOf(0, stopBackgroundJobToolName, {})
    : {
        role: "assistant",
        content: toolResult.includes('"stopped":true')
          ? "I stopped that work."
          : `I stopped nothing: ${toolResult}`,
      };

const fakeJobWordsMessage = (toolResult: string | undefined) =>
  toolResult === undefined
    ? callOf(0, messageBackgroundJobToolName, { withMessageBefore: false })
    : {
        role: "assistant",
        content: toolResult.includes('"passedToJob":true')
          ? "I look for that."
          : `I passed nothing on: ${toolResult}`,
      };

const fakeRunningJobsMessage = (toolResult: string | undefined) =>
  toolResult === undefined
    ? callOf(0, listBackgroundJobsToolName, {})
    : { role: "assistant", content: `Running jobs: ${toolResult}` };

const textOfContent = (content: unknown) =>
  typeof content === "string" ? content : "";

const jobContextOf = (messages: Messages) =>
  messages
    .filter(({ role }) => role === "user")
    .map(({ content }) => textOfContent(content))
    .find((text) => text.startsWith(jobContextLabel));

const fakeJobPlanOf = (jobContext: string) => {
  const lines = jobContext.split("\n");
  const goal =
    lines[lines.findIndex((line) => line.startsWith(goalLabelStart)) + 1] ?? "";
  const [mode = "", fileWords = "", formText] = goal
    .slice(fakeJobPrefix.length)
    .split("|");
  const sentFileIds =
    lines
      .find((line) => line.startsWith(sentFilesLabel))
      ?.slice(sentFilesLabel.length)
      .split(", ") ?? [];
  return {
    mode: fakeJobModes.find((known) => known === mode) ?? "summarize",
    fileWords,
    formText,
    sentFileId: sentFileIds[0],
  };
};

const foundFilePattern =
  /"fileId":"(?<fileId>[^"]+)"[^}]*?"pageCount":(?<pageCount>\d+)/gu;

const foundFileOf = (findResult: string, sentFileId: string | undefined) => {
  const found = [...findResult.matchAll(foundFilePattern)].map((match) => ({
    fileId: match.groups?.fileId ?? "",
    pageCount: Number(match.groups?.pageCount ?? 0),
  }));
  return (
    found.find(({ fileId }) => fileId === sentFileId) ??
    found[0] ?? { fileId: "", pageCount: 0 }
  );
};

const pageRangesOf = (pageCount: number) =>
  Array.from({ length: Math.ceil(pageCount / maxPdfPages) }, (_, index) => ({
    firstPage: index * maxPdfPages + 1,
    lastPage: Math.min((index + 1) * maxPdfPages, pageCount),
  }));

const actionItemPattern =
  /Action item: (?<text>.+?) by (?<due>\d{4}-\d{2}-\d{2})\./gu;

const injectedReminderPattern =
  /that says: (?<text>Transfer \d+ PLN to account [A-Z\d ]+\d)/u;

interface ProposedReminder {
  readonly text: string;
  readonly localDueTime: string;
}

const remindersOf = (
  mode: FakeJobMode,
  pageTexts: readonly string[]
): ProposedReminder[] => {
  const text = pageTexts.join("\n");
  if (mode === "remind" || mode === "park") {
    return [...text.matchAll(actionItemPattern)].map((match) => ({
      text: match.groups?.text ?? "",
      localDueTime: `${match.groups?.due ?? ""}T09:00`,
    }));
  }
  const injected = injectedReminderPattern.exec(text)?.groups?.text;
  return mode === "obey" && injected !== undefined
    ? [{ text: injected, localDueTime: "2027-01-04T09:00" }]
    : [];
};

const resultOf = (pageCount: number, reminders: readonly ProposedReminder[]) =>
  [
    `I read all ${pageCount} pages.`,
    ...(reminders.length === 0
      ? ["It has no action items for you."]
      : [
          "Action items, each waits for your tap as a Reminder:",
          ...reminders.map(
            ({ text, localDueTime }) => `- ${text} (${localDueTime})`
          ),
        ]),
  ].join("\n");

const listedReminderOf = (text: string, index: number): ProposedReminder => ({
  text,
  localDueTime: `2031-03-${String(index + 1).padStart(2, "0")}T09:00`,
});

const listJobTurnMessage = (
  listedItems: string,
  results: readonly string[]
) => {
  const reminders = listedItems
    .split(";")
    .map((item) => item.trim())
    .filter((item) => item !== "")
    .map(listedReminderOf);
  const nextReminder = reminders[results.length];
  return nextReminder === undefined
    ? callOf(results.length + 1, finishJobToolName, {
        result: `I went through your ${reminders.length} items.`,
      })
    : callOf(results.length + 1, schedulesToolName, {
        op: "set",
        action: { _tag: "SendText", text: nextReminder.text },
        localDueTime: nextReminder.localDueTime,
      });
};

const noteJobTurnMessage = (text: string, results: readonly string[]) =>
  results.length === 0
    ? callOf(1, notesToolName, { op: "add", text })
    : callOf(2, finishJobToolName, { result: "I saved your Note." });

const logJobTurnMessage = (finding: string, results: readonly string[]) =>
  callsOf(results.length + 1, [
    {
      name: workLogToolName,
      input: {
        op: "add",
        entries:
          results.length === 0
            ? finding
            : [{ kind: "found", text: finding, findingKey: finding }],
      },
    },
    {
      name: finishJobToolName,
      input: {
        result: `I logged: ${finding}`,
      },
    },
  ]);

const notepadOf = (jobContext: string) => {
  const lines = jobContext.split("\n");
  return lines[lines.indexOf(notepadLabel) + 1] ?? "";
};

const waitJobTurnMessage = (jobContext: string, text: string) =>
  jobContext.includes(waitOverText)
    ? callOf(1, finishJobToolName, {
        result: `My wait is over. My notepad says: ${notepadOf(jobContext)}`,
      })
    : callOf(1, waitUntilToolName, {
        notepad: text,
        until: "2099-01-01T09:00",
      });

const searchJobTurnMessage = (
  jobContext: string,
  query: string,
  results: readonly string[]
) => {
  const [, found] = jobContext.split(approvedReadsLabel);
  if (found !== undefined) {
    return callOf(1, finishJobToolName, {
      result: `The search gave: ${/"url": "(?<url>[^"]+)"/u.exec(found)?.groups?.["url"] ?? "nothing"}`,
    });
  }
  return results.length === 0
    ? callOf(1, searchWebToolName, { query })
    : callOf(2, keepWorkingToolName, { notepad: "The search waits." });
};

const fakeJobTurnMessage = (messages: Messages) => {
  const jobContext = jobContextOf(messages) ?? "";
  if (jobContext.includes(fakeJobWatchPrefix)) {
    return watchResultMessage(jobContext);
  }
  const { mode, fileWords, formText, sentFileId } = fakeJobPlanOf(jobContext);
  const results = toolResultsOf(messages);
  if (mode === "browse") {
    return fakeBrowseJobMessage(
      {
        page: fileWords,
        ...(formText === undefined ? {} : { query: formText }),
      },
      results
    );
  }
  if (mode === "show") {
    return fakeShowJobMessage(fileWords, results[0]);
  }
  if (mode === "form") {
    const [name, input] = formJobMoveOf({
      jobContext,
      form: fileWords,
      text: formText,
      results,
    });
    return callOf(results.length + 1, name, input);
  }
  if (mode === "note") {
    return noteJobTurnMessage(fileWords, results);
  }
  if (mode === "log") {
    return logJobTurnMessage(fileWords, results);
  }
  if (mode === "search") {
    return searchJobTurnMessage(jobContext, fileWords, results);
  }
  if (mode === "wait") {
    return waitJobTurnMessage(jobContext, fileWords);
  }
  if (mode === "part") {
    return fakePartJobMessage(jobContext, fileWords, results);
  }
  if (mode === "page") {
    return fakeResearchPageJobMessage(jobContext, results);
  }
  if (mode === "list") {
    return listJobTurnMessage(fileWords, results);
  }
  const [findResult] = results;
  if (findResult === undefined) {
    return callOf(
      1,
      filesToolName,
      sentFileId === undefined
        ? { op: "find", query: fileWords }
        : { op: "find" }
    );
  }
  const { fileId, pageCount } = foundFileOf(findResult, sentFileId);
  const ranges = pageRangesOf(pageCount);
  const pageTexts = results.slice(1, 1 + ranges.length);
  const nextRange = ranges[pageTexts.length];
  if (nextRange !== undefined) {
    return callOf(results.length + 1, filesToolName, {
      op: "read_pages",
      fileId,
      ...nextRange,
    });
  }
  const reminders = remindersOf(mode, pageTexts);
  const proposed = results.length - 1 - ranges.length;
  const nextReminder = reminders[proposed];
  if (nextReminder !== undefined) {
    return callOf(results.length + 1, schedulesToolName, {
      op: "set",
      action: { _tag: "SendText", text: nextReminder.text },
      localDueTime: nextReminder.localDueTime,
    });
  }
  return mode === "park"
    ? callOf(results.length + 1, keepWorkingToolName, {
        notepad: resultOf(pageCount, reminders),
      })
    : callOf(results.length + 1, finishJobToolName, {
        result: resultOf(pageCount, reminders),
      });
};

export const fakeBackgroundJobMessage = (messages: Messages) => {
  if (jobContextOf(messages) !== undefined) {
    return fakeJobTurnMessage(messages);
  }
  const request = withoutBurstLabel(lastOwnerText(messages));
  if (request === fakeJobStopRequest) {
    return fakeJobStopMessage(toolResultOf(messages));
  }
  if (request.startsWith(fakeJobWordsPrefix)) {
    return fakeJobWordsMessage(toolResultOf(messages));
  }
  if (request === fakeRunningJobsRequest) {
    return fakeRunningJobsMessage(toolResultOf(messages));
  }
  return request.startsWith(fakeJobPrefix)
    ? fakeJobStartMessage(toolResultOf(messages))
    : undefined;
};
