import { describe, expect, it } from "vitest";

import { gmailCatalogEntry } from "../../control/mcp-flow/gmail-profile-entry.ts";
import { mcpCatalogProblems } from "../../src/mcp/mcp-catalog.ts";
import { mcpListRestoresOf } from "../../src/mcp/mcp-list-change.ts";

const labelThread = gmailCatalogEntry.tools.find(
  ({ name }) => name === "label_thread"
);

const problemsWith = (change: Readonly<Record<string, unknown>>) =>
  mcpCatalogProblems([
    {
      ...gmailCatalogEntry,
      tools: gmailCatalogEntry.tools.map((tool) =>
        tool.name === "label_thread" ? { ...tool, ...change } : tool
      ),
    },
  ]);

const inverseWith = (change: Readonly<Record<string, unknown>>) => ({
  inverse: { ...labelThread?.inverse, ...change },
});

const { listChange: _listChange, ...inverseWithNoListChange } =
  labelThread?.inverse ?? {};

const misfit = "gmail declares an inverse for label_thread that does not fit: ";

describe("the restores of a list change", () => {
  const change = { adds: "add", removes: "remove", oneAtATimePrefix: "TAB_" };

  it("put back only what the change took away, and take away only what it added", () => {
    expect(
      mcpListRestoresOf(change, { add: ["a", "b"], remove: ["c", "d"] }, [
        { id: "one", items: ["a", "c"] },
        { id: "two", items: ["a", "b"] },
        { id: "three", items: [] },
      ])
    ).toEqual([
      { id: "one", putBack: ["c"], takeAway: ["b"] },
      { id: "three", putBack: [], takeAway: ["a", "b"] },
    ]);
  });

  it("put back the item that a one-at-a-time item displaced", () => {
    expect(
      mcpListRestoresOf(change, { add: ["TAB_new"] }, [
        { id: "one", items: ["TAB_old", "a"] },
        { id: "two", items: ["TAB_new"] },
      ])
    ).toEqual([{ id: "one", putBack: ["TAB_old"], takeAway: ["TAB_new"] }]);
  });

  it.each([
    ["no earlier lists", { add: ["a"] }, undefined],
    ["an item that is added and removed", { add: ["a"], remove: ["a"] }, []],
    ["an argument that is not a list of texts", { add: "a" }, []],
  ])("do not exist for %s", (_case, args, earlier) => {
    expect(mcpListRestoresOf(change, args, earlier)).toBeUndefined();
  });
});

describe("the catalog checks of a list change", () => {
  it("accept the Gmail profile", () => {
    expect(mcpCatalogProblems([gmailCatalogEntry])).toEqual([]);
  });

  it.each([
    [
      "list sources with no list change",
      { inverse: inverseWithNoListChange },
      [
        `${misfit}the argument messageId takes a list, but no list change is declared`,
        `${misfit}the argument addLabelIds takes a list, but no list change is declared`,
        `${misfit}the argument removeLabelIds takes a list, but no list change is declared`,
        `${misfit}its earlier read gives lists, but no list change is declared`,
      ],
    ],
    [
      "a list change of an argument that the call does not have",
      inverseWith({ listChange: { adds: "labels" } }),
      [`${misfit}the call has no list argument labels`],
    ],
    [
      "a list source for an argument that the inverse tool needs",
      inverseWith({
        tool: "label_message",
        arguments: {
          messageId: { _tag: "ListId" },
          labelIds: { _tag: "ItemsToPutBack" },
        },
      }),
      [
        `${misfit}the inverse tool needs the argument labelIds, which the mapping does not always give`,
      ],
    ],
    [
      "a list change that names no argument",
      inverseWith({ listChange: {} }),
      [`${misfit}its list change names no argument of the call`],
    ],
    [
      "a fixed argument that the read does not accept",
      inverseWith({
        earlierRead: {
          ...labelThread?.inverse?.earlierRead,
          fixedArguments: { messageFormat: "LABELS_ONLY" },
        },
      }),
      [
        `${misfit}its earlier read does not accept the fixed argument messageFormat`,
      ],
    ],
    [
      "blocked items of an argument that the call does not have",
      { blockedItems: { arguments: ["labels"], items: ["TRASH"] } },
      [
        "gmail declares blocked items for label_thread that do not fit: the call has no argument labels",
      ],
    ],
  ])("refuse %s", (_case, change, problems) => {
    expect(problemsWith(change)).toEqual(problems);
  });
});
