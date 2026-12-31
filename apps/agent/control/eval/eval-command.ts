import { Console, Data, DateTime, Effect, Option } from "effect";

import { startLocalFakes } from "../local-fakes.ts";
import { localValue } from "../local-values.ts";
import { readCodeVersion, renderCodeVersion } from "./code-version.ts";
import type { EvalCase } from "./eval-case.ts";
import { loadEvalCases } from "./eval-cases.ts";
import { renderEvalPlan, renderEvalReport } from "./eval-report.ts";
import type { FakeTelegramApi } from "./eval-telegram.ts";
import { startLocalEvalAgent } from "./local-eval-agent.ts";
import type { ModelAccess } from "./local-eval-agent.ts";
import { casePassed, runEvalCase } from "./run-eval.ts";
import { writeRunLog } from "./run-log.ts";

export class ModelAccessMissing extends Data.TaggedError("ModelAccessMissing")<{
  readonly names: readonly string[];
}> {
  override get message() {
    return `Set ${this.names.join(" and ")} in the environment or in .dev.vars. This command calls the real model through AI Gateway.`;
  }
}

const modelAccessNames = ["AI_GATEWAY_URL", "AI_GATEWAY_TOKEN"] as const;

export const realModelAccess = Effect.suspend(() => {
  const url = localValue("AI_GATEWAY_URL");
  const token = localValue("AI_GATEWAY_TOKEN");
  return Option.isSome(url) && Option.isSome(token)
    ? Effect.succeed<ModelAccess>({
        aiGatewayUrl: url.value,
        aiGatewayToken: token.value,
      })
    : Effect.fail(
        new ModelAccessMissing({
          names: modelAccessNames.filter((name) =>
            Option.isNone(localValue(name))
          ),
        })
      );
});

export const runEval = ({
  cases,
  k,
  telegram,
  model,
  burstQuietMillis,
}: {
  readonly cases: readonly EvalCase[];
  readonly k: number;
  readonly telegram: FakeTelegramApi;
  readonly model: ModelAccess;
  readonly burstQuietMillis?: number;
}) =>
  startLocalEvalAgent({ telegram, model, burstQuietMillis }).pipe(
    Effect.flatMap((agent) =>
      Effect.all(cases.map((evalCase) => runEvalCase(agent, evalCase, k)))
    )
  );

export const runEvalCommand = Effect.fnUntraced(function* runEvalCommand({
  k,
  names,
}: {
  readonly k: number;
  readonly names: readonly string[];
}) {
  const startedAt = yield* DateTime.now;
  const codeVersion = yield* readCodeVersion();
  const cases = yield* loadEvalCases({ names });
  const model = yield* realModelAccess;
  yield* Console.log(renderEvalPlan(cases, k));
  const telegram = yield* startLocalFakes();
  const results = yield* runEval({ cases, k, telegram, model });
  yield* Console.log(
    [renderCodeVersion(codeVersion), renderEvalReport(results, k)].join("\n")
  );
  yield* Console.log(yield* writeRunLog({ results, codeVersion, startedAt }));
  return results.every(casePassed);
}, Effect.scoped);
