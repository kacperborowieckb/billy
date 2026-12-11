import { Option } from "effect";
import { describe, expect, it } from "vitest";

import { editedApprovalBlockOf } from "../../src/channels/telegram/approval-keyboard.ts";
import { shownMcpChangesIn } from "../../src/mcp/mcp-change-summary.ts";
import { quotedServiceText } from "../../src/mcp/mcp-line-text.ts";
import { undoApprovalSummaryOf } from "../../src/receipt/reversed-change.ts";

const shownChanges = (result: unknown) =>
  Option.getOrUndefined(
    shownMcpChangesIn(JSON.stringify(result)).pipe(
      Option.map((changes) => changes.join("; "))
    )
  );

describe("Text from a service in an Approval line", () => {
  it.each([
    { text: "a\r\n\tb\u2028c\u0085d", shown: '"a b c d"' },
    { text: "pay\u00ADpal\uFEFF\u{E0001}\u0000", shown: '"paypal"' },
    { text: "one \u2066two\u2069 \uE000three", shown: '"one two three"' },
    {
      text: '\u00ABa\u00BB \u201Eb" \uFF02c\uFF02 \u2033d\u2033 e\\',
      shown: "\"'a' 'b' 'c' 'd' e'\"",
    },
    { text: "\u{1F9AB}".repeat(5), shown: `"${"\u{1F9AB}".repeat(3)}..."` },
  ])("shows $shown", ({ text, shown }) => {
    expect(quotedServiceText(text, shown.endsWith('..."') ? 3 : 60)).toBe(
      shown
    );
  });

  it("shows nothing for text with no visible character", () => {
    expect(quotedServiceText("\u200B\u2800\u115F \n", 60)).toBeUndefined();
  });
});

describe("The Approval line of an undone service change", () => {
  it("shows dotted tool names as words, so a chat makes no link of them", () => {
    expect(
      undoApprovalSummaryOf({
        _tag: "ReverseServiceChange",
        catalogId: "test_server",
        changedBy: "admin.pages.create",
        tool: "admin.pages.delete",
        arguments: {},
      })
    ).toBe(
      "Undo: test server: admin pages delete, to reverse admin pages create"
    );
  });
});

describe("The changes of a Notion version read", () => {
  it("counts each entry of a change list, also one that code cannot show", () => {
    expect(
      shownChanges({
        results: [
          { before: "Milk", after: null },
          { renamed: "Bread" },
          { before: { id: "block-1" }, after: { id: "block-1" } },
        ],
      })
    ).toBe(
      'removed "Milk"; a change that code cannot show; a change that code cannot show'
    );
  });

  it("takes the text of a structured value and not its ids and times", () => {
    expect(
      shownChanges({
        blocks: {
          changes: [
            {
              before: {
                id: "block-1",
                type: "paragraph",
                text: "Old",
                last_edit_time: "2026-11-01T10:00:00Z",
              },
              after: { rich_text: [{ plain_text: "New" }], count: 2 },
              contributors: ["Ana", "Jan", "Ola", "Max"],
            },
          ],
        },
      })
    ).toBe('changed "Old" to "New 2" by "Ana", "Jan" and 2 more');
  });

  it("lists the changes of every list", () => {
    expect(
      shownChanges({ blocks: [{ after: "One" }], rows: [{ before: "Two" }] })
    ).toBe('added "One"; removed "Two"');
  });

  it.each([
    { name: "no list", result: { before: "x", after: "y" } },
    { name: "no entry with before or after", result: { changes: [{ a: 1 }] } },
    { name: "no entry with text", result: { changes: [{ after: {} }] } },
  ])("reads nothing from a reply with $name", ({ result }) => {
    expect(shownChanges(result)).toBeUndefined();
  });
});

describe("A shortened line of an answered Approval", () => {
  it("holds no text from a service", () => {
    const block = editedApprovalBlockOf(
      [
        {
          pendingApprovalId: "abcdefghijkl",
          channelMessageId: "1",
          summary: `Notion: move to Trash the page "${"x".repeat(200)}" (title from Notion)`,
          codeSummary: 'Notion: move to Trash: "page-1"',
          status: "Approved, done",
        },
      ],
      "1",
      120
    );

    expect(block.text).toBe(
      'This waits for your Approval:\nNotion: move to Trash: "page-1"\nApproved, done'
    );
  });
});
