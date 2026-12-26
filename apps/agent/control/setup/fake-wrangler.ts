import { readFileSync, statSync } from "node:fs";
import nodePath from "node:path";

import { Effect, Sink, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";
import type { ChildProcess } from "effect/process";

import type { InstanceConfig } from "./instance-config.ts";

export interface WranglerRun {
  readonly args: readonly string[];
  readonly env: NonNullable<ChildProcess.CommandOptions["env"]>;
  readonly config: InstanceConfig;
  readonly configText: string;
  readonly secrets: Record<string, string>;
  readonly folder: string;
  readonly modes: readonly number[];
}

export interface WranglerAnswer {
  readonly exitCode: number;
  readonly output: string;
}

const handleOf = ({ exitCode, output }: WranglerAnswer) =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: Stream.empty,
    stderr: Stream.empty,
    all: Stream.make(new TextEncoder().encode(output)),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  });

const fileAfter = (args: readonly string[], flag: string) => {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
};

const permissionsOf = (path: string) => statSync(path).mode % 0o1000;

const readRun = ({ args, options }: ChildProcess.StandardCommand) => {
  const texts = args.map(String);
  const configFile = fileAfter(texts, "--config") ?? "";
  const secretsFile = fileAfter(texts, "--secrets-file");
  const folder = nodePath.dirname(configFile);
  const configText = readFileSync(configFile, "utf-8");
  return {
    args: texts,
    env: options.env ?? {},
    config: JSON.parse(configText) as InstanceConfig,
    configText,
    secrets:
      secretsFile === undefined
        ? {}
        : (JSON.parse(readFileSync(secretsFile, "utf-8")) as Record<
            string,
            string
          >),
    folder,
    modes: [folder, configFile, ...(secretsFile ? [secretsFile] : [])].map(
      permissionsOf
    ),
  } satisfies WranglerRun;
};

export const createFakeWrangler = (
  answer: (run: WranglerRun) => WranglerAnswer,
  answerDocker: (args: readonly string[]) => WranglerAnswer
) => {
  const runs: WranglerRun[] = [];
  return {
    runs: runs as readonly WranglerRun[],
    spawner: ChildProcessSpawner.make((command) =>
      Effect.sync(() => {
        const { command: program, args } =
          command as ChildProcess.StandardCommand;
        if (program === "docker") {
          return handleOf(answerDocker(args.map(String)));
        }
        const run = readRun(command as ChildProcess.StandardCommand);
        runs.push(run);
        return handleOf(answer(run));
      })
    ),
  };
};
