import { Effect, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";
import type { ChildProcess } from "effect/process";

const linesOfFailure = 20;

export const endOf = (output: string) =>
  output.trim().split("\n").slice(-linesOfFailure).join("\n");

export const runQuietly = Effect.fnUntraced(function* runQuietly(
  command: ChildProcess.Command
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const handle = yield* spawner.spawn(command);
  const output = yield* handle.all.pipe(Stream.decodeText(), Stream.mkString);
  return { output, exitCode: yield* handle.exitCode };
}, Effect.scoped);
