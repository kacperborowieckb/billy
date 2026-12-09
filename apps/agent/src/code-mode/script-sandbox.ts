import { Data, Effect, Schema } from "effect";

export const ScriptIntentSchema = Schema.Struct({
  tool: Schema.String,
  input: Schema.Unknown,
});

export type ScriptIntent = typeof ScriptIntentSchema.Type;

export const ScriptOutcomeSchema = Schema.Struct({
  result: Schema.Unknown,
  intents: Schema.Array(ScriptIntentSchema),
});

export type ScriptOutcome = typeof ScriptOutcomeSchema.Type;

export interface ScriptLimits {
  readonly cpuMs: number;
  readonly subRequests: number;
  readonly wallMillis: number;
}

export const defaultScriptLimits: ScriptLimits = {
  cpuMs: 50,
  subRequests: 20,
  wallMillis: 5000,
};

export type ScriptFailure =
  | "network_blocked"
  | "cpu_limit"
  | "subrequest_limit"
  | "timed_out"
  | "script_threw"
  | "invalid_outcome";

export class ScriptFailed extends Data.TaggedError("ScriptFailed")<{
  readonly failure: ScriptFailure;
  readonly message: string;
}> {}

export interface ScriptRun {
  readonly loader: WorkerLoader;
  readonly code: string;
  readonly bindings: Readonly<Record<string, unknown>>;
  readonly limits: ScriptLimits;
}

const scriptCompatibilityDate = "2026-11-13";

const entrypointModule = `import { WorkerEntrypoint } from "cloudflare:workers";
import script from "./script.js";

export default class ScriptEntrypoint extends WorkerEntrypoint {
  async run() {
    return await script(this.env);
  }
}
`;

const scriptModule = (code: string) => `export default ${code};\n`;

const failureOfMessage = (message: string): ScriptFailure => {
  if (/outbound|network|fetch|connect\(\)/iu.test(message)) {
    return "network_blocked";
  }
  if (/cpu/iu.test(message)) {
    return "cpu_limit";
  }
  if (/subrequest/iu.test(message)) {
    return "subrequest_limit";
  }
  return "script_threw";
};

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

const loadScript = ({ loader, code, bindings, limits }: ScriptRun) =>
  loader.load({
    compatibilityDate: scriptCompatibilityDate,
    mainModule: "entrypoint.js",
    modules: {
      "entrypoint.js": entrypointModule,
      "script.js": scriptModule(code),
    },
    env: bindings,
    globalOutbound: null,
    limits: { cpuMs: limits.cpuMs, subRequests: limits.subRequests },
  });

interface ScriptEntrypoint {
  readonly run: () => Promise<unknown>;
}

const callScript = (run: ScriptRun) =>
  Effect.tryPromise({
    try: async () => {
      const entrypoint = loadScript(run).getEntrypoint() as unknown as
        | ScriptEntrypoint
        | undefined;
      if (entrypoint === undefined) {
        throw new Error("The script has no entrypoint.");
      }
      return await entrypoint.run();
    },
    catch: (cause) => {
      const message = messageOf(cause);
      return new ScriptFailed({ failure: failureOfMessage(message), message });
    },
  });

export const runScript = (run: ScriptRun) =>
  callScript(run).pipe(
    Effect.timeoutOrElse({
      duration: `${run.limits.wallMillis} millis`,
      orElse: () =>
        Effect.fail(
          new ScriptFailed({
            failure: "timed_out",
            message: `The script ran longer than ${run.limits.wallMillis} ms.`,
          })
        ),
    }),
    Effect.flatMap((output) =>
      Schema.decodeUnknownEffect(ScriptOutcomeSchema)(output).pipe(
        Effect.mapError(
          (issue) =>
            new ScriptFailed({
              failure: "invalid_outcome",
              message: String(issue),
            })
        )
      )
    )
  );
