import { describe, expect, it } from "vitest";

import { fakePageReadMessage } from "../../control/fake-page-read.ts";
import { markUntrustedContent } from "../../src/notes/note.ts";

const ownerText = "read page: https://example.com/";

const scriptResultOf = (values: unknown) =>
  JSON.stringify({ trackerIds: [], values, next: "Give these values." });

const replyTo = (toolResult: string) =>
  fakePageReadMessage(ownerText, toolResult).content;

describe("fakePageReadMessage", () => {
  it("reads the URL of the Owner text in one Script", () => {
    const [call] = fakePageReadMessage(ownerText, undefined).tool_calls ?? [];

    expect(call?.function.name).toBe("run_script");
    expect(call?.function.arguments).toContain(
      String.raw`api.call(\"read_page\", { url: \"https://example.com/\" })`
    );
  });

  it("searches first and adds a final slash to the URL of the Owner text", () => {
    const [call] =
      fakePageReadMessage(
        "read page after search: https://www.example.com",
        undefined
      ).tool_calls ?? [];
    const script = call?.function.arguments ?? "";

    expect(script).toContain(
      String.raw`api.call(\"read_page\", { url: \"https://www.example.com/\" })`
    );
    expect(script.indexOf("search_web")).toBeGreaterThan(-1);
    expect(script.indexOf("search_web")).toBeLessThan(
      script.indexOf("read_page")
    );
  });

  it("shows the Markdown of a read whose values the Worker marked as untrusted", () => {
    const values = markUntrustedContent(
      JSON.stringify({
        status: "ok",
        finalUrl: "https://example.com/",
        characterCount: 991,
        truncated: false,
        markdown: "# Example Domain",
      })
    );

    expect(replyTo(scriptResultOf(values))).toBe(
      "Page read: https://example.com/, 991 characters, truncated false.\n# Example Domain"
    );
  });

  it("shows the failure kind of a failed read", () => {
    expect(
      replyTo(scriptResultOf({ status: "failed", kind: "page_error" }))
    ).toBe("Page read failed: page_error");
  });

  it("shows a result it cannot read as it came", () => {
    expect(replyTo("Error: the Script failed")).toBe(
      "Page read failed: Error: the Script failed"
    );
  });
});
