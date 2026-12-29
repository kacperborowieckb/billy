import { describe, expect, it } from "vitest";

import { fakeGmailTools } from "../control/mcp-flow/fake-gmail.ts";
import { gmailCatalogEntry } from "../control/mcp-flow/gmail-profile-entry.ts";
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

const namesOf = (kind: string) =>
  copies
    .filter(
      (tool) => mcpToolKindOf(gmailCatalogEntry, { tool, args: {} }) === kind
    )
    .map(({ name }) => name)
    .toSorted();

describe("the Gmail profile", () => {
  it("opens the reads, the label changes, the drafts, the mail tools, and the trash, and blocks every other tool", () => {
    expect(namesOf("read")).toEqual(readNames);
    expect(namesOf("write")).toEqual([
      "create_draft",
      "label_message",
      "label_thread",
      "unlabel_message",
      "unlabel_thread",
      "update_draft",
      "update_message_labels",
    ]);
    expect(namesOf("destructive")).toEqual([
      "forward",
      "reply",
      "send_message",
      "trash_message",
      "trash_thread",
    ]);
  });
});
