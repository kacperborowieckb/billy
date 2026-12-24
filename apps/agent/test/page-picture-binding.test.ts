import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { bindingPagePictures } from "../src/billy-page/binding-page-pictures.ts";
import type { PagePictureBinding } from "../src/billy-page/binding-page-pictures.ts";
import { PagePictures } from "../src/billy-page/page-pictures.ts";

const picture = Uint8Array.of(0xff, 0xd8, 0xff);

const drawThrough = (
  binding: PagePictureBinding | undefined,
  request: { readonly top?: number } = {}
) =>
  Effect.runPromise(
    PagePictures.pipe(
      Effect.flatMap(({ draw }) =>
        draw({
          document: "<!doctype html>",
          timeoutMillis: 200,
          ...request,
        })
      ),
      Effect.catchTag("PageNotDrawn", ({ reason, browserMillis }) =>
        Effect.succeed({ reason, browserMillis })
      ),
      Effect.provide(bindingPagePictures(binding))
    )
  );

const answering = (response: () => Response): PagePictureBinding => ({
  quickAction: () => Promise.resolve(response()),
});

const snapshot = (problems: string, height = "1200") =>
  Response.json(
    {
      success: true,
      result: {
        content: `<!DOCTYPE html><html lang="en" data-drawn-height="${height}" data-problems="${problems}"><body></body></html>`,
        screenshot: btoa(String.fromCodePoint(...picture)),
      },
    },
    { headers: { "X-Browser-Ms-Used": "1200" } }
  );

describe("the page picture binding", () => {
  it("draws the document on a phone screen, with no address and no cache", async () => {
    const requests: unknown[] = [];

    const drawn = await drawThrough({
      quickAction: (action, options) => {
        requests.push({ action, options });
        return Promise.resolve(snapshot("[]"));
      },
    });

    expect(drawn).toEqual({
      picture,
      problems: [],
      height: 1200,
      browserMillis: 1200,
    });
    expect(requests).toMatchObject([
      {
        action: "snapshot",
        options: {
          html: "<!doctype html>",
          viewport: { width: 390, height: 844 },
          cacheTTL: 0,
        },
      },
    ]);
    expect(requests[0]).not.toHaveProperty("options.url");
  });

  it("draws one screen of the page from its top", async () => {
    const requests: unknown[] = [];

    await drawThrough(
      {
        quickAction: (_action, options) => {
          requests.push(options);
          return Promise.resolve(snapshot("[]"));
        },
      },
      { top: 844 }
    );

    expect(requests).toMatchObject([
      {
        screenshotOptions: {
          captureBeyondViewport: true,
          clip: { x: 0, y: 844, width: 390, height: 844 },
        },
      },
    ]);
  });

  it("gives the problems that the page found in its layout", async () => {
    const drawn = await drawThrough(
      answering(() =>
        snapshot(
          "[{&quot;kind&quot;:&quot;unknown_value&quot;,&quot;at&quot;:&quot;a &amp; b&quot;}]"
        )
      )
    );

    expect(drawn).toMatchObject({
      problems: [{ kind: "unknown_value", at: "a & b" }],
    });
  });

  it.each([
    {
      name: "no binding",
      binding: undefined,
      failure: { reason: "binding_unavailable", browserMillis: 0 },
    },
    {
      name: "a refused request",
      binding: answering(
        () =>
          new Response("", {
            status: 500,
            headers: { "X-Browser-Ms-Used": "300" },
          })
      ),
      failure: { reason: "request_failed", browserMillis: 300 },
    },
    {
      name: "a page that did not end its drawing",
      binding: answering(() => snapshot("")),
      failure: { reason: "invalid_response", browserMillis: 1200 },
    },
    {
      name: "a page with no height",
      binding: answering(() => snapshot("[]", "")),
      failure: { reason: "invalid_response", browserMillis: 1200 },
    },
    {
      name: "an answer that does not come",
      binding: {
        quickAction: () => Promise.withResolvers<Response>().promise,
      },
      failure: { reason: "timed_out", browserMillis: 0 },
    },
  ])("says why it drew nothing: $name", async ({ binding, failure }) => {
    expect(await drawThrough(binding)).toEqual(failure);
  });
});
