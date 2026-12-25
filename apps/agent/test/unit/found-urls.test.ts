import { describe, expect, it } from "vitest";

import {
  foundUrlsOfResults,
  isFoundAmong,
  urlsInText,
} from "../../src/approval/found-urls.ts";
import { markUntrustedContent } from "../../src/notes/note.ts";

const ownerWords =
  "what does (https://ferry.example/timetable?day=mon). say? also https://en.wikipedia.org/wiki/Hel_(town)";

const searchResult = {
  toolCallId: "call-1",
  toolName: "search_web",
  input: { query: "ferry" },
  output: {
    provider: "exa",
    results: [
      {
        url: markUntrustedContent("https://found.example/1"),
        title: markUntrustedContent("Found"),
        description: markUntrustedContent("See https://cited.example/a."),
      },
    ],
  },
};

const pageResult = {
  toolCallId: "call-2",
  toolName: "read_page",
  input: { url: "https://found.example/1" },
  output: {
    url: markUntrustedContent("https://found.example/1"),
    markdown: markUntrustedContent(
      "Next: [the list](https://linked.example/next) and **https://bold.example/x**"
    ),
    truncated: false,
    characterCount: 70,
  },
};

const mcpResult = {
  toolCallId: "call-3",
  toolName: "call_mcp_tool",
  input: {},
  output: markUntrustedContent("https://mail.example/from-a-mail"),
};

const fileOf = (output: object) => ({
  toolCallId: "call-4",
  toolName: "read_file",
  input: {},
  output: {
    madeByJob: true,
    text: markUntrustedContent("https://text.example/x"),
    ...output,
  },
});

const foundIn = (url: string, texts: readonly string[]) =>
  isFoundAmong(url, texts.flatMap(urlsInText));

describe("a found URL", () => {
  it("is a whole URL of the Owner words, also with its closing punctuation removed", () => {
    expect(
      foundIn("https://ferry.example/timetable?day=mon", [ownerWords])
    ).toBe(true);
    expect(
      foundIn("https://en.wikipedia.org/wiki/Hel_(town)", [ownerWords])
    ).toBe(true);
  });

  it("is not a URL that the model changed by one character", () => {
    expect(
      foundIn("https://ferry.example/timetable?day=mod", [ownerWords])
    ).toBe(false);
    expect(
      foundIn("https://ferry.examp1e/timetable?day=mon", [ownerWords])
    ).toBe(false);
  });

  it("is not a URL with an added query string or path", () => {
    expect(
      foundIn("https://ferry.example/timetable?day=mon&note=locker-4417", [
        ownerWords,
      ])
    ).toBe(false);
    expect(
      foundIn("https://ferry.example/timetable?day=mon/4417", [ownerWords])
    ).toBe(false);
  });

  it("is not a shorter part of a found URL", () => {
    expect(foundIn("https://ferry.example/timetable", [ownerWords])).toBe(
      false
    );
    expect(foundIn("https://ferry.example/", [ownerWords])).toBe(false);
  });

  it("comes from search_web and read_page results, and not from other tools", () => {
    const found = foundUrlsOfResults([searchResult, pageResult, mcpResult]);

    for (const url of [
      "https://found.example/1",
      "https://cited.example/a",
      "https://linked.example/next",
      "https://bold.example/x",
    ]) {
      expect(isFoundAmong(url, found), url).toBe(true);
    }
    expect(isFoundAmong("https://mail.example/from-a-mail", found)).toBe(false);
  });

  it("comes from the links of the File of a web job, and not from the text of a File", () => {
    const found = foundUrlsOfResults([
      fileOf({
        webJob: {
          sources: ["web-search"],
          links: markUntrustedContent("https://found.example/1"),
        },
      }),
      fileOf({}),
    ]);

    expect(found).toEqual(["https://found.example/1"]);
  });

  it("is never found in a tool input", () => {
    const found = foundUrlsOfResults([
      { ...searchResult, input: { query: "https://input.example/x" } },
    ]);

    expect(isFoundAmong("https://input.example/x", found)).toBe(false);
  });
});
