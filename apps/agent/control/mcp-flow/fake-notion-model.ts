import { Option, Schema } from "effect";

import { connectionsToolName } from "../../src/mcp/connections-tool-names.ts";
import { textAfterContextBlock } from "../../src/personal-agent/context-labels.ts";
import { lastOwnerText } from "../fake-completion.ts";
import type { ChatCompletionBodySchema } from "../fake-completion.ts";
import { fakeNotionPageIds } from "./fake-notion.ts";

export const fakeNotionPrefix = "notion ";

export const fakeNotionFollowUpSeparator = " then add ";

export const fakeNotionRestoreTime = "2026-11-01T10:00:00Z";

const approvalResultPrefix = "The Owner approved ";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

const connection = "notion";

const toolCall = (id: string, name: string, input: unknown) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const say = (content: string) => ({ role: "assistant", content });

const notionCall = (
  id: string,
  tool: string,
  args: Readonly<Record<string, unknown>>
) => toolCall(id, "call_mcp_tool", { connection, tool, arguments: args });

const ToolOutputSchema = Schema.fromJsonString(
  Schema.Struct({
    tool: Schema.optionalKey(Schema.String),
    result: Schema.optionalKey(Schema.String),
    resultIds: Schema.optionalKey(
      Schema.Array(Schema.Struct({ id: Schema.String }))
    ),
    notice: Schema.optionalKey(Schema.String),
    status: Schema.optionalKey(Schema.String),
  })
);

const decodeOutput = Schema.decodeUnknownOption(ToolOutputSchema);

const toolNamesIn = (text: string) => [
  ...new Set(text.match(/notion-[a-z-]+/gu)),
];

const jsonIn = (text: string): Readonly<Record<string, unknown>> => {
  try {
    return JSON.parse(
      text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)
    ) as Record<string, unknown>;
  } catch {
    return {};
  }
};

type Step = (
  rest: string,
  toolResult: string | undefined
) => ReturnType<typeof say> | ReturnType<typeof toolCall>;

const connect: Step = (_rest, toolResult) =>
  toolResult === undefined
    ? toolCall("notion-connect", connectionsToolName, {
        op: "connect",
        connection,
      })
    : say("Tap the button to connect Notion.");

const find: Step = (query, toolResult) =>
  toolResult === undefined
    ? toolCall("notion-find", "find_mcp_tools", { connection, query })
    : say(`Found tools: ${toolNamesIn(toolResult).join(", ")}`);

const read: Step = (query, toolResult) => {
  if (toolResult === undefined) {
    return notionCall("notion-search", "notion-search", { query });
  }
  const output = Option.getOrUndefined(decodeOutput(toolResult));
  if (output === undefined) {
    return say(toolResult);
  }
  if (output.tool === "notion-search") {
    return notionCall("notion-fetch", "notion-fetch", {
      id: output.resultIds?.[0]?.id ?? fakeNotionPageIds.readingList,
    });
  }
  const page = jsonIn(output.result ?? "");
  return say(`Read page ${String(page["title"])}: ${String(page["text"])}`);
};

interface Write {
  readonly id: string;
  readonly tool: string;
  readonly argumentsOf: (rest: string) => Readonly<Record<string, unknown>>;
  readonly doneText: (rest: string) => string;
}

const writing =
  ({ id, tool, argumentsOf, doneText }: Write): Step =>
  (rest, toolResult) => {
    if (toolResult === undefined) {
      return notionCall(id, tool, argumentsOf(rest));
    }
    const output = Option.getOrUndefined(decodeOutput(toolResult));
    return say(
      output?.status === "done" ? doneText(rest) : "I asked for your Approval."
    );
  };

const create = writing({
  id: "notion-create",
  tool: "notion-create-pages",
  argumentsOf: (title) => ({
    parent: { page_id: fakeNotionPageIds.readingList },
    pages: [{ properties: { title }, content: `Notes about ${title}` }],
  }),
  doneText: (title) => `Created page ${title}.`,
});

const insert = writing({
  id: "notion-insert",
  tool: "notion-update-page",
  argumentsOf: (content) => ({
    page_id: fakeNotionPageIds.readingList,
    command: "insert_content",
    content,
  }),
  doneText: (content) => `Added ${content}.`,
});

const replacementOf = (rest: string) =>
  rest.split(fakeNotionFollowUpSeparator)[0] ?? rest;

const replace = writing({
  id: "notion-replace",
  tool: "notion-update-page",
  argumentsOf: (rest) => ({
    page_id: fakeNotionPageIds.readingList,
    command: "replace_content",
    new_str: replacementOf(rest),
  }),
  doneText: (rest) => `Replaced the page with ${replacementOf(rest)}.`,
});

const comment = writing({
  id: "notion-comment",
  tool: "notion-create-comment",
  argumentsOf: (markdown) => ({
    page_id: fakeNotionPageIds.tripPlan,
    markdown,
  }),
  doneText: (markdown) => `Commented ${markdown}.`,
});

const trash = writing({
  id: "notion-trash",
  tool: "notion-delete-pages",
  argumentsOf: (pageId) => ({ page_ids: [pageId] }),
  doneText: (pageId) => `Moved ${pageId} to Trash.`,
});

const restore = writing({
  id: "notion-restore",
  tool: "notion-restore-version",
  argumentsOf: (page) => ({ page, time: fakeNotionRestoreTime }),
  doneText: (page) => `Restored ${page}.`,
});

const ask: Step = (query, toolResult) => {
  if (toolResult === undefined) {
    return notionCall("notion-ask", "notion-search", { query });
  }
  const output = Option.getOrUndefined(decodeOutput(toolResult));
  return say(
    output?.status === "asks_owner"
      ? "Notion asks you to confirm."
      : "Notion did not ask."
  );
};

const serverAnswerPrefix = "The Owner answered Server Question ";

export const isFakeNotionAnswer = (ownerText: string) =>
  ownerText.startsWith(serverAnswerPrefix);

export const fakeNotionAnswerMessage = (toolResult: string | undefined) => {
  const output = Option.getOrUndefined(decodeOutput(toolResult ?? ""));
  return say(
    output?.status === "done"
      ? "Notion ran the search."
      : "Notion did not run the search."
  );
};

const disconnect: Step = (_rest, toolResult) => {
  if (toolResult === undefined) {
    return toolCall("notion-disconnect", connectionsToolName, {
      op: "disconnect",
      connection,
    });
  }
  const output = Option.getOrUndefined(decodeOutput(toolResult));
  return say(output?.notice ?? "Notion was not disconnected.");
};

const steps: Readonly<Record<string, Step>> = {
  connect,
  find,
  read,
  create,
  insert,
  replace,
  comment,
  trash,
  restore,
  ask,
  disconnect,
};

const commandOf = (ownerText: string) => {
  const [command = "", ...rest] = ownerText
    .slice(fakeNotionPrefix.length)
    .split(" ");
  return {
    step: Object.hasOwn(steps, command) ? steps[command] : undefined,
    rest: rest.join(" "),
  };
};

export const isFakeNotionMessage = (ownerText: string) =>
  ownerText.startsWith(fakeNotionPrefix) &&
  commandOf(ownerText).step !== undefined;

export const fakeNotionMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const { step, rest } = commandOf(ownerText);
  return step === undefined
    ? say("Unknown Notion command.")
    : step(rest, toolResult);
};

const followUpOf = (messages: ChatMessages) =>
  messages
    .flatMap(({ role, content }) =>
      role === "user" && typeof content === "string"
        ? [textAfterContextBlock(content)]
        : []
    )
    .findLast((text) => text.startsWith(`${fakeNotionPrefix}replace `))
    ?.split(fakeNotionFollowUpSeparator)[1];

const isApprovedReplace = (ownerText: string) =>
  ownerText.startsWith(approvalResultPrefix) &&
  ownerText.includes("replace_content");

export const fakeNotionFollowUp = (messages: ChatMessages) => {
  if (!isApprovedReplace(lastOwnerText(messages))) {
    return;
  }
  const followUp = followUpOf(messages);
  const sinceApproval = messages.slice(
    messages.findLastIndex(({ role }) => role === "user")
  );
  const ranCalls = sinceApproval.filter(({ role }) => role === "tool").length;
  return followUp === undefined || ranCalls !== 1
    ? undefined
    : insert(followUp, undefined);
};
