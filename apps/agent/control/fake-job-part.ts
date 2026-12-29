import { notesToolName } from "../src/notes/notes-tool-names.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import { toolResultsOf } from "./fake-completion.ts";

type Messages = (typeof ChatCompletionBodySchema.Type)["messages"];

const partSystemOpening = "You search the web for Billy";

const testSiteUrl = "https://site.test/test-site";

const partGoal = "Flats for at most 3000 zł";

const partBriefLabel = "What to find:";

const startedPartLabel = "Searches of this job on the web:";

const notDoneStatePattern = /start_part.*: (?:rejected|expired)/u;

const callOf = (id: string, name: string, input: object) => ({
  role: "assistant",
  content: `Next I use ${name.replaceAll("_", " ")}.`,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const withoutUntrustedMarks = (text: string) =>
  text.replaceAll(/\[(?:End of )?Untrusted Content[^\]]*\]/gu, "");

const textOf = (content: unknown) =>
  typeof content === "string" ? content : "";

const textAfter = (label: string, text: string) =>
  text.slice(text.indexOf(label) + label.length).trim();

export const fakePartJobMessage = (
  jobContext: string,
  page: string,
  results: readonly string[]
) => {
  if (jobContext.includes(startedPartLabel)) {
    return callOf("call-job-part-4", "finish_job", {
      result: `The Part gave: ${withoutUntrustedMarks(textAfter(startedPartLabel, jobContext))}`,
    });
  }
  if (notDoneStatePattern.test(jobContext)) {
    return callOf("call-job-part-4", "finish_job", {
      result: "I made no search.",
    });
  }
  if (results.length === 0) {
    return callOf("call-job-part-1", notesToolName, {
      op: "search",
      query: "flat",
    });
  }
  return results.length === 1
    ? callOf("call-job-part-2", "start_part", {
        brief: `${partGoal} on ${testSiteUrl}/${page}`,
      })
    : callOf("call-job-part-3", "keep_working", {
        notepad: "One search was started.",
      });
};

export const fakePartMessage = (messages: Messages) => {
  const isPart = messages.some(
    ({ role, content }) =>
      role === "system" && textOf(content).startsWith(partSystemOpening)
  );
  if (!isPart) {
    return;
  }
  const input = messages
    .map(({ content }) => textOf(content))
    .find((text) => text.startsWith(partBriefLabel));
  const [browserResult] = toolResultsOf(messages);
  return browserResult === undefined
    ? callOf("call-part-1", "run_browser_task", {
        goal: partGoal,
        startUrl: /https:\/\/\S+/u.exec(input ?? "")?.[0] ?? testSiteUrl,
        locale: "pl-PL",
      })
    : callOf("call-part-2", "finish_part", {
        result: withoutUntrustedMarks(browserResult).slice(0, 1000),
      });
};
