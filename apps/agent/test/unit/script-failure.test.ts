import { describe, expect, it } from "vitest";

import { failureKindOfMessage } from "../../src/code-mode/script-failure.ts";

describe("the Script failure kind of a runtime message", () => {
  it.each([
    [
      "Error: This worker is not permitted to access the internet via global functions like fetch(). It must use capabilities (such as bindings in 'env') to talk to the outside world.",
      "network_blocked",
    ],
    ["Error: Worker exceeded CPU time limit.", "cpu_limit"],
    [
      "Error: Too many subrequests by single Worker invocation. To configure this limit, refer to https://developers.cloudflare.com/workers/wrangler/configuration/#limits",
      "subrequest_limit",
    ],
    ["ReferenceError: run is not defined", "script_threw"],
    ["TypeError: Cannot read properties of undefined", "script_threw"],
  ])("maps %j to %s", (message, kind) => {
    expect(failureKindOfMessage(message)).toBe(kind);
  });
});
