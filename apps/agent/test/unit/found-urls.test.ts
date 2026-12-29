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
  toolName: "files",
  input: { op: "read" },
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

  it.each([
    ["a final slash and no path", "https://a.example/", "https://a.example"],
    ["no path and a final slash", "https://a.example", "https://a.example/"],
    ["the case of the scheme", "https://a.example/x", "HTTPS://a.example/x"],
    ["the case of the host", "https://a.example/x", "https://A.Example/x"],
    [
      "the default https port",
      "https://a.example/x",
      "https://a.example:443/x",
    ],
    ["the default http port", "http://a.example:80/x", "http://a.example/x"],
    [
      "no path before a query",
      "https://a.example/?b=c",
      "https://a.example?b=c",
    ],
    [
      "no path before a fragment",
      "https://a.example/#b",
      "https://a.example#b",
    ],
    [
      "a sentence end after a host",
      "https://a.example/",
      "(https://a.example).",
    ],
    [
      "a sentence end after a path",
      "https://a.example/x",
      "https://A.example/x).",
    ],
    [
      "the ASCII form of a host",
      "https://xn--w-uga1v8h.example/",
      "https://żółw.example",
    ],
  ])("is the same address in another spelling: %s", (_name, url, text) => {
    expect(foundIn(url, [text])).toBe(true);
  });

  it.each([
    ["path", "https://a.example/y", "https://a.example"],
    ["path in upper case", "https://a.example/X", "https://a.example/x"],
    ["path with a final slash", "https://a.example/x/", "https://a.example/x"],
    ["path with no final slash", "https://a.example/x", "https://a.example/x/"],
    [
      "path with a dot segment",
      "https://a.example/b/../x",
      "https://a.example/x",
    ],
    [
      "path with percent-encoding",
      "https://a.example/%78",
      "https://a.example/x",
    ],
    ["path with a backslash", "https://a.example\\x", "https://a.example/x"],
    ["path after more slashes", "https:///a.example/x", "https://a.example/x"],
    ["query string", "https://a.example/?b=c", "https://a.example"],
    ["empty query string", "https://a.example/?", "https://a.example"],
    [
      "query string in upper case",
      "https://a.example/?b=C",
      "https://a.example/?b=c",
    ],
    [
      "query string with percent-encoding",
      "https://a.example/?b=%63",
      "https://a.example/?b=c",
    ],
    ["fragment", "https://a.example/#b", "https://a.example"],
    ["user info", "https://note@a.example/", "https://a.example"],
    [
      "user info of the Owner words",
      "https://a.example/",
      "https://note@a.example",
    ],
    ["host", "https://b.example/", "https://a.example"],
    ["subdomain", "https://www.a.example/", "https://a.example"],
    ["longer host", "https://a.example.test/", "https://a.example"],
    ["port", "https://a.example:8443/", "https://a.example"],
    [
      "default port of the other scheme",
      "https://a.example:80/",
      "https://a.example",
    ],
    ["scheme", "http://a.example/", "https://a.example"],
  ])("is not a URL with another %s", (_name, url, text) => {
    expect(foundIn(url, [text])).toBe(false);
  });

  it("is matched in linear time against a long run of punctuation", () => {
    const hostile = `https://a.example/${")".repeat(200_000)}x`;

    expect(foundIn("https://a.example/y", [hostile])).toBe(false);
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
