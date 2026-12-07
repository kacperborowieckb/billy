import { describe, expect, it } from "vitest";

describe("Test runtime", () => {
  it("refuses outbound network requests", async () => {
    const response = await fetch("https://example.com/");

    expect(response.status).toBe(503);
    expect(await response.text()).toBe(
      "Network is off in tests: https://example.com/"
    );
  });
});
