import type { JSONValue } from "ai";
import { Effect, Schema } from "effect";

import type { TurnTrust } from "../approval/turn-trust.ts";
import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import { callRunnerOf } from "../model-gateway/call-runner.ts";
import type { PendingToolCall } from "../model-gateway/model-step.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import type { ClosingResult } from "../personal-agent/step-closing.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { lastStepNote } from "./goal-job-instructions.ts";
import { goalJobReadToolsOf } from "./goal-job-tool-sets.ts";
import { fewestBytesOfRead } from "./goal-job-values.ts";
import { holdsPrivateText } from "./private-query-words.ts";
import type { KnownPrivateText } from "./private-query-words.ts";

export const privateQueryRefusal =
  "Code did not send this query, because it holds an email address, a phone number, or private words from the request. Search again with general words only.";

export const draftReadRefusal =
  "This job writes a draft and cannot search the web or read pages. Code refused this call. Finish with the draft.";

export const callNotInJobRefusal =
  "This job can only search the web, read pages, and write an answer. Code refused this call.";

const millisPerHour = 3_600_000;

const asJson = Schema.decodeUnknownSync(Schema.Json);

const decodeInput = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Unknown)
);

const decodeQuery = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ query: Schema.String }))
);

export interface GoalJobReads {
  readonly kind: GoalJobKind;
  readonly services: OwnerMessageToolServices;
  readonly eventId: string;
  readonly stepNumber: number;
  readonly trust: TurnTrust;
  readonly known: KnownPrivateText;
  readonly deadlineAtMillis: number;
  readonly bytesLeftFor: (toolName: string) => Effect.Effect<number>;
}

type ReadPrices = Pick<
  OwnerMessageToolServices["behavior"],
  | "webSearchCostUsd"
  | "browserRunHourCostUsd"
  | "pageReadTimeoutMillis"
  | "scriptRunCostUsd"
>;

const mostExpensivePageReadUsd = ({
  browserRunHourCostUsd,
  pageReadTimeoutMillis,
}: ReadPrices) =>
  (pageReadTimeoutMillis / millisPerHour) * browserRunHourCostUsd;

export const mostExpensiveReadUsd = (prices: ReadPrices) =>
  Math.max(
    ...Object.values(prices.webSearchCostUsd),
    mostExpensivePageReadUsd(prices)
  );

export const mostExpensiveDryRunUsd = (prices: ReadPrices) =>
  mostExpensivePageReadUsd(prices) + prices.scriptRunCostUsd;

const refusedResult = (
  call: PendingToolCall,
  output: JSONValue
): ClosingResult => ({ call, output, failed: true, failureIsToolError: true });

const sendsPrivateText = (
  { name, input }: PendingToolCall,
  known: KnownPrivateText
) =>
  name === searchWebToolName &&
  decodeQuery(input).pipe((decoded) =>
    decoded._tag === "Some"
      ? holdsPrivateText(decoded.value.query, known)
      : false
  );

export const goalJobReadResultOf = Effect.fnUntraced(
  function* goalJobReadResultOf(
    {
      kind,
      services,
      eventId,
      stepNumber,
      trust,
      known,
      deadlineAtMillis,
      bytesLeftFor,
    }: GoalJobReads,
    call: PendingToolCall
  ) {
    if (kind === "draft") {
      return refusedResult(call, draftReadRefusal);
    }
    if (sendsPrivateText(call, known)) {
      return refusedResult(call, privateQueryRefusal);
    }
    const maxReadBytes = yield* bytesLeftFor(call.name);
    if (maxReadBytes < fewestBytesOfRead) {
      return refusedResult(call, lastStepNote);
    }
    const input = decodeInput(call.input);
    if (input._tag === "None") {
      return refusedResult(call, callNotInJobRefusal);
    }
    const outcome = yield* callRunnerOf({
      tools: goalJobReadToolsOf(services, eventId, maxReadBytes),
      turnGate: { trust, approvalMode: "Unavailable" },
      deadlineAtMillis,
    })
      .run({
        toolCallId: call.callId,
        toolName: call.name,
        input: input.value,
        modelStepKey: stepNumber,
      })
      .pipe(
        Effect.catchTag("ToolFailed", ({ message }) =>
          Effect.succeed({ _tag: "Refused", reason: message } as const)
        )
      );
    if (outcome._tag !== "Ran") {
      return refusedResult(
        call,
        outcome._tag === "Refused" ? outcome.reason : callNotInJobRefusal
      );
    }
    trust.readToolResults([
      {
        toolCallId: call.callId,
        toolName: call.name,
        input: input.value,
        output: outcome.output,
      },
    ]);
    return {
      call,
      output: asJson(outcome.output) as JSONValue,
      failed: false,
    } satisfies ClosingResult;
  }
);
