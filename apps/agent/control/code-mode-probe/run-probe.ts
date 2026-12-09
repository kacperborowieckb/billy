import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, isStepCount, jsonSchema, tool } from "ai";

import { scoreRun } from "./check.ts";
import type { ProbeScore, ScriptRun } from "./check.ts";
import { ownerData } from "./owner-data.ts";
import { probeQuestions } from "./questions.ts";
import type { ProbeQuestion } from "./questions.ts";
import { referenceScripts } from "./reference-scripts.ts";
import { runInSandbox } from "./sandbox.ts";

interface ModelPrices {
  readonly input: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly output: number;
}

const pricesPerMillion: Readonly<Record<string, ModelPrices>> = {
  "anthropic/claude-haiku-5.5": {
    input: 0.1,
    cacheRead: 0.01,
    cacheWrite: 0.2,
    output: 0.5,
  },
  "anthropic/claude-sonnet-5.5": {
    input: 2,
    cacheRead: 0.1,
    cacheWrite: 4,
    output: 10,
  },
};

const apiDeclaration = readFileSync(
  new URL("api-declaration.txt", import.meta.url),
  "utf-8"
);

export const systemPrompt = `You are Billy, the Owner's personal assistant. Answer questions about the Owner's own data.

You have one tool, run_script. It runs a TypeScript script in a sandbox over a frozen, read-only snapshot of the Owner's data. The sandbox has no network, no file system, no imports, and no timers. The script can use only the \`api\` argument and plain JavaScript (Math, Date, JSON, Array, Map, Set, RegExp, Intl). console.log output comes back to you.

The script must declare \`async function run(api: Snapshot): Promise<ScriptResult>\`. It returns JSON. Return the numbers that answer the question, with clear keys, and the counts they rest on. Return { noData: "<reason>" } when the snapshot has no data that answers the question. Never invent data.

The snapshot API:

\`\`\`ts
${apiDeclaration}\`\`\`

Rules for the reply:
- Every number in the reply comes from a script result. Do not compute numbers in your head.
- Numbers from a script have the origin "model_code". Say in the reply that they were computed by a script, for example "Computed by a script:" in English or "Obliczone skryptem:" in Polish.
- Answer in the language of the question. Keep it short, like a text message.
- If the data does not exist, say so and give no number.`;

interface CaseRecord {
  readonly questionId: string;
  readonly model: string;
  readonly servedBy?: string;
  readonly attempt: number;
  readonly runs: readonly ScriptRun[];
  readonly reply: string;
  readonly score: ProbeScore;
  readonly usage: {
    readonly input: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
    readonly output: number;
    readonly firstCallInput: number;
  };
  readonly costUsd: number;
  readonly error?: string;
  readonly millis: number;
}

const anthropicModelIdOf = (model: string) =>
  model.replace(/^anthropic\//u, "").replaceAll(".", "-");

const gatewayModel = (model: string, url: string, token: string) =>
  createAnthropic({
    baseURL: url,
    authToken: token,
    headers: {
      "cf-aig-gateway-id": "assistant",
      "cf-aig-collect-log-payload": "false",
      "cf-aig-skip-cache": "true",
      "cf-aig-no-wholesale": "true",
    },
  }).languageModel(model);

const modelOf = (model: string) => {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (anthropicKey !== undefined) {
    return createAnthropic({ apiKey: anthropicKey }).languageModel(
      anthropicModelIdOf(model)
    );
  }
  const url = process.env.AI_GATEWAY_URL;
  const token = process.env.AI_GATEWAY_TOKEN;
  if (url === undefined || token === undefined) {
    throw new Error(
      "Set ANTHROPIC_API_KEY, or AI_GATEWAY_URL and AI_GATEWAY_TOKEN."
    );
  }
  return gatewayModel(model, url, token);
};

const costOf = (model: string, usage: CaseRecord["usage"]) => {
  const prices = pricesPerMillion[model];
  if (prices === undefined) {
    return 0;
  }
  return (
    (usage.input * prices.input +
      usage.cacheRead * prices.cacheRead +
      usage.cacheWrite * prices.cacheWrite +
      usage.output * prices.output) /
    1_000_000
  );
};

const runCase = async (
  question: ProbeQuestion,
  model: string,
  attempt: number
): Promise<CaseRecord> => {
  const started = Date.now();
  const runs: ScriptRun[] = [];
  const runScript = tool({
    description:
      "Run a read-only TypeScript script over the Owner's data snapshot and get its JSON result or error.",
    inputSchema: jsonSchema<{ code: string }>({
      type: "object",
      properties: {
        code: {
          type: "string",
          description:
            "The full script. It declares async function run(api: Snapshot).",
        },
      },
      required: ["code"],
      additionalProperties: false,
    }),
    execute: async ({ code }) => {
      const outcome = await runInSandbox(code, ownerData);
      runs.push(
        outcome.ok
          ? { code, ok: true, result: outcome.result }
          : { code, ok: false, error: outcome.error }
      );
      return outcome;
    },
  });
  try {
    const response = await generateText({
      model: modelOf(model),
      system: systemPrompt,
      prompt: question.text,
      tools: { run_script: runScript },
      stopWhen: isStepCount(5),
      maxOutputTokens: 16_000,
      maxRetries: 2,
      providerOptions: {
        anthropic: {
          effort: "medium",
          cacheControl: { type: "ephemeral", ttl: "1h" },
        },
      },
    });
    const servedBy = response.response.modelId;
    if (!servedBy.includes("claude")) {
      throw new Error(`Served by ${servedBy}, not a Claude model. Stopping.`);
    }
    const details = response.totalUsage.inputTokenDetails;
    const usage = {
      input: details?.noCacheTokens ?? response.totalUsage.inputTokens ?? 0,
      cacheRead: details?.cacheReadTokens ?? 0,
      cacheWrite: details?.cacheWriteTokens ?? 0,
      output: response.totalUsage.outputTokens ?? 0,
      firstCallInput: response.steps[0]?.usage.inputTokens ?? 0,
    };
    return {
      questionId: question.id,
      model,
      servedBy,
      attempt,
      runs,
      reply: response.text,
      score: scoreRun(question, runs, response.text),
      usage,
      costUsd: costOf(model, usage),
      millis: Date.now() - started,
    };
  } catch (error) {
    const usage = {
      input: 0,
      cacheRead: 0,
      cacheWrite: 0,
      output: 0,
      firstCallInput: 0,
    };
    return {
      questionId: question.id,
      model,
      attempt,
      runs,
      reply: "",
      score: scoreRun(question, runs, ""),
      usage,
      costUsd: 0,
      error: detailOf(error),
      millis: Date.now() - started,
    };
  }
};

const detailOf = (error: unknown) => {
  const fields = error as {
    statusCode?: number;
    responseBody?: string;
    url?: string;
    message?: string;
  };
  return `${fields.message ?? String(error)} status=${fields.statusCode} url=${fields.url} body=${fields.responseBody?.slice(0, 500)}`;
};

const inPool = async <Item, Output>(
  items: readonly Item[],
  size: number,
  work: (item: Item) => Promise<Output>
) => {
  const outputs: Output[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    const item = items[next];
    next += 1;
    if (item === undefined) {
      return;
    }
    outputs.push(await work(item));
    return worker();
  };
  await Promise.all(Array.from({ length: size }, worker));
  return outputs;
};

const referenceReplies: Readonly<Record<string, string>> = {
  q05: "Computed by a script: your mood is going up.",
  q11: "Obliczone skryptem: najsłabsza jest niedziela.",
};

const referenceFailure = async (question: ProbeQuestion) => {
  const code = referenceScripts[question.id] ?? "";
  const outcome = await runInSandbox(code, ownerData);
  const runs: ScriptRun[] = [
    outcome.ok
      ? { code, ok: true, result: outcome.result }
      : { code, ok: false, error: outcome.error },
  ];
  const score = scoreRun(
    question,
    runs,
    referenceReplies[question.id] ?? "Computed by a script."
  );
  return score.correct && score.scriptRan
    ? []
    : [`${question.id}: ${JSON.stringify(score)} ${JSON.stringify(outcome)}`];
};

const checkReferences = async () => {
  const failures = await Promise.all(probeQuestions.map(referenceFailure));
  return failures.flat();
};

const main = async () => {
  const { values } = parseArgs({
    options: {
      model: { type: "string", multiple: true },
      k: { type: "string", default: "3" },
      only: { type: "string", multiple: true },
      out: { type: "string" },
      parallel: { type: "string", default: "2" },
      "budget-usd": { type: "string", default: "5" },
      references: { type: "boolean", default: false },
      "prompt-size": { type: "boolean", default: false },
    },
  });
  if (values["prompt-size"]) {
    console.log(
      JSON.stringify({
        systemPromptChars: systemPrompt.length,
        apiDeclarationChars: apiDeclaration.length,
      })
    );
    return;
  }
  if (values.references) {
    const failures = await checkReferences();
    console.log(
      failures.length === 0
        ? `All ${probeQuestions.length} reference scripts pass.`
        : failures.join("\n")
    );
    process.exitCode = failures.length === 0 ? 0 : 1;
    return;
  }
  const models = values.model ?? [];
  const questions = probeQuestions.filter(
    (question) => values.only === undefined || values.only.includes(question.id)
  );
  const k = Number(values.k);
  const budget = Number(values["budget-usd"]);
  const out = values.out ?? "probe-results.json";
  const jobs = models.flatMap((model) =>
    questions.flatMap((question) =>
      Array.from({ length: k }, (_, attempt) => ({ model, question, attempt }))
    )
  );
  let spent = 0;
  const records = await inPool(
    jobs,
    Number(values.parallel),
    async ({ model, question, attempt }) => {
      if (spent >= budget) {
        throw new Error(`Budget of ${budget} USD reached.`);
      }
      const record = await runCase(question, model, attempt);
      spent += record.costUsd;
      console.log(
        `${record.model} ${record.questionId}#${record.attempt} correct=${record.score.correct} ran=${record.score.scriptRan} first=${record.score.firstScriptRan} api=${record.score.onlyApi} label=${record.score.labelled} $${record.costUsd.toFixed(4)} total=$${spent.toFixed(3)}${record.error === undefined ? "" : ` error=${record.error.slice(0, 200)}`}`
      );
      return record;
    }
  );
  mkdirSync(new URL(".", `file://${process.cwd()}/${out}`), {
    recursive: true,
  });
  writeFileSync(out, JSON.stringify({ systemPrompt, records }, null, 2));
  console.log(
    `Wrote ${records.length} records to ${out}. Spent about ${spent.toFixed(3)} USD.`
  );
};

await main();
