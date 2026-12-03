import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { reviewSetCommand } from "./auto-review/review-set-command.ts";
import {
  bundleTargets,
  measureBundle,
  renderMeasurement,
  withinSizeLimit,
} from "./bundle.ts";
import { runLocalWorker } from "./dev.ts";
import {
  diagnose,
  isHealthy,
  operatorMetricsDatasetOf,
  renderDiagnosis,
} from "./doctor.ts";
import { runEvalCommand } from "./eval/eval-command.ts";
import { exitWithFailureWhen } from "./exit-code.ts";
import { readFailures, renderFailures } from "./failures.ts";
import { scriptedReviewChoices, scriptedReviewOf } from "./fake-reviewer.ts";
import {
  featureMapIsCurrent,
  featureMapPath,
  writeFeatureMap,
} from "./feature-map.ts";
import { readFrictionCounts } from "./friction-counts.ts";
import { readHitRate } from "./hit-rate.ts";
import { mcpFingerprints } from "./mcp-fingerprints-command.ts";
import { runMcpFlow } from "./mcp-flow/run-mcp-flow.ts";
import { migrations } from "./migrations/migrations-command.ts";
import { operatorMetricSourceOf } from "./operator-metric-query.ts";
import {
  addOwner,
  localWorkerUrl,
  operatorToken,
  renderAddedOwner,
} from "./operator.ts";
import { requestReply } from "./request.ts";
import { readTrace, renderTrace } from "./trace.ts";
import { wranglerConfigPath } from "./workspace.ts";

const doctor = Command.make("doctor", {}, () =>
  Effect.gen(function* doctorCommand() {
    const configured = yield* Effect.sync(() => diagnose(wranglerConfigPath));
    const dataset = yield* Effect.sync(() =>
      operatorMetricsDatasetOf(wranglerConfigPath)
    );
    const source = operatorMetricSourceOf(process.env, dataset);
    const { hitRate, frictionCounts } = yield* Effect.all(
      {
        hitRate: readHitRate(source),
        frictionCounts: readFrictionCounts(source),
      },
      { concurrency: "unbounded" }
    );
    const diagnosis = { ...configured, hitRate, frictionCounts };
    yield* Console.log(renderDiagnosis(diagnosis));
    yield* exitWithFailureWhen(!isHealthy(diagnosis));
  })
).pipe(
  Command.withDescription(
    "Check the Worker configuration, name the required secrets that are missing for local dev, and, with CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN set, fail when the prefix cache Hit Rate of the last 24 hours is below its limit, and show for each Owner and week the Approval taps, the share of approvals, the calls that ran with no tap, the Receipt items by case, the undos, and the calls that the gate denied. Never prints secret values."
  )
);

const dev = Command.make("dev", {}, () => runLocalWorker).pipe(
  Command.withDescription(
    "Apply the Directory migrations to local D1, then run the Worker locally with local Durable Objects, a fake Telegram API, and a fake model. No remote resources."
  )
);

const ownerAdd = Command.make(
  "add",
  {
    telegramUser: Flag.Int("telegram-user").pipe(
      Flag.withDescription("The Owner's Telegram user id")
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ telegramUser, url }) =>
    Effect.gen(function* ownerAddCommand() {
      const token = yield* operatorToken;
      const owner = yield* addOwner({
        workerUrl: url,
        token,
        telegramUserId: telegramUser,
      });
      yield* Console.log(renderAddedOwner(owner));
    })
).pipe(
  Command.withDescription(
    "Add the Owner and their Telegram identity through the Worker's Operator route, which writes through the Directory. Reads OPERATOR_TOKEN from the environment or .dev.vars."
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
      const token = yield* operatorToken;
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
    "Show why Turns of one Owner failed, newest first, through the Worker's Operator route: the failure kind, a reason that code wrote, the Event id, and the Trace ids. It shows no text of the Owner. Reads OPERATOR_TOKEN from the environment or .dev.vars."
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
      Flag.atLeast(1)
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
  },
  ({ owner: ownerId, trace: traceIds, url }) =>
    Effect.gen(function* traceCommand() {
      const token = yield* operatorToken;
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
    "Show what Turns of one Owner did, through the Worker's Operator route. For each Trace id, it prints each step with its tool calls. A call shows its tool, connection, argument names, status, and a fixed failure code. MCP calls also show the Risk Class from the Journal. It shows no text of the Owner, no value, no result, and no text of a service. Reads OPERATOR_TOKEN from the environment or .dev.vars."
  )
);

const request = Command.make(
  "request",
  {
    contains: Flag.String("contains").pipe(
      Flag.withDescription(
        "Text that the reply must contain. Leave it out to only show what the agent sent, for example no send for small talk."
      ),
      Flag.optional
    ),
    message: Flag.String("message").pipe(
      Flag.withDescription(
        "The Owner's text message. Repeat the flag to send several messages in order."
      ),
      Flag.atLeast(0)
    ),
    waitForLaterMessage: Flag.Boolean("wait-for-later-message").pipe(
      Flag.withDescription(
        "When the last reply lacks the text, wait up to 100 seconds for a later message from the agent that contains it, for example a Reminder."
      ),
      Flag.withDefault(false)
    ),
    burst: Flag.Boolean("burst").pipe(
      Flag.withDescription(
        "Send every message at once, within the Quiet Gap, and wait for the one outcome of the Burst on the newest message."
      ),
      Flag.withDefault(false)
    ),
    forward: Flag.String("forward").pipe(
      Flag.withDescription(
        "Send this text as a forwarded message in one Burst with the last message, so that Turn is untrusted and the reviewer checks its changes."
      ),
      Flag.optional
    ),
    replyToPreviousReply: Flag.Boolean("reply-to-previous-reply").pipe(
      Flag.withDescription(
        "Send the last message as a reply to the first text message that the agent sent for the message before it, so the Telegram update has reply_to_message. It needs an earlier message that the agent answers with text, and no --burst."
      ),
      Flag.withDefault(false)
    ),
    review: Flag.Literals("review", scriptedReviewChoices).pipe(
      Flag.withDescription(
        "The answer of the fake reviewer to the next review. Repeat the flag, one for each review in order. After the last one, the fake reviewer uses its default answer."
      ),
      Flag.atLeast(0)
    ),
    failures: Flag.Boolean("failures").pipe(
      Flag.withDescription(
        "After the messages, print the failed Turns of the Owner through the Operator route, as the failures command does. A message that starts with 'model unavailable: ' makes the fake model answer HTTP 429."
      ),
      Flag.withDefault(false)
    ),
    modelRequest: Flag.Boolean("model-request").pipe(
      Flag.withDescription(
        "At the end, print the newest model request of the agent. It shows the model, the system text, and each row of the request. The rows are the Conversation history, the context blocks, the new input, and the steps of the Turn. Each text, tool call, and tool result is one line. Reviewer, style writer, and judge requests do not count."
      ),
      Flag.withDefault(false)
    ),
    mcp: Flag.Boolean("mcp").pipe(
      Flag.withDescription(
        "Start a fake MCP server, add the test-only MCP Connection for the Owner through the MCP Hub, and let the fake model find and read its tools. Use it with a message that starts with 'mcp: '."
      ),
      Flag.withDefault(false)
    ),
    mcpReworded: Flag.Boolean("mcp-reworded").pipe(
      Flag.withDescription(
        "After the Connections are added, the fake MCP server changes only the words of its tool descriptions. Use it with --mcp and a message that starts with 'mcp: ', to see the call run after one automatic re-pin."
      ),
      Flag.withDefault(false)
    ),
    approve: Flag.Boolean("approve").pipe(
      Flag.withDescription(
        "After the messages, press Approve or the first Choice on the newest message with such a button, wait for the answer, and print the fake MCP server calls before and after. Use it with --mcp and a message that starts with 'task: propose page: ', or with a message that starts with 'offer drop: ' or 'offer menu: '."
      ),
      Flag.withDefault(false)
    ),
    expireApprovals: Flag.Boolean("expire-approvals").pipe(
      Flag.withDescription(
        "Start the Worker with an Approval expiry of 2 seconds, so an Approval expires before the next message. Use it with --mcp and a message that starts with 'mcp-archive: ', then 'brief soon', to see the Brief name the expired Approval."
      ),
      Flag.withDefault(false)
    ),
  },
  ({
    contains,
    message,
    waitForLaterMessage,
    burst,
    forward,
    replyToPreviousReply,
    mcp,
    mcpReworded,
    approve,
    expireApprovals,
    review,
    failures: showFailures,
    modelRequest,
  }) =>
    requestReply({
      reviewAnswers: review.map(scriptedReviewOf),
      approve,
      expireApprovals,
      failures: showFailures,
      modelRequest,
      forward: Option.getOrUndefined(forward),
      replyToPreviousReply,
      contains: Option.getOrUndefined(contains),
      waitForLaterMessage,
      burst,
      mcp,
      mcpReworded,
      messages: message.length === 0 ? ["Hello agent"] : message,
    }).pipe(Effect.flatMap(Console.log))
).pipe(
  Command.withDescription(
    "Start the Worker locally with temporary storage, a fake Telegram API, and a fake model. Add an Owner, send a sample Telegram text message, and check that the last reply contains the text. No network."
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
    "Run the Eval Cases k times each against the real model through AI Gateway, with a fake Telegram API and temporary local storage, and report pass^k, failed checks, and tokens. It costs money: run it only with the repository owner's approval. Reads AI_GATEWAY_URL and AI_GATEWAY_TOKEN from the environment or .dev.vars."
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
    failures,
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
