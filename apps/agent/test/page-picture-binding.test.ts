import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { bindingPagePictures } from "../src/billy-page/binding-page-pictures.ts";
import type { PagePictureBinding } from "../src/billy-page/binding-page-pictures.ts";
import type { PageNotDrawn } from "../src/billy-page/page-not-drawn.ts";
import { PagePictures } from "../src/billy-page/page-pictures.ts";
import type { PageScreen } from "../src/billy-page/page-pictures.ts";

const picture = Uint8Array.of(0xff, 0xd8, 0xff);

const drawThrough = (
  binding: PagePictureBinding | undefined,
  request: { readonly screen?: PageScreen } = {}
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

const copyThrough = (
  form: "drawWholePage" | "print" | "readTables",
  binding: PagePictureBinding
) =>
  Effect.runPromise(
    PagePictures.pipe(
      Effect.flatMap((pictures): Effect.Effect<object, PageNotDrawn> =>
        pictures[form]({ document: "<!doctype html>", timeoutMillis: 200 })
      ),
      Effect.catchTag("PageNotDrawn", ({ reason, browserMillis }) =>
        Effect.succeed({ reason, browserMillis })
      ),
      Effect.provide(bindingPagePictures(binding))
    )
  );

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
      quickAction: (action: string, options: object) => {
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
          waitForSelector: {
            selector: 'html[data-problems][data-drawn-width="390"]',
          },
          cacheTTL: 0,
        },
      },
    ]);
    expect(requests[0]).not.toHaveProperty("options.url");
  });

  it("draws one part of the page from its top", async () => {
    const requests: unknown[] = [];

    await drawThrough(
      {
        quickAction: (_action, options) => {
          requests.push(options);
          return Promise.resolve(snapshot("[]"));
        },
      },
      { screen: { top: 844, height: 312 } }
    );

    expect(requests).toMatchObject([
      {
        screenshotOptions: {
          captureBeyondViewport: true,
          clip: { x: 0, y: 844, width: 390, height: 312 },
        },
      },
    ]);
  });

  it.each([
    { form: "print", action: "pdf", mediaType: "application/pdf", width: 688 },
    {
      form: "drawWholePage",
      action: "screenshot",
      mediaType: "image/png",
      width: 390,
    },
  ] as const)(
    "waits for the page at its own width, and gives the file of $action",
    async ({ form, action, mediaType, width }) => {
      const requests: unknown[] = [];

      const drawn = await copyThrough(form, {
        quickAction: (asked: string, options: object) => {
          requests.push({ action: asked, options });
          return Promise.resolve(
            new Response(picture, {
              headers: { "Content-Type": mediaType, "X-Browser-Ms-Used": "9" },
            })
          );
        },
      });

      expect(drawn).toEqual({ bytes: picture, browserMillis: 9 });
      expect(requests).toMatchObject([
        {
          action,
          options: {
            html: "<!doctype html>",
            viewport: { width },
            waitForSelector: {
              selector: `html[data-problems][data-drawn-width="${width}"]`,
            },
          },
        },
      ]);
    }
  );

  it("keeps no answer that is not the file", async () => {
    expect(
      await copyThrough(
        "print",
        answering(() => Response.json({ success: false }))
      )
    ).toEqual({ reason: "invalid_response", browserMillis: 0 });
  });

  it("reads the tables of the page, and not a text that looks like them", async () => {
    const content =
      '<!DOCTYPE html><html data-copy="picture" data-tables="[{&quot;name&quot;:&quot;Runs > 5&quot;,&quot;rows&quot;:[[&quot;Km&quot;],[5.5]]}]"><body data-tables="[]"></body></html>';

    expect(
      await copyThrough(
        "readTables",
        answering(() => Response.json({ success: true, result: content }))
      )
    ).toMatchObject({ tables: [{ name: "Runs > 5", rows: [["Km"], [5.5]] }] });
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
