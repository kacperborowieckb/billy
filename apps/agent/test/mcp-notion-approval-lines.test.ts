import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import {
  answerNotionTool,
  fakeNotionPageIds,
} from "../control/mcp-flow/fake-notion.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { fakeMcpServer, fakeModel, fakeTelegram, resetFakes } from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  askForCall,
  mcpCallOf,
} from "./mcp-approval-flow.ts";

const { readingList, tripPlan } = fakeNotionPageIds;
const restoreTime = "2026-11-01T10:00:00Z";

const deletePages = (pageIds: readonly string[]) =>
  mcpCallOf(notionCatalogEntry.catalogId, "notion-delete-pages", {
    page_ids: pageIds,
  });

const restore = mcpCallOf(
  notionCatalogEntry.catalogId,
  "notion-restore-version",
  { page: tripPlan, time: restoreTime }
);

const restoreLine = `Notion: restore "${tripPlan}" to its version of "${restoreTime}"`;

const restoreNote =
  "The restore undoes every edit after that time, also the edits of other people, and removes later comments. This line shows no comments and no changes inside inline databases.";

const titled = (title: string) => textResult(JSON.stringify({ title }));

const answerEveryFetchWith = (answer: ReturnType<typeof textResult>) => {
  fakeMcpServer.answerWith((name) =>
    name === "notion-fetch" ? answer : undefined
  );
};

const shownLine = () => fakeTelegram.sent.at(-1)?.body.text;

const waitingLine = (line: string) => `This waits for your Approval:\n${line}`;

const readCalls = () => fakeMcpServer.calls.map((call) => call.tool);

const everyPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.map((call) => call.prompt));

const storedColumns = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => {
    const tables = state.storage.sql
      .exec<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'"
      )
      .toArray();
    return tables.flatMap(({ name }) =>
      state.storage.sql
        .exec(`SELECT * FROM "${name}"`)
        .toArray()
        .flatMap((row) =>
          Object.entries(row).map(([column, value]) => ({
            column: `${name}.${column}`,
            value: String(value),
          }))
        )
    );
  });

const columnsHolding = async (ownerId: string, text: string) => {
  const columns = await storedColumns(ownerId);
  return [
    ...new Set(
      columns
        .filter(({ value }) => value.includes(text))
        .map(({ column }) => column)
    ),
  ].toSorted();
};

const answerChangesWith = (changes: readonly unknown[]) => {
  fakeMcpServer.answerWith((name) =>
    name === "notion-get-version-changes"
      ? textResult(JSON.stringify({ changes }))
      : undefined
  );
};

beforeEach(() => {
  resetFakes();
  fakeMcpServer.useTools(fakeNotionTools);
  fakeMcpServer.answerWith(answerNotionTool);
});

describe("The Approval line of a Notion delete", { timeout: 40_000 }, () => {
  it("names each page with the title that code read before the Approval", async () => {
    const { approval } = await askForCall(
      9700,
      deletePages([readingList, tripPlan])
    );

    expect(shownLine()).toBe(
      waitingLine(
        'Notion: move to Trash the pages "Reading list", "Trip plan" (titles from Notion)'
      )
    );
    expect(approval.summary).toBe(
      `Notion: move to Trash: "${readingList}" and 1 more`
    );
    expect(fakeMcpServer.calls).toEqual([
      { tool: "notion-fetch", arguments: { id: readingList } },
      { tool: "notion-fetch", arguments: { id: tripPlan } },
    ]);
  });

  it("shows the id and says so when the read fails, and still asks", async () => {
    const { ownerId } = await askForCall(
      100_128,
      deletePages(["unknown-page"])
    );

    expect(shownLine()).toBe(
      waitingLine(
        'Notion: move to Trash the page with the id "unknown-page" (code could not read the title)'
      )
    );
    expect(await approvalsOf(ownerId)).toHaveLength(1);
  });

  it("marks only the titles that code read as text from Notion", async () => {
    await askForCall(
      100_129,
      deletePages([readingList, "unknown-a", "unknown-b"])
    );

    expect(shownLine()).toBe(
      waitingLine(
        'Notion: move to Trash the page "Reading list" (title from Notion), and the pages with the ids "unknown-a", "unknown-b" (code could not read the titles)'
      )
    );
  });

  it.each([
    { userId: 100_133, name: "absent", answer: textResult("{}") },
    { userId: 100_134, name: "not JSON", answer: textResult("Trip plan") },
    {
      userId: 100_135,
      name: "in an error result",
      answer: textResult(JSON.stringify({ title: "Trip plan" }), true),
    },
  ])(
    "says that code could not read a title that is $name",
    async ({ userId, answer }) => {
      answerEveryFetchWith(answer);

      await askForCall(userId, deletePages([tripPlan]));

      expect(shownLine()).toBe(
        waitingLine(
          `Notion: move to Trash the page with the id "${tripPlan}" (code could not read the title)`
        )
      );
    }
  );

  it("reads at most 20 titles and counts the other pages", async () => {
    answerEveryFetchWith(titled("Page"));
    const pageIds = Array.from({ length: 23 }, (_, index) => `page-${index}`);

    await askForCall(100_136, deletePages(pageIds));

    expect(readCalls()).toHaveLength(20);
    expect(shownLine()).toContain("(titles from Notion), and 3 more");
  });

  it("fits 20 long titles in one Approval line", async () => {
    answerEveryFetchWith(titled("\u{1F9AB}".repeat(500)));
    const pageIds = Array.from({ length: 23 }, (_, index) => `page-${index}`);

    await askForCall(170_003, deletePages(pageIds));

    expect(shownLine()?.length).toBeLessThanOrEqual(
      waitingLine("").length + 3500
    );
    expect(shownLine()).toContain("(titles from Notion), and 3 more");
  });
});

describe(
  "The Approval line of a Notion version restore",
  { timeout: 40_000 },
  () => {
    it("lists what the restore undoes, from the changes since the restore time", async () => {
      const { approval } = await askForCall(170_004, restore);

      expect(shownLine()).toBe(
        waitingLine(
          `${restoreLine}. It undoes (changes from Notion): changed "Lisbon in May" to "Lisbon in June" by "Ana Nowak"; added "Book the hotel" by "Jan Kowalski". ${restoreNote}`
        )
      );
      expect(approval.summary).toBe(restoreLine);
      expect(fakeMcpServer.calls).toEqual([
        {
          tool: "notion-get-version-changes",
          arguments: { page: tripPlan, start_time: restoreTime },
        },
      ]);
      expect(everyPrompt()).not.toContain("Book the hotel");
    });

    it("cuts a long list with the count of the other changes", async () => {
      answerChangesWith(
        Array.from({ length: 11 }, (_, index) => ({
          after: `line ${index}`,
        }))
      );

      await askForCall(170_005, restore);

      expect(shownLine()).toContain('added "line 7"; and 3 more. ');
      expect(shownLine()).not.toContain("line 8");
    });

    it("shows fewer changes when long text from Notion does not fit one Approval line, and still asks", async () => {
      const wide = "\u{1F9AB}".repeat(60);
      answerChangesWith(
        Array.from({ length: 11 }, () => ({
          before: wide,
          after: wide,
          contributors: [wide, wide],
        }))
      );

      const { ownerId } = await askForCall(9726, restore);

      const line = shownLine() ?? "";
      const shownCount = line.split('changed "').length - 1;
      expect(line.length).toBeLessThanOrEqual(waitingLine("").length + 3500);
      expect(shownCount).toBeGreaterThan(0);
      expect(shownCount).toBeLessThan(8);
      expect(line).toContain(`; and ${11 - shownCount} more. ${restoreNote}`);
      expect(await approvalsOf(ownerId)).toHaveLength(1);
    });

    it.each([
      {
        userId: 160_020,
        name: "the read fails",
        answer: textResult("No access", true),
      },
      {
        userId: 160_021,
        name: "code does not know the reply",
        answer: textResult("<changes><change/></changes>"),
      },
      {
        userId: 9725,
        name: "the reply is too deeply nested to read",
        answer: textResult(
          `{"changes":[{"after":${"[".repeat(200_000)}${"]".repeat(200_000)}}]}`
        ),
      },
    ])(
      "says that code could not read the changes when $name, and still asks",
      async ({ userId, answer }) => {
        fakeMcpServer.answerWith(() => answer);

        await askForCall(userId, restore);

        expect(shownLine()).toBe(
          waitingLine(
            `${restoreLine} (code could not read the changes). ${restoreNote}`
          )
        );
      }
    );
  }
);

const updatePage = (args: Readonly<Record<string, unknown>>) =>
  mcpCallOf(notionCatalogEntry.catalogId, "notion-update-page", args);

const replaceReadingList = updatePage({
  page_id: readingList,
  command: "replace_content",
  new_str: `Buy milk\n\nand ${"bread ".repeat(20)}`,
});

const readingListTitle = "Reading list";

const replaceLineEnd = `"replace_content", text "Buy milk and ${"bread ".repeat(7)}bread..."`;

describe("The Approval line of a Notion page edit", { timeout: 40_000 }, () => {
  it("names the page with the title that code read, and cuts the new text to one line", async () => {
    const { ownerId, approval } = await askForCall(170_010, replaceReadingList);

    expect(shownLine()).toBe(
      waitingLine(
        `Notion: update page "${readingListTitle}": ${replaceLineEnd} (name from Notion)`
      )
    );
    expect(approval.summary).toBe(
      `Notion: update page "${readingList}": ${replaceLineEnd}`
    );
    expect(fakeMcpServer.calls).toEqual([
      { tool: "notion-fetch", arguments: { id: readingList } },
    ]);
    expect(everyPrompt()).not.toContain(readingListTitle);
    expect(await columnsHolding(ownerId, readingListTitle)).toEqual([
      "display_transcript_items.text",
      "pending_approvals.owner_summary",
    ]);
  });

  it("shows the page id and says so when the read fails, and still asks", async () => {
    const { ownerId } = await askForCall(
      170_011,
      updatePage({
        page_id: "unknown-page",
        command: "replace_content",
        new_str: "Only milk",
      })
    );

    expect(shownLine()).toBe(
      waitingLine(
        'Notion: update page "unknown-page": "replace_content", text "Only milk" (code could not read the page name)'
      )
    );
    expect(await approvalsOf(ownerId)).toHaveLength(1);
  });
});
