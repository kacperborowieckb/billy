import { Effect } from "effect";
import { ChildProcess } from "effect/process";

import { runQuietly } from "../quiet-command.ts";
import { SetupFailed } from "./setup-failed.ts";

const dockerProgram = () => process.env["WRANGLER_DOCKER_BIN"] || "docker";

const linesOfFailure = 20;

const endOf = (output: string) =>
  output.trim().split("\n").slice(-linesOfFailure).join("\n");

const runDocker = Effect.fnUntraced(function* runDocker(
  args: readonly string[]
) {
  const { output, exitCode } = yield* runQuietly(
    ChildProcess.make(dockerProgram(), args, {
      extendEnv: true,
      stdin: "ignore",
    })
  ).pipe(Effect.mapError(({ message }) => new SetupFailed({ message })));
  if (exitCode !== 0) {
    return yield* new SetupFailed({ message: endOf(output) });
  }
});

export const isDockerRunning = runDocker(["info"]).pipe(
  Effect.timeout("20 seconds"),
  Effect.isSuccess
);

export const buildImage = (folder: string, image: string) =>
  runDocker([
    "build",
    "--load",
    "--pull",
    "--no-cache",
    "--platform",
    "linux/amd64",
    "--provenance=false",
    "--tag",
    image,
    folder,
  ]);

export const removeLocalImage = (image: string) =>
  runDocker(["image", "rm", image]).pipe(Effect.ignore);
