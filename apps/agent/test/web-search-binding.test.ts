import { env } from "cloudflare:test";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { markUntrustedContent } from "../src/notes/note.ts";
import { decodeTurnEnv } from "../src/personal-agent/turn-services.ts";
import { bindingWebSearch } from "../src/web-search/binding-web-search.ts";
import type { WebSearchBinding } from "../src/web-search/binding-web-search.ts";
import { searchWebOutputOf } from "../src/web-search/search-web-tool.ts";
import { webSearchSummaryOf } from "../src/web-search/web-search-summary.ts";
import { WebSearch } from "../src/web-search/web-search.ts";

const searchThrough = (
  binding: WebSearchBinding | undefined,
  { limit = 2, timeoutMillis = 1000 } = {}
) =>
  Effect.runPromise(
    WebSearch.pipe(
      Effect.flatMap((webSearch) =>
        webSearch.search({ query: "ferry", limit, timeoutMillis })
      ),
      Effect.map((results) => ({ results })),
      Effect.catchTag("WebSearchFailed", ({ reason }) =>
        Effect.succeed({ reason })
      ),
      Effect.provide(
        bindingWebSearch(binding, {
          gatewayId: "assistant",
          provider: "linkup",
        })
      )
    )
  );

const answering = (response: () => Response): WebSearchBinding => ({
  websearch: () => Promise.resolve(response()),
});

describe("the Web Search binding", () => {
  it("sends the gateway, the provider, the query, and the limit, and no key alias", async () => {
    const requests: unknown[] = [];

    await searchThrough({
      websearch: (request) => {
        requests.push(request);
        return Promise.resolve(Response.json({ items: [] }));
      },
    });

    expect(requests).toStrictEqual([
      {
        gatewayId: "assistant",
        provider: "linkup",
        query: "ferry",
        limit: 2,
      },
    ]);
  });

  it("gives at most the limit of results, with an empty text for a missing description", async () => {
    const items = [
      { url: "https://a.example", title: "A", imageUrl: "https://a.example/i" },
      { url: "https://b.example", title: "B", description: null },
      { url: "https://c.example", title: "C", description: "third" },
    ];

    expect(
      await searchThrough(answering(() => Response.json({ items })))
    ).toEqual({
      results: [
        { url: "https://a.example", title: "A", description: "" },
        { url: "https://b.example", title: "B", description: "" },
      ],
    });
  });

  it.each([
    ["no binding", undefined, "binding_unavailable"],
    ["a binding with no websearch method", {}, "binding_unavailable"],
    [
      "a call that throws",
      { websearch: () => Promise.reject(new Error("provider says secret")) },
      "request_failed",
    ],
    [
      "an error status",
      answering(() => Response.json({ error: "no credits" }, { status: 402 })),
      "http_error",
    ],
    [
      "a body that is not JSON",
      answering(() => new Response("<html>")),
      "invalid_response",
    ],
    [
      "a body of another shape",
      answering(() => Response.json({ results: [] })),
      "invalid_response",
    ],
  ] as const)("fails for %s", async (_, binding, reason) => {
    expect(await searchThrough(binding)).toEqual({ reason });
  });

  it("fails when the call takes longer than the timeout", async () => {
    expect(
      await searchThrough(
        {
          websearch: () => Promise.withResolvers<Response>().promise,
        },
        { timeoutMillis: 20 }
      )
    ).toEqual({ reason: "timed_out" });
  });
});

describe("the output of search_web", () => {
  it("marks every string of the provider, also an empty one", () => {
    const output = searchWebOutputOf("exa", [
      { url: "https://a.example", title: "A", description: "" },
    ]);

    expect(output).toStrictEqual({
      provider: "exa",
      results: [
        {
          url: markUntrustedContent("https://a.example"),
          title: markUntrustedContent("A"),
          description: markUntrustedContent(""),
        },
      ],
    });
  });
});

describe("the Approval summary of a search", () => {
  it("starts with Web search, names the provider, and quotes the query on one line", () => {
    expect(webSearchSummaryOf("ceramic", 'a "b"\nc')).toBe(
      'Web search with ceramic: "a \\"b\\"\\nc"'
    );
  });

  it("shows each character that the Owner cannot see", () => {
    const hidden = [0x20_0b, 0x20_2e, 0xa0, 0x20_28, 0xe_00_41, 0x85];
    const query = hidden
      .map((codePoint) => `a${String.fromCodePoint(codePoint)}`)
      .join("");

    expect(webSearchSummaryOf("exa", query)).toBe(
      'Web search with exa: "a\\u{200B}a\\u{202E}a\\u{A0}a\\u{2028}a\\u{E0041}a\\u{85}"'
    );
  });
});

describe("WEB_SEARCH_PROVIDER", () => {
  const configured = {
    ...env,
    AI_GATEWAY_URL: "https://gateway.example",
  };

  it.each(["ceramic", "exa", "linkup"])("accepts %s", async (provider) => {
    const config = await Effect.runPromise(
      decodeTurnEnv({
        ...configured,
        WEB_SEARCH_PROVIDER: provider,
      } as unknown as Env)
    );

    expect(config.WEB_SEARCH_PROVIDER).toBe(provider);
  });

  it.each([undefined, "", "google"])("refuses %s", async (provider) => {
    const error = await Effect.runPromise(
      Effect.flip(
        decodeTurnEnv({
          ...configured,
          WEB_SEARCH_PROVIDER: provider,
        } as unknown as Env)
      )
    );

    expect(error.names).toStrictEqual(["WEB_SEARCH_PROVIDER"]);
  });
});
