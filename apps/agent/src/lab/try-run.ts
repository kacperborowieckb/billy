import type { ModelMessage } from "ai";
import { Effect, Layer } from "effect";

import { ModelAttempts } from "../model-gateway/model-call-policy.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import type { ModelUnavailable } from "../model-gateway/model-unavailable.ts";
import { sentLimitsOf } from "../model-gateway/sent-limits.ts";
import type { ToolAbility } from "../model-gateway/tool-ability.ts";
import { sumUsage, UsageLedger } from "../model-gateway/usage-ledger.ts";
import { abilitiesInText } from "../personal-agent/abilities-list.ts";
import { definitionsToolHost } from "./definitions-tool-host.ts";
import { highestCallsOf } from "./highest-try-cost.ts";
import { sentMessagesOf } from "./sent-messages.ts";
import { triedModelProvider } from "./tried-model.ts";
import type { TriedRun, TriedStep } from "./try-schema.ts";
import type { SideOfMoment, TryWork } from "./try-work.ts";

type TriedAnswer = Omit<TriedRun, "momentIndex" | "side" | "run">;

const abilitiesIn = (texts: readonly string[]) =>
  new Map<string, ToolAbility>(
    texts.flatMap((text) => [...abilitiesInText(text)])
  );

const noUsageOfOwner = Layer.mock(UsageLedger, { record: () => Effect.void });

const partsWrittenIn = (messages: readonly ModelMessage[]) =>
  messages.flatMap((message) => {
    if (message.role !== "assistant") {
      return [];
    }
    return typeof message.content === "string"
      ? [{ type: "text" as const, text: message.content }]
      : message.content;
  });

const triedStepOf = ({ responseMessages }: ModelStep): TriedStep => {
  const parts = partsWrittenIn(responseMessages);
  const textOf = (type: "text" | "reasoning") =>
    parts.flatMap((part) => (part.type === type ? [part.text] : [])).join("\n");
  return {
    text: textOf("text"),
    reasoning: textOf("reasoning"),
    toolCalls: parts.flatMap((part) =>
      part.type === "tool-call"
        ? [{ name: part.toolName, input: JSON.stringify(part.input) ?? "null" }]
        : []
    ),
  };
};

const measuresOf = (steps: readonly ModelStep[]) => {
  const { inputTokens, cachedInputTokens, outputTokens, costUsd } = sumUsage(
    steps.map(({ usage }) => usage)
  );
  return {
    steps: steps.map(triedStepOf),
    modelCalls: steps.length,
    inputTokens: inputTokens ?? 0,
    cachedInputTokens: cachedInputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    costUsd: costUsd ?? null,
  };
};

const errorTextOf = ({ errorKind, cause }: ModelUnavailable) =>
  [
    errorKind.kind.replaceAll("_", " "),
    ...(errorKind.httpStatus === undefined
      ? []
      : [`HTTP ${errorKind.httpStatus}`]),
    cause instanceof Error ? cause.message : String(cause),
  ].join(", ");

export const runSideOnce = (
  { moment, routes, abilityTexts }: SideOfMoment,
  gateway: TryWork["gateway"],
  isStopped: () => boolean
): Effect.Effect<TriedAnswer> =>
  Effect.gen(function* runSideOnceEffect() {
    const { generate } = yield* ModelGateway;
    const reply = yield* generate({
      task: "reply",
      system: moment.system.content ?? "",
      messages: sentMessagesOf(moment),
      toolHost: definitionsToolHost({
        tools: moment.toolDefinitions.content ?? [],
        abilities: abilitiesIn(abilityTexts),
        isStopped,
      }),
      stepLimit: highestCallsOf(moment),
      ...sentLimitsOf(moment),
    });
    return {
      outcome: reply.reachedOutputLimit ? "cut_off" : "answered",
      error: null,
      ...measuresOf(reply.steps),
    } satisfies TriedAnswer;
  }).pipe(
    Effect.catchTags({
      StepLimitReached: ({ steps }) =>
        Effect.succeed<TriedAnswer>({
          outcome: "reached_call_limit",
          error: null,
          ...measuresOf(steps),
        }),
      ModelUnavailable: (failure) =>
        Effect.succeed<TriedAnswer>({
          outcome: "failed",
          error: errorTextOf(failure),
          ...measuresOf(failure.steps),
          modelCalls: failure.steps.length + 1,
        }),
    }),
    Effect.orDie,
    Effect.provide(
      ModelGateway.layer.pipe(
        Layer.provide([triedModelProvider(gateway, routes), noUsageOfOwner])
      )
    ),
    Effect.provideService(ModelAttempts, 1)
  );
