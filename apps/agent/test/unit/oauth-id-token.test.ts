import { describe, expect, it } from "vitest";

import { fakeIdTokenOf } from "../../control/fake-oauth-identity.ts";
import { emailOfIdToken } from "../../src/mcp/oauth-id-token.ts";

describe("the email of an id token", () => {
  it("is the email claim", () => {
    expect(emailOfIdToken(fakeIdTokenOf({ email: "żaneta@example.com" }))).toBe(
      "żaneta@example.com"
    );
  });

  it.each([
    ["no token", undefined],
    ["text with no parts", "opaque"],
    ["a payload that is not base64url", "a.%%%.c"],
    ["a token with no email", fakeIdTokenOf({ sub: "1" })],
    ["an empty email", fakeIdTokenOf({ email: "" })],
  ])("is absent for %s", (_name, token) => {
    expect(emailOfIdToken(token)).toBeUndefined();
  });
});
