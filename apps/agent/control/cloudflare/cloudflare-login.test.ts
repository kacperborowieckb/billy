import { Console, Effect, Exit, Redacted, Sink, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";
import type { ChildProcess } from "effect/process";
import { describe, expect, it } from "vitest";

import { logInToCloudflare } from "./cloudflare-login.ts";

const markedToken = "marked-cloudflare-token";

interface FakeRun {
  readonly output: string;
  readonly exitCode: number;
}

interface SeenCommand {
  readonly args: readonly string[];
  readonly env: NonNullable<ChildProcess.CommandOptions["env"]>;
}

const loggedIn: FakeRun = {
  output: JSON.stringify({ type: "oauth", token: markedToken }),
  exitCode: 0,
};
const notLoggedIn: FakeRun = { output: "", exitCode: 1 };
const loginWorked: FakeRun = { output: "", exitCode: 0 };

const handleOf = ({ output, exitCode }: FakeRun) =>
  ChildProcessSpawner.makeHandle({
    pid: ChildProcessSpawner.ProcessId(1),
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    stdin: Sink.drain,
    stdout: Stream.make(new TextEncoder().encode(output)),
    stderr: Stream.empty,
    all: Stream.empty,
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    unref: Effect.succeed(Effect.void),
  });

const logInWith = async (runs: readonly FakeRun[]) => {
  const seen: SeenCommand[] = [];
  const lines: string[] = [];
  const spawner = ChildProcessSpawner.make((command) => {
    const { args, options } = command as ChildProcess.StandardCommand;
    const run = runs[seen.length] ?? notLoggedIn;
    seen.push({ args: args.map(String), env: options.env ?? {} });
    return Effect.succeed(handleOf(run));
  });
  const exit = await Effect.runPromiseExit(
    Effect.gen(function* logInWithEffect() {
      const token = yield* logInToCloudflare;
      return Redacted.value(yield* token);
    }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.provideService(Console.Console, {
        ...globalThis.console,
        log: (...texts: readonly unknown[]) => {
          lines.push(texts.join(" "));
        },
      })
    )
  );
  return { exit, seen, output: lines.join("\n") };
};

const argsOf = (seen: readonly SeenCommand[]) =>
  seen.map(({ args }) => args.join(" "));

describe("the Cloudflare login of the commands", () => {
  it("uses the login that exists", async () => {
    const { exit, seen } = await logInWith([loggedIn, loggedIn]);

    expect(exit).toEqual(Exit.succeed(markedToken));
    expect(argsOf(seen)).toEqual(["auth token --json", "auth token --json"]);
  });

  it("starts the login when there is none", async () => {
    const { exit, seen } = await logInWith([
      notLoggedIn,
      loginWorked,
      loggedIn,
    ]);

    expect(exit).toEqual(Exit.succeed(markedToken));
    expect(argsOf(seen)).toEqual([
      "auth token --json",
      "login",
      "auth token --json",
    ]);
  });

  it("fails when the login still does not work", async () => {
    const { exit } = await logInWith([notLoggedIn, loginWorked, notLoggedIn]);

    expect(JSON.stringify(exit)).toContain("You are not logged in");
  });

  it("says what to do when the person did not finish the login", async () => {
    const { exit } = await logInWith([notLoggedIn, notLoggedIn]);

    expect(JSON.stringify(exit)).toContain(
      "did not finish. Run the command again."
    );
  });

  it("puts the token in no argument, no output, and no wrangler log file", async () => {
    const { seen, output } = await logInWith([
      notLoggedIn,
      loginWorked,
      loggedIn,
    ]);

    expect(output).not.toContain(markedToken);
    expect(JSON.stringify(seen)).not.toContain(markedToken);
    for (const { env } of seen) {
      expect(env["WRANGLER_WRITE_LOGS"]).toBe("false");
    }
  });
});
