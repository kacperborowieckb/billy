import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { markUntrustedContent } from "../src/notes/note.ts";
import { bindingPageReader } from "../src/page-read/binding-page-reader.ts";
import type { PageReadBinding } from "../src/page-read/binding-page-reader.ts";
import { pageReadSummaryOf } from "../src/page-read/page-read-summary.ts";
import { PageReader } from "../src/page-read/page-reader.ts";
import {
  isEmptyPage,
  readPageOutputOf,
} from "../src/page-read/read-page-output.ts";

const pageUrl = "https://ferry.example/timetable";

const readThrough = (
  binding: PageReadBinding | undefined,
  { timeoutMillis = 1000 } = {}
) =>
  Effect.runPromise(
    PageReader.pipe(
      Effect.flatMap((reader) =>
        reader.read({
          url: pageUrl,
          timeoutMillis,
          navigationTimeoutMillis: 500,
        })
      ),
      Effect.map((page) => ({ page })),
      Effect.catchTag("PageReadFailed", ({ reason, browserMillis }) =>
        Effect.succeed({ reason, browserMillis })
      ),
      Effect.provide(bindingPageReader(binding))
    )
  );

const answering = (response: () => Response): PageReadBinding => ({
  quickAction: () => Promise.resolve(response()),
});

const markdownAnswer = (
  markdown: string,
  meta: {
    readonly status: number;
    readonly title?: string;
    readonly finalUrl?: string;
  },
  browserMillis = "2500"
) =>
  answering(() =>
    Response.json(
      { success: true, result: markdown, meta },
      { headers: { "X-Browser-Ms-Used": browserMillis } }
    )
  );

describe("the page read binding", () => {
  it("asks Browser Run for the Markdown of the URL, with a navigation timeout and no other source", async () => {
    const requests: unknown[] = [];

    await readThrough({
      quickAction: (action, options) => {
        requests.push({ action, options });
        return Promise.resolve(
          Response.json({ success: true, result: "# A", meta: { status: 200 } })
        );
      },
    });

    expect(requests).toStrictEqual([
      {
        action: "markdown",
        options: {
          url: pageUrl,
          gotoOptions: { timeout: 500, waitUntil: "networkidle2" },
          bestAttempt: true,
        },
      },
    ]);
  });

  it("gives the Markdown, the final URL after redirects, and the browser time", async () => {
    expect(
      await readThrough(
        markdownAnswer("# Timetable\n\nFirst ferry at 9.", {
          status: 200,
          title: "Timetable",
          finalUrl: "https://www.ferry.example/timetable",
        })
      )
    ).toEqual({
      page: {
        markdown: "# Timetable\n\nFirst ferry at 9.",
        finalUrl: "https://www.ferry.example/timetable",
        browserMillis: 2500,
      },
    });
  });

  it("keeps the requested URL when Browser Run gives no final URL, and no browser time without the header", async () => {
    expect(
      await readThrough(
        answering(() =>
          Response.json({ success: true, result: "# A", meta: { status: 200 } })
        )
      )
    ).toEqual({ page: { markdown: "# A", finalUrl: pageUrl } });
  });

  it.each([
    ["HTTP 403 of the page", { status: 403 }, "blocked"],
    ["a bot challenge", { status: 200, title: "Just a moment..." }, "blocked"],
    ["HTTP 429 of the page", { status: 429 }, "rate_limited"],
    [
      "HTTP 429 of a check screen",
      { status: 429, title: "Access denied" },
      "blocked",
    ],
    ["HTTP 404 of the page", { status: 404 }, "page_error"],
    ["HTTP 503 of the page", { status: 503 }, "page_error"],
  ] as const)(
    "fails a read with %s as %s, with its browser time",
    async (_name, meta, reason) => {
      expect(await readThrough(markdownAnswer("Denied", meta))).toEqual({
        reason,
        browserMillis: 2500,
      });
    }
  );

  const checkSentence = "Please wait while your request is being verified...";
  const visitCheck = `# One moment, please...\n\n${checkSentence}`;

  it.each([
    ["One moment, please...", visitCheck],
    ["shop.example", checkSentence],
    ["Access Denied", "You do not have permission."],
    [
      "shop.example",
      "shop.example\n\nWelcome\n\nVerify you are human by completing the action below.",
    ],
    ["shop.example", "![Shop](logo.png)\n\nOne moment, please. Loading"],
    ["Shop | Access denied", "Contact the shop."],
    ["Error", "Sorry, access denied."],
    ["shop.example", "HTTP 403 Access denied"],
    ["Attention Required! | Cloudflare", "Sorry, you have been blocked"],
    ["shop.example", "Sorry, you have been blocked"],
  ])(
    "gives blocked for a check screen with status 200 and the title %s",
    async (title, markdown) => {
      expect(
        await readThrough(markdownAnswer(markdown, { status: 200, title }))
      ).toEqual({ reason: "blocked", browserMillis: 2500 });
    }
  );

  it("knows a check screen behind long link targets, images, and front matter", async () => {
    const long = "a".repeat(2000);
    const markdown = `---\ntitle: x\nimage: ${long}\n---\n![logo](data:${long})\n\n${visitCheck}\n\n[Help](https://shop.example/${long})`;

    expect(
      await readThrough(markdownAnswer(markdown, { status: 200 }))
    ).toEqual({ reason: "blocked", browserMillis: 2500 });
  });

  it.each([
    [
      "a long page with the same words",
      `${visitCheck}\n\n${"Text of the page. ".repeat(100)}`,
    ],
    ["a short normal page", "# Ferry\n\nFirst ferry at 9."],
    [
      "a short page that only mentions the words",
      "# Help\n\nIf you see “Access denied” or “Just a moment...”, call us. One moment, please, and we answer.",
    ],
    [
      "a contact page with a captcha field",
      "# Contact\n\nPhone: 555 0100\n\nEnter the captcha to continue\n\nVerify that you are human",
    ],
    [
      "a status page",
      "# Status\n\nThe service was slow because of unusual traffic on Monday. It works again.",
    ],
    [
      "a help page about a block",
      "# Help\n\nYou have been blocked means that your account is closed.",
    ],
    ["a help page about an error", "# Access denied errors\n\nCall us."],
  ])("reads %s", async (_name, markdown) => {
    expect(
      await readThrough(
        markdownAnswer(markdown, { status: 200, title: "Ferry" })
      )
    ).toEqual({
      page: { markdown, finalUrl: pageUrl, browserMillis: 2500 },
    });
  });

  it.each([
    {
      name: "no binding",
      binding: undefined,
      reason: "binding_unavailable",
      browserMillis: undefined,
    },
    {
      name: "a call that throws",
      binding: { quickAction: () => Promise.reject(new Error("down")) },
      reason: "request_failed",
      browserMillis: undefined,
    },
    {
      name: "an error of Browser Run",
      binding: answering(() =>
        Response.json(
          { success: false, errors: [{ message: "failed" }] },
          { status: 422, headers: { "X-Browser-Ms-Used": "900" } }
        )
      ),
      reason: "request_failed",
      browserMillis: 900,
    },
    {
      name: "the rate limit of Browser Run",
      binding: answering(() =>
        Response.json({ success: false }, { status: 429 })
      ),
      reason: "rate_limited",
      browserMillis: undefined,
    },
    {
      name: "an answer that is not the Markdown shape",
      binding: answering(() => Response.json({ success: true, result: 7 })),
      reason: "invalid_response",
      browserMillis: undefined,
    },
  ] as const)(
    "fails a read with $name as $reason",
    async ({ binding, reason, browserMillis }) => {
      expect(await readThrough(binding)).toEqual({ reason, browserMillis });
    }
  );

  it("fails a read that Browser Run does not answer in time, with no browser time", async () => {
    expect(
      await readThrough(
        { quickAction: () => Promise.withResolvers<Response>().promise },
        { timeoutMillis: 20 }
      )
    ).toEqual({ reason: "timed_out", browserMillis: undefined });
  });
});

describe("the output of a page read", () => {
  it("marks every string, cuts the Markdown at the cap, and says that it is truncated", () => {
    const page = {
      markdown: "a".repeat(30),
      finalUrl: "https://ferry.example/t",
    };

    expect(readPageOutputOf(page, { maxCharacters: 20 })).toEqual({
      url: markUntrustedContent("https://ferry.example/t"),
      markdown: markUntrustedContent("a".repeat(20)),
      truncated: true,
      characterCount: 30,
    });
    expect(readPageOutputOf(page, { maxCharacters: 30 })).toMatchObject({
      truncated: false,
    });
  });

  it("calls a page with only white space empty", () => {
    expect(isEmptyPage({ markdown: " \n\t " })).toBe(true);
    expect(isEmptyPage({ markdown: "# A" })).toBe(false);
  });

  it("writes the Approval line with the host and each hidden character as its code point", () => {
    expect(pageReadSummaryOf("https://Ferry.Example/a​b")).toBe(
      String.raw`Read ferry.example: https://Ferry.Example/a\u{200B}b`
    );
  });
});
