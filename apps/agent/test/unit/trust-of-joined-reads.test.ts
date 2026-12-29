import { describe, expect, it } from "vitest";

import { foundUrlsOfResults } from "../../src/approval/found-urls.ts";
import {
  knowsPrivateTextAfter,
  mayHoldPrivateTextOf,
} from "../../src/approval/private-text.ts";
import {
  ownAccountsOfResults,
  sourceConnectionsOfResults,
} from "../../src/approval/source-connections.ts";
import { markUntrustedFileText } from "../../src/file/file-text.ts";
import { fileOps, filesToolName } from "../../src/file/file-tool-names.ts";
import { markUntrustedContent } from "../../src/notes/note.ts";
import {
  workLogOps,
  workLogToolName,
} from "../../src/work-log/work-log-tool-names.ts";

const outsideText = markUntrustedContent("Text from outside.");
const link = "https://flats.test/list";

const ownerFile = { text: markUntrustedFileText("Text of a File.") };
const jobFile = { madeByJob: true, text: outsideText };
const webJobFile = {
  ...jobFile,
  webJob: { sources: ["web-search"], links: link },
};
const pageOf = (trust: {
  readonly mayHoldPrivateText: boolean;
  readonly knowsPrivateText: boolean;
}) => ({
  entries: outsideText,
  sourceConnections: ["gmail"],
  ownAccountsRead: ["gmail"],
  ...trust,
});
const publicPage = pageOf({
  mayHoldPrivateText: false,
  knowsPrivateText: false,
});
const privatePage = pageOf({
  mayHoldPrivateText: true,
  knowsPrivateText: true,
});

interface Marks {
  readonly mayHold: boolean;
  readonly knows: boolean;
  readonly sources?: readonly string[];
  readonly accounts?: readonly string[];
  readonly links?: readonly string[];
}

interface Row {
  readonly tool: string;
  readonly op: string;
  readonly output: object;
  readonly marks: Marks;
}

const gmailMarks = { sources: ["gmail"], accounts: ["gmail"] };

const rows: readonly Row[] = [
  {
    tool: filesToolName,
    op: "find",
    output: { files: [outsideText] },
    marks: { mayHold: true, knows: true },
  },
  {
    tool: filesToolName,
    op: "read",
    output: ownerFile,
    marks: { mayHold: false, knows: true },
  },
  {
    tool: filesToolName,
    op: "read",
    output: jobFile,
    marks: { mayHold: true, knows: true },
  },
  {
    tool: filesToolName,
    op: "read",
    output: webJobFile,
    marks: {
      mayHold: false,
      knows: true,
      sources: ["web-search"],
      links: [link],
    },
  },
  {
    tool: filesToolName,
    op: "read_pages",
    output: ownerFile,
    marks: { mayHold: false, knows: true },
  },
  {
    tool: filesToolName,
    op: "read_pages",
    output: jobFile,
    marks: { mayHold: true, knows: true },
  },
  {
    tool: filesToolName,
    op: "save",
    output: { fileId: "a", name: "b" },
    marks: { mayHold: false, knows: false },
  },
  {
    tool: workLogToolName,
    op: "list",
    output: publicPage,
    marks: { mayHold: false, knows: true, ...gmailMarks },
  },
  {
    tool: workLogToolName,
    op: "list",
    output: privatePage,
    marks: { mayHold: true, knows: true, ...gmailMarks },
  },
  {
    tool: workLogToolName,
    op: "correct",
    output: { corrected: "a" },
    marks: { mayHold: false, knows: true },
  },
  {
    tool: workLogToolName,
    op: "delete",
    output: { deleted: ["a"] },
    marks: { mayHold: false, knows: true },
  },
  {
    tool: workLogToolName,
    op: "read",
    output: publicPage,
    marks: { mayHold: false, knows: false, ...gmailMarks },
  },
  {
    tool: workLogToolName,
    op: "read",
    output: privatePage,
    marks: { mayHold: true, knows: true, ...gmailMarks },
  },
  {
    tool: workLogToolName,
    op: "add",
    output: { logged: [{ entryId: "a", finding: "new" }] },
    marks: { mayHold: false, knows: false },
  },
];

const opsOf = (name: string) =>
  new Set(rows.flatMap(({ tool, op }) => (tool === name ? [op] : [])));

describe("The trust marks of files and work_log", () => {
  it("have a row for each Operation", () => {
    expect(opsOf(filesToolName)).toEqual(new Set(fileOps));
    expect(opsOf(workLogToolName)).toEqual(new Set(workLogOps));
  });

  it.each(rows)(
    "are for $tool with op $op the marks of its old tool, for $output",
    ({ tool, op, output, marks }) => {
      const result = {
        toolCallId: "call-1",
        toolName: tool,
        input: { op },
        output,
      };

      expect(mayHoldPrivateTextOf(result)).toBe(marks.mayHold);
      expect(knowsPrivateTextAfter(result)).toBe(marks.knows);
      expect(sourceConnectionsOfResults([result])).toEqual(marks.sources ?? []);
      expect(ownAccountsOfResults([result])).toEqual(marks.accounts ?? []);
      expect(foundUrlsOfResults([result])).toEqual(marks.links ?? []);
    }
  );
});
