import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";

import { Data, Effect, Schedule } from "effect";

import type { ProofLog } from "./proof-log.ts";
import { TerminalNotStarted } from "./terminal-not-started.ts";

export class TerminalTimedOut extends Data.TaggedError("TerminalTimedOut")<{
  readonly message: string;
}> {}

export interface Reaction<E> {
  readonly when: RegExp;
  readonly asksAgainAfter?: RegExp;
  readonly react: (
    match: RegExpExecArray
  ) => Effect.Effect<string | undefined, E>;
}

export interface TerminalRun<E> {
  readonly command: readonly string[];
  readonly folder: string;
  readonly reactions: readonly Reaction<E>[];
  readonly log: ProofLog;
}

const sessionTimeout = "15 minutes";

const stopWait = "10 seconds";

const columns = 250;

const rows = 60;

// oxlint-disable-next-line no-control-regex
const lineBreakingSequence = /\u001B\[[0-9;?]*[GKJA]/gu;

// oxlint-disable-next-line no-control-regex
const escapeSequence = /\u001B\[[0-9;?]*[A-Za-z]/gu;

const onlyBlocks = /^[\s█▀▄]*$/u;

const withoutEscapes = (text: string) =>
  text.replaceAll(lineBreakingSequence, "\n").replaceAll(escapeSequence, "");

const startInTerminal = (
  command: readonly string[],
  folder: string,
  log: ProofLog
) => {
  const shellLine = `stty cols ${columns} rows ${rows}; exec ${command.join(" ")}`;
  const child = spawn("script", ["-qefc", shellLine, "/dev/null"], {
    cwd: folder,
    env: { ...process.env, TERM: "xterm" },
    stdio: ["pipe", "pipe", "pipe"],
  }) as ChildProcessWithoutNullStreams;
  const state = {
    text: "",
    line: "",
    exitCode: undefined as number | undefined,
    lastNoted: "",
    failure: undefined as string | undefined,
  };
  const note = (line: string) => {
    if (
      line.trim() !== "" &&
      !line.startsWith("? ") &&
      !onlyBlocks.test(line) &&
      line !== state.lastNoted
    ) {
      state.lastNoted = line;
      log.note(line);
    }
  };
  child.stdout.on("data", (data: Buffer) => {
    const clean = withoutEscapes(data.toString("utf-8"));
    state.text += clean;
    const [rest = "", ...lines] = `${state.line}${clean}`
      .split(/[\r\n]+/u)
      .toReversed();
    state.line = rest;
    for (const line of lines.toReversed()) {
      note(line);
    }
  });
  child.on("error", (failure) => {
    state.failure = `The terminal could not run: ${failure.message}`;
    state.exitCode ??= 1;
  });
  child.stdin.on("error", (failure) => {
    state.failure ??= `The terminal did not take the input: ${failure.message}`;
  });
  child.on("close", (code) => {
    note(state.line);
    state.exitCode = code ?? 1;
  });
  return { child, state };
};

const stop = ({ child, state }: ReturnType<typeof startInTerminal>) =>
  Effect.sync(() => child.kill("SIGTERM")).pipe(
    Effect.andThen(
      Effect.sync(() => state.exitCode).pipe(
        Effect.repeat({
          schedule: Schedule.spaced("250 millis"),
          until: (exitCode) => exitCode !== undefined,
        }),
        Effect.timeoutOption(stopWait)
      )
    ),
    Effect.andThen(Effect.sync(() => child.kill("SIGKILL"))),
    Effect.when(Effect.sync(() => state.exitCode === undefined)),
    Effect.asVoid
  );

interface ReactionProgress {
  readonly searchFrom: number;
  readonly answeredAt?: number;
}

const endOf = (match: RegExpExecArray, offset: number) =>
  offset + match.index + match[0].length;

const reactTo = Effect.fnUntraced(function* reactTo<E>({
  reaction,
  progress: { searchFrom, answeredAt },
  text,
  type,
}: {
  readonly reaction: Reaction<E>;
  readonly progress: ReactionProgress;
  readonly text: string;
  readonly type: (typed: string) => Effect.Effect<void>;
}) {
  if (answeredAt === undefined) {
    const match = reaction.when.exec(text.slice(searchFrom));
    if (match === null) {
      return { searchFrom };
    }
    const typed = yield* reaction.react(match);
    if (typed !== undefined) {
      yield* type(typed);
    }
    return { searchFrom, answeredAt: endOf(match, searchFrom) };
  }
  const refusal = reaction.asksAgainAfter?.exec(text.slice(answeredAt));
  return refusal === null || refusal === undefined
    ? { searchFrom, answeredAt }
    : { searchFrom: endOf(refusal, answeredAt) };
});

export const runInTerminal = <E>({
  command,
  folder,
  reactions,
  log,
}: TerminalRun<E>) =>
  Effect.gen(function* runInTerminalEffect() {
    const session = yield* Effect.acquireRelease(
      Effect.sync(() => startInTerminal(command, folder, log)),
      stop
    );
    const { child, state } = session;
    log.note(`$ ${command.join(" ")}`);
    const progress = new Map<Reaction<E>, ReactionProgress>();
    for (;;) {
      for (const reaction of reactions) {
        const next = yield* reactTo({
          reaction,
          progress: progress.get(reaction) ?? { searchFrom: 0 },
          text: state.text,
          type: (typed) =>
            Effect.sleep("500 millis").pipe(
              Effect.andThen(Effect.sync(() => child.stdin.write(typed)))
            ),
        });
        progress.set(reaction, next);
      }
      if (state.failure !== undefined) {
        return yield* new TerminalNotStarted({ message: state.failure });
      }
      if (state.exitCode !== undefined) {
        log.note(`exit code ${state.exitCode}`);
        return { exitCode: state.exitCode, text: state.text };
      }
      yield* Effect.sleep("250 millis");
    }
  }).pipe(
    Effect.timeoutOrElse({
      duration: sessionTimeout,
      orElse: () =>
        Effect.fail(
          new TerminalTimedOut({
            message: `${command.join(" ")} did not end in ${sessionTimeout}.`,
          })
        ),
    }),
    Effect.scoped
  );
