import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { matchedWatchMarker } from "../src/trigger/trigger-values.ts";
import {
  fakeHandOverMessage,
  fakeJobWatchPrefix,
} from "./fake-background-job.ts";
import { fakeLogWatchPrefix, fakeLogWorkMessage } from "./fake-work-log.ts";

const fakeWatchPrefix = "watch: ";
const fakePagesWatchPrefix = "watch pages: ";
export const fakeFilesWatchPrefix = "watch files: ";
export const fakeTrackerWatchPrefix = "watch tracker: ";
export const fakePageWatchPrefix = "watch page: ";
const trackerOfRoutine = /; Tracker (?<id>\S+) v/u;
const dueDayPattern = /Due date: (?<day>\d{4}-\d{2}-\d{2})/u;

const pagesScript = `async function run(api) { const { data } = api.readResult; if (!data || !Array.isArray(data.results)) { throw new Error("unexpected shape"); } return { values: data.results.map((page) => ({ key: page.id, values: { title: page.title } })) }; }`;

const pagePriceScript = `async function run(api) { const found = api.readResult.text.match(/Price: (\\d+) PLN/); if (!found) { throw new Error("no price on the page"); } const price = Number(found[1]); return { values: price < 800 ? [{ key: "under-800", values: { price } }] : [] }; }`;

const fakeControlPattern =
  /^watch-(?<op>pause|resume|stop|change|list|forget): (?<word>[^|]+)(?:\|(?<newWord>.+))?$/u;

const triggerRunMarker = "Code found a new match for the watch of the Owner.";

const notesScriptFor = (word: string) =>
  `async function run(api) { const notes = await api.notes({ search: ${JSON.stringify(word)} }); return { values: notes.map((note) => ({ key: note.id, values: { note: note.text } })) }; }`;

const filesScriptFor = (word: string) =>
  `async function run(api) { const files = await api.fileExtracts({ search: ${JSON.stringify(word)} }); return { values: files.map((file) => ({ key: file.text.split("\\n")[1], values: { text: file.text } })) }; }`;

export const isFakeWatchRequest = (request: string) =>
  request.startsWith(fakeWatchPrefix) ||
  request.startsWith(fakeJobWatchPrefix) ||
  request.startsWith(fakeLogWatchPrefix) ||
  request.startsWith(fakePagesWatchPrefix) ||
  request.startsWith(fakeFilesWatchPrefix) ||
  request.startsWith(fakeTrackerWatchPrefix) ||
  request.startsWith(fakePageWatchPrefix) ||
  fakeControlPattern.test(request);

const trackerWatchOf = (name: string, systemText: string) => {
  const trackerId = trackerOfRoutine.exec(systemText)?.groups?.["id"] ?? "";
  return {
    label: `Short ${name} days`.slice(0, 40),
    when: `a ${name} entry under 6 arrives`,
    sources: { trackerIds: [trackerId] },
    script: `async function run(api) { const entries = await api.entries(${JSON.stringify(trackerId)}); return { values: entries.filter((entry) => entry.values.hours < 6).map((entry) => ({ key: entry.day, values: { hours: entry.values.hours } })) }; }`,
  };
};

const setUpOf = (request: string, systemText: string) => {
  if (request.startsWith(fakeTrackerWatchPrefix)) {
    return trackerWatchOf(
      request.slice(fakeTrackerWatchPrefix.length),
      systemText
    );
  }
  if (request.startsWith(fakePageWatchPrefix)) {
    return {
      label: "Page price",
      when: "the price drops under 800 PLN",
      page: { url: request.slice(fakePageWatchPrefix.length) },
      script: pagePriceScript,
    };
  }
  if (request.startsWith(fakePagesWatchPrefix)) {
    const query = request.slice(fakePagesWatchPrefix.length);
    return {
      label: `Pages about ${query}`.slice(0, 40),
      when: `a new page about ${query} appears`,
      read: { connection: "test_server", tool: "search", arguments: { query } },
      script: pagesScript,
    };
  }
  if (request.startsWith(fakeFilesWatchPrefix)) {
    const word = request.slice(fakeFilesWatchPrefix.length);
    return {
      label: `Files about ${word}`.slice(0, 40),
      when: `a new file about ${word} arrives`,
      sources: { fileExtracts: true },
      script: filesScriptFor(word),
    };
  }
  const word = request.slice(request.indexOf(": ") + 2);
  return {
    label: `Notes about ${word}`.slice(0, 40),
    when: `a new note about ${word} arrives`,
    sources: { notes: true },
    script: notesScriptFor(word),
  };
};

export const isFakeTriggerRun = (systemText: string) =>
  systemText.includes(triggerRunMarker);

const triggersCall = (input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-triggers-${String(input["op"])}`,
      type: "function",
      function: { name: "triggers", arguments: JSON.stringify(input) },
    },
  ],
});

const finalMessage = (toolResult: string) => ({
  role: "assistant",
  content: toolResult.includes("waits for the Owner's Approval")
    ? "Tap the button."
    : `Watch: ${toolResult}`,
});

const forgetPreviewCall = (watchId: string) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "call-forget-preview",
      type: "function",
      function: {
        name: "forget_preview",
        arguments: JSON.stringify({
          noteIds: [],
          profileEntryIds: [],
          watchIds: [watchId],
        }),
      },
    },
  ],
});

const controlInputOf = (
  op: string,
  watchId: string,
  newWord: string | undefined
) =>
  op === "change" && newWord !== undefined
    ? {
        op,
        watchId,
        when: `a new note about ${newWord} arrives`,
        script: notesScriptFor(newWord),
      }
    : { op, watchId };

const fakeControlMessage = (
  { op = "list", newWord }: Readonly<Record<string, string | undefined>>,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return triggersCall(
      op === "forget" ? { op: "list", includeStopped: true } : { op: "list" }
    );
  }
  if (toolResult.includes("preview_waits_for_tap")) {
    return {
      role: "assistant",
      content: "Preview ready, tap Approve to delete.",
    };
  }
  const watchId = /"watchId":"(?<id>[^"]+)"/u.exec(toolResult)?.groups?.["id"];
  if (op === "list" || watchId === undefined) {
    return finalMessage(toolResult);
  }
  return op === "forget"
    ? forgetPreviewCall(watchId)
    : triggersCall(controlInputOf(op, watchId, newWord));
};

export const fakeWatchMessage = (
  request: string,
  toolResult: string | undefined,
  systemText: string
) => {
  const control = fakeControlPattern.exec(request)?.groups;
  if (control !== undefined) {
    return fakeControlMessage(control, toolResult);
  }
  if (toolResult !== undefined) {
    return finalMessage(toolResult);
  }
  return triggersCall({ op: "set_up", ...setUpOf(request, systemText) });
};

const reminderOfferOf = (day: string) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "call-make_proposal",
      type: "function",
      function: {
        name: "make_proposal",
        arguments: JSON.stringify({
          choices: [
            {
              name: "Remind me",
              actions: [
                {
                  tool: schedulesToolName,
                  input: {
                    op: "set",
                    action: { _tag: "SendText", text: "Pay the invoice" },
                    localDueTime: `${day}T09:00`,
                  },
                },
              ],
            },
          ],
        }),
      },
    },
  ],
});

export const fakeTriggerRunMessage = (
  watchWords: string,
  instructionsAndContext: string,
  toolResult: string | undefined
) => {
  if (watchWords.includes(fakeJobWatchPrefix) && toolResult === undefined) {
    return fakeHandOverMessage();
  }
  const match =
    /^Match: (?<match>.*)$/mu.exec(instructionsAndContext)?.groups?.["match"] ??
    "nothing";
  if (watchWords.includes(fakeLogWatchPrefix)) {
    return fakeLogWorkMessage(match, toolResult);
  }
  const day = dueDayPattern.exec(instructionsAndContext)?.groups?.["day"];
  if (day !== undefined && toolResult === undefined) {
    return reminderOfferOf(day);
  }
  return {
    role: "assistant",
    content: `Your watch found: ${match}`,
  };
};

export const isFakeInvoiceFile = (ownerText: string) =>
  dueDayPattern.test(ownerText);

export const fakeInvoiceFileMessage = (
  ownerText: string,
  toolResult: string | undefined,
  instructionsAndContext: string
) => {
  const day = dueDayPattern.exec(ownerText)?.groups?.["day"] ?? "";
  if (
    toolResult === undefined &&
    !instructionsAndContext.includes(matchedWatchMarker)
  ) {
    return reminderOfferOf(day);
  }
  return { role: "assistant", content: "I kept your invoice." };
};
