import { applyD1Migrations, env } from "cloudflare:test";
import { afterEach, inject } from "vitest";

import { takeUndecodedToolCalls } from "./fakes.ts";

await applyD1Migrations(env.DIRECTORY, inject("directoryMigrations"));

afterEach(() => {
  const tools = takeUndecodedToolCalls();
  if (tools.length > 0) {
    throw new Error(
      `A scripted tool call did not decode: ${tools.join(", ")}. Fix its input, or set refusedInput: true when the test scripts that failure on purpose.`
    );
  }
});
