import { describe, expect, it } from "vitest";

import { defaultPrimaryChannelAmong } from "../../src/channels/channel-name.ts";

describe("the default Primary Channel", () => {
  it("is Telegram when the Owner has a Telegram conversation", () => {
    expect(defaultPrimaryChannelAmong(new Set(["telegram"]))).toBe("telegram");
    expect(defaultPrimaryChannelAmong(new Set(["app", "telegram"]))).toBe(
      "telegram"
    );
  });

  it("is the app when the Owner has only an app conversation", () => {
    expect(defaultPrimaryChannelAmong(new Set(["app"]))).toBe("app");
  });

  it("stays Telegram when the Owner has no conversation yet", () => {
    expect(defaultPrimaryChannelAmong(new Set())).toBe("telegram");
  });
});
