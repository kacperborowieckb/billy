import { Validator } from "@cfworker/json-schema";
import type { Schema as JsonSchema } from "@cfworker/json-schema";
import { describe, expect, it } from "vitest";

import { fakeGmailDenied } from "../control/mcp-flow/fake-gmail-confirmation.ts";
import {
  fakeGmailInbox,
  fakeGmailOwner,
  fakeGmailThreadIds,
} from "../control/mcp-flow/fake-gmail-inbox.ts";
import {
  createFakeGmailMailbox,
  fakeGmailTools,
} from "../control/mcp-flow/fake-gmail.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
import gmailToolDefinitions from "../control/mcp-flow/gmail-tool-definitions.json" with { type: "json" };
import { toolCopyOf } from "../src/mcp/mcp-hub-results.ts";
import { fingerprintedMcpCopiesOf } from "../src/mcp/mcp-tool-fingerprint.ts";
import { mcpToolKindOf } from "../src/mcp/mcp-tool-kind.ts";

const copies = await fingerprintedMcpCopiesOf(fakeGmailTools.map(toolCopyOf));

const readNames = [
  "get_draft",
  "get_message",
  "get_thread",
  "list_drafts",
  "list_filters",
  "list_labels",
  "search_threads",
];

const structuredOf = (answer: object) =>
  (answer as { readonly structuredContent?: unknown }).structuredContent;

const threadIdsFor = (query: string) => {
  const found = structuredOf(
    createFakeGmailMailbox().answerTool("search_threads", { query })
  ) as { readonly threads?: readonly { readonly id: string }[] };
  return (found.threads ?? []).map(({ id }) => id);
};

const answerOf = (choice: string) => ({
  approval_choice: {
    action: "accept",
    content: { approval_choice: choice },
  },
});

const stateOf = (question: object) =>
  (question as { readonly requestState?: string }).requestState;

describe("the Gmail profile", () => {
  it("records the definitions of the live tool list", () => {
    expect(
      gmailCatalogEntry.tools.map(({ name, drafted }) => [
        name,
        drafted?.fingerprint,
      ])
    ).toEqual(
      copies
        .map(({ name, fingerprint }) => [name, fingerprint])
        .toSorted(([left = ""], [right = ""]) => (left < right ? -1 : 1))
    );
  });

  it("opens the reads, asks for each mail that leaves, and blocks every other tool", () => {
    const kinds = copies.map((tool) => ({
      name: tool.name,
      kind: mcpToolKindOf(gmailCatalogEntry, { tool, args: {} }),
    }));

    expect(
      kinds
        .filter(({ kind }) => kind === "read")
        .map(({ name }) => name)
        .toSorted()
    ).toEqual(readNames);
    expect(
      kinds
        .filter(({ kind }) => kind !== "read" && kind !== "blocked")
        .toSorted((left, right) => left.name.localeCompare(right.name))
    ).toEqual([
      { name: "create_draft", kind: "destructive" },
      { name: "forward", kind: "destructive" },
      { name: "reply", kind: "destructive" },
      { name: "send_message", kind: "destructive" },
    ]);
  });
});

describe("the fake Gmail server", () => {
  it.each([
    ["search_threads", {}],
    ["get_thread", { threadId: fakeGmailThreadIds.invoiceQuestion }],
    ["get_message", { messageId: fakeGmailInbox[0]?.id }],
    ["list_labels", {}],
    ["list_drafts", {}],
    ["list_filters", {}],
  ])("answers %s in the shape that Google documents", (tool, args) => {
    const definition = gmailToolDefinitions.find(({ name }) => name === tool);
    const validator = new Validator({
      ...(definition?.outputSchema as JsonSchema),
      additionalProperties: false,
    });

    const result = validator.validate(
      structuredOf(createFakeGmailMailbox().answerTool(tool, args))
    );

    expect(result.errors).toEqual([]);
  });

  it.each([
    ["from:ana trip", [fakeGmailThreadIds.trip]],
    ["subject:invoice is:unread", [fakeGmailThreadIds.invoiceQuestion]],
    ["has:attachment", [fakeGmailThreadIds.invoiceQuestion]],
    ["category:promotions -from:garden", [fakeGmailThreadIds.shopNewsletter]],
    ["in:trash", []],
  ])("finds the threads for %s", (query, threadIds) => {
    expect(threadIdsFor(query)).toEqual(threadIds);
  });

  it("refuses a search term that it does not know", () => {
    expect(
      createFakeGmailMailbox().answerTool("search_threads", {
        query: "older_than:2d",
      })
    ).toMatchObject({ isError: true });
  });

  it("asks before a send, runs it after Allow once, and records both", () => {
    const { answerTool, writes } = createFakeGmailMailbox();
    const args = { to: ["ana@example.com"], subject: "Hi", body: "Yes." };

    const question = answerTool("send_message", args);
    const answer = answerTool("send_message", args, {
      inputResponses: answerOf("ALLOW_ONCE"),
      requestState: stateOf(question),
    });

    expect(question).toMatchObject({ resultType: "input_required" });
    expect(answer).not.toHaveProperty("isError");
    expect(writes).toEqual([
      { tool: "send_message", arguments: args, outcome: "Asked" },
      { tool: "send_message", arguments: args, outcome: "Allowed" },
    ]);
  });

  it("refuses an answer for other arguments, and a denied send", () => {
    const { answerTool, writes } = createFakeGmailMailbox();
    const args = { to: ["ana@example.com"], body: "Yes." };
    const requestState = stateOf(answerTool("send_message", args));

    const changed = answerTool(
      "send_message",
      { ...args, body: "No." },
      { inputResponses: answerOf("ALLOW_ONCE"), requestState }
    );
    const denied = answerTool("send_message", args, {
      inputResponses: answerOf("DENY_ONCE"),
      requestState,
    });

    expect(changed).toMatchObject({ isError: true });
    expect(denied).toEqual(fakeGmailDenied);
    expect(writes.map(({ outcome }) => outcome)).toEqual([
      "Asked",
      "Denied",
      "Denied",
    ]);
  });

  it("asks nothing for a mail to the Owner alone and for a draft", () => {
    const { answerTool, writes } = createFakeGmailMailbox();

    answerTool("send_message", { to: [fakeGmailOwner.address], body: "Note" });
    answerTool("create_draft", { body: "Draft" });

    expect(writes.map(({ outcome }) => outcome)).toEqual([
      "Allowed",
      "Allowed",
    ]);
  });

  it("gives the answer of a test for a write", () => {
    const failure = { isError: true, content: [] };
    const { answerTool } = createFakeGmailMailbox({
      answerWrite: () => failure,
    });

    expect(answerTool("label_thread", { threadId: "t" })).toBe(failure);
  });
});
