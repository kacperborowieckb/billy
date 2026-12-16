import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { newestTracesLimit } from "../src/tracing/newest-traces-limit.ts";
import { reviewSetCommand } from "./auto-review/review-set-command.ts";
import {
  bundleTargets,
  measureBundle,
  renderMeasurement,
  withinSizeLimit,
} from "./bundle.ts";
import { readCompactionRate } from "./compaction-rate.ts";
import {
  limitOfFlag,
  readCostLimits,
  renderCostLimits,
  setCostLimit,
  windowOfFlag,
} from "./cost-limit.ts";
import { runLocalWorker } from "./dev.ts";
import { device } from "./device-command.ts";
import {
  diagnose,
  isHealthy,
  operatorMetricsDatasetOf,
  renderDiagnosis,
} from "./doctor.ts";
import { runEvalCommand } from "./eval/eval-command.ts";
import { exitWithFailureWhen } from "./exit-code.ts";
import { readFailures, renderFailures } from "./failures.ts";
import {
  featureMapIsCurrent,
  featureMapPath,
  writeFeatureMap,
} from "./feature-map.ts";
import { readFrictionCounts } from "./friction-counts.ts";
import { readHitRate } from "./hit-rate.ts";
import { invite } from "./invite-command.ts";
import { mcpFingerprints } from "./mcp-fingerprints-command.ts";
import { runMcpFlow } from "./mcp-flow/run-mcp-flow.ts";
import { migrations } from "./migrations/migrations-command.ts";
import { operatorMetricSourceOf } from "./operator-metric-query.ts";
import {
  addOwner,
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
  renderAddedOwner,
} from "./operator.ts";
import { readQueryMisses, renderQueryMisses } from "./query-misses.ts";
import { request } from "./request-command.ts";
import { checkTraceSelection } from "./trace-selection.ts";
import {
  readNewestTraces,
  readTrace,
  renderNewestTraces,
  renderTrace,
} from "./trace.ts";
import { wranglerConfigPath } from "./workspace.ts";

const doctor = Command.make("doctor", {}, () =>
  Effect.gen(function* doctorCommand() {
    const configured = yield* Effect.sync(() => diagnose(wranglerConfigPath));
    const dataset = yield* Effect.sync(() =>
      operatorMetricsDatasetOf(wranglerConfigPath)
    );
    const source = operatorMetricSourceOf(process.env, dataset);
    const { hitRate, compactionRate, frictionCounts } = yield* Effect.all(
      {
        hitRate: readHitRate(source),
        compactionRate: readCompactionRate(source),
        frictionCounts: readFrictionCounts(source),
      },
      { concurrency: "unbounded" }
    );
    const diagnosis = {
      ...configured,
      hitRate,
      compactionRate,
      frictionCounts,
    };
    yield* Console.log(renderDiagnosis(diagnosis));
    yield* exitWithFailureWhen(!isHealthy(diagnosis));
  })
).pipe(
  Command.withDescription(
    "Check the Worker configuration, name the required secrets that are missing for local dev, and, with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN set, fail when the prefix cache Hit Rate of the last 24 hours is below its limit or when more than one Compaction ran for each 10 chat Turns, and show for each Owner and week the Approval taps, the share of approvals, the calls that ran with no tap, the Receipt items by case, the undos, and the calls that the gate denied. Never prints secret values."
  )
);

const dev = Command.make(
  "dev",
  {
    lan: Flag.Boolean("lan").pipe(
      Flag.withDescription(
        "Listen on all network interfaces, so that a phone on the same network can reach the Worker, for example to pair the app."
      ),
      Flag.withDefault(false)
    ),
  },
  runLocalWorker
).pipe(
  Command.withDescription(
    "Apply the Directory migrations to local D1, then run the Worker locally with local Durable Objects, a fake Telegram API, and a fake model. No remote resources."
  )
);

const ownerAdd = Command.make(
  "add",
  {
    telegramUser: Flag.Int("telegram-user").pipe(
      Flag.withDescription(
        "The Owner's Telegram user id. Without it, the Owner has no Channel Identity and uses only the app: pair a Device with device pair --owner."
      ),
      Flag.optional
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ telegramUser, url }) =>
    Effect.gen(function* ownerAddCommand() {
      const token = yield* operatorTokenFor(url);
      const owner = yield* addOwner({
        workerUrl: url,
        token,
        telegramUserId: Option.getOrUndefined(telegramUser),
      });
      yield* Console.log(renderAddedOwner(owner));
    })
).pipe(
  Command.withDescription(
    `Add the Owner, and their Telegram identity when --telegram-user is given, through the Worker's Operator route, which writes through the Directory. ${operatorTokenSource}`
  )
);

const owner = Command.make("owner").pipe(
  Command.withDescription("Manage the Owners of an Instance"),
  Command.withSubcommands([ownerAdd])
);

const failures = Command.make(
  "failures",
  {
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
    since: Flag.String("since").pipe(
      Flag.withDescription(
        "Show only failed Turns recorded at this ISO 8601 time or later, for example 2026-11-28T16:00:00Z"
      ),
      Flag.optional
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ owner: ownerId, since, url }) =>
    Effect.gen(function* failuresCommand() {
      const token = yield* operatorTokenFor(url);
      const answer = yield* readFailures({
        workerUrl: url,
        token,
        ownerId,
        since: Option.getOrUndefined(since),
      });
      yield* Console.log(renderFailures(answer));
    })
).pipe(
  Command.withDescription(
    `Show why Turns of one Owner failed, newest first, through the Worker's Operator route: the failure kind, a reason that code wrote, the Event id, and the Trace ids. It shows no text of the Owner. ${operatorTokenSource}`
  )
);

const queryMisses = Command.make(
  "query-misses",
  {
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ owner: ownerId, url }) =>
    Effect.gen(function* queryMissesCommand() {
      const token = yield* operatorTokenFor(url);
      const answer = yield* readQueryMisses({ workerUrl: url, token, ownerId });
      yield* Console.log(renderQueryMisses(answer));
    })
).pipe(
  Command.withDescription(
    `Show the query misses of one Owner through the Worker's Operator route. It shows the count for each miss kind and for each Tracker id. Each count has the first and the last time recorded. It shows no text of the Owner. ${operatorTokenSource}`
  )
);

const costLimit = Command.make(
  "cost-limit",
  {
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
    window: Flag.String("window").pipe(
      Flag.withDescription("daily or monthly. Give it with --limit to set."),
      Flag.optional
    ),
    limit: Flag.String("limit").pipe(
      Flag.withDescription(
        "A USD number of 0 or more, unlimited, or default (the Behavior Config value). Give it with --window to set."
      ),
      Flag.optional
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ owner: ownerId, window, limit, url }) =>
    Effect.gen(function* costLimitCommand() {
      const token = yield* operatorTokenFor(url);
      const instance = { workerUrl: url, token, ownerId };
      if (Option.isNone(window) !== Option.isNone(limit)) {
        return yield* Effect.fail(
          new Error("Give --window and --limit together, or neither.")
        );
      }
      const answer =
        Option.isSome(window) && Option.isSome(limit)
          ? yield* setCostLimit({
              ...instance,
              window: yield* windowOfFlag(window.value),
              limit: yield* limitOfFlag(limit.value),
            })
          : yield* readCostLimits(instance);
      yield* Console.log(renderCostLimits(answer));
    })
).pipe(
  Command.withDescription(
    `Show the Owner Cost Limit of one Owner (the daily and the monthly limit, its source, the cost spent, and the reset time), or set one window with --window and --limit, through the Worker's Operator route. Only the Operator can change a limit. ${operatorTokenSource}`
  )
);

const trace = Command.make(
  "trace",
  {
    owner: Flag.String("owner").pipe(Flag.withDescription("The Owner Id")),
    trace: Flag.Int("trace").pipe(
      Flag.withDescription(
        "A Trace id, as the failures command prints it. Repeat the flag for more Traces."
      ),
      Flag.atLeast(0)
    ),
    last: Flag.Int("last").pipe(
      Flag.withSchema(
        Schema.Int.pipe(
          Schema.check(
            Schema.isBetween({ minimum: 1, maximum: newestTracesLimit })
          )
        )
      ),
      Flag.withDescription(
        "Show the newest n Traces of the Owner (1 to 50), newest last, in place of --trace."
      ),
      Flag.optional
    ),
    since: Flag.String("since").pipe(
      Flag.withDescription(
        "Show the Traces recorded after this ISO 8601 time, newest last (at most 50, the newest ones), in place of --trace. Use it with --last to take the newest n of them."
      ),
      Flag.optional
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ owner: ownerId, trace: traceIds, last, since, url }) =>
    Effect.gen(function* traceCommand() {
      const token = yield* operatorTokenFor(url);
      yield* checkTraceSelection({
        traces: traceIds,
        since: Option.getOrUndefined(since),
        last: Option.getOrUndefined(last),
      });
      if (traceIds.length === 0) {
        const newest = yield* readNewestTraces({
          workerUrl: url,
          token,
          ownerId,
          since: Option.getOrUndefined(since),
          last: Option.getOrUndefined(last),
        });
        yield* Console.log(renderNewestTraces(newest));
        return;
      }
      for (const traceId of traceIds) {
        const answer = yield* readTrace({
          workerUrl: url,
          token,
          ownerId,
          trace: traceId,
        });
        yield* Console.log(renderTrace(answer));
      }
    })
).pipe(
  Command.withDescription(
    `Show what Turns of one Owner did, through the Worker's Operator route. For each Trace id, or for the newest Traces of the Owner (--last, --since), it prints each step with its tool calls. A call shows its tool, connection, argument names, call class, status, and a fixed failure code. MCP calls also show the call class from the Journal. It shows no text of the Owner, no value, no result, and no text of a service. ${operatorTokenSource}`
  )
);

const mcpFlow = Command.make("mcp-flow", {}, () => runMcpFlow).pipe(
  Command.withDescription(
    "Prove MCP Connections on the local Worker with the Notion catalog entry: connect through the Edge, find, read, propose a create, Details, Approve, disconnect, and read the Journal. Telegram, the model, and Notion are fakes. No network."
  )
);

const evalCommand = Command.make(
  "eval",
  {
    k: Flag.Int("k").pipe(
      Flag.withSchema(Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)))),
      Flag.withDescription(
        "Runs of each case. A case passes only when all k runs pass (pass^k)."
      )
    ),
    caseName: Flag.String("case").pipe(
      Flag.withDescription(
        "The name of an Eval Case file in control/eval/cases, without .ts. Repeat the flag for several cases. Without it, all cases run."
      ),
      Flag.atLeast(0)
    ),
  },
  ({ k, caseName }) =>
    Effect.gen(function* evalCommandEffect() {
      const passed = yield* runEvalCommand({ k, names: caseName });
      yield* exitWithFailureWhen(!passed);
    })
).pipe(
  Command.withDescription(
    "Run the Eval Cases k times each against the real model through AI Gateway, with a fake Telegram API and temporary local storage, and report pass^k, failed checks, and tokens. It writes the replies and tool calls of each run to .scratch/eval/<start time>.jsonl. It costs money: run it only with the repository owner's approval. Reads AI_GATEWAY_URL and AI_GATEWAY_TOKEN from the environment or .dev.vars."
  )
);

const bundle = Command.make("bundle", {}, () =>
  Effect.gen(function* bundleCommand() {
    const measurements = yield* Effect.all(
      bundleTargets.map((target) => measureBundle(target))
    );
    for (const measurement of measurements) {
      yield* Console.log(renderMeasurement(measurement));
    }
    yield* exitWithFailureWhen(!measurements.every(withinSizeLimit));
  })
).pipe(
  Command.withDescription(
    "Build the Worker with a dry run. Fail when the bundle is over the Workers size limit, and show the local startup CPU."
  )
);

const map = Command.make(
  "map",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDescription("Fail when the Feature Map is out of date"),
      Flag.withDefault(false)
    ),
  },
  ({ check }) =>
    Effect.gen(function* mapCommand() {
      if (!check) {
        yield* Effect.sync(writeFeatureMap);
        yield* Console.log(`Wrote ${featureMapPath}`);
        return;
      }
      const current = yield* Effect.sync(featureMapIsCurrent);
      yield* Console.log(
        current
          ? "The Feature Map is current."
          : "The Feature Map is out of date. Run pnpm control map."
      );
      yield* exitWithFailureWhen(!current);
    })
).pipe(
  Command.withDescription(
    "Generate the Feature Map of the Edge routes in docs/verification/agent-feature-map.md, or check it with --check."
  )
);

const control = Command.make("control").pipe(
  Command.withDescription("Control CLI for apps/agent"),
  Command.withSubcommands([
    doctor,
    dev,
    owner,
    invite,
    device,
    failures,
    queryMisses,
    costLimit,
    trace,
    request,
    mcpFlow,
    mcpFingerprints,
    migrations,
    evalCommand,
    reviewSetCommand,
    map,
    bundle,
  ])
);

Command.run(control, { version: "0.0.0" }).pipe(
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain
);
