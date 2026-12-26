import { NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { Command } from "effect/cli";
import { ChildProcessSpawner } from "effect/process";
import { expect, it } from "vitest";

import { setupCommand } from "./setup-command.ts";

const loginStarted = "the login started";

it.each([
  { args: [] },
  { args: ["--name", "billy-one"] },
  { args: ["--change-model"] },
])("starts with the arguments $args", async ({ args }) => {
  const run = Command.runWith(setupCommand, { version: "0.0.0" })(args).pipe(
    Effect.provideService(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make(() => Effect.die(loginStarted))
    ),
    Effect.provide(NodeServices.layer)
  );

  await expect(Effect.runPromise(run)).rejects.toThrow(loginStarted);
});
