import { generateText, jsonSchema, tool as aiTool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { env } from "cloudflare:test";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { Effect, Exit, Layer, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { CallClass } from "../src/approval/call-class.ts";
import { noDecidingValues } from "../src/approval/deciding-values.ts";
import { approvalUnavailableRefusal } from "../src/approval/draft-approval.ts";
import { actionCallIdOf } from "../src/approval/proposal.ts";
import { blockedCallReason } from "../src/approval/tool-gate.ts";
import { fixedTurnTrust } from "../src/approval/turn-trust.ts";
import { agentTool } from "../src/model-gateway/agent-tool.ts";
import {
  aiGatewayHeaders,
  aiGatewayModelProvider,
  anthropicDefaultMaxOutputTokens,
} from "../src/model-gateway/ai-gateway.ts";
import {
  callRunnerOf,
  toolNotInTurnReason,
} from "../src/model-gateway/call-runner.ts";
import type { CallOutcome } from "../src/model-gateway/call-runner.ts";
import { inProcessToolHost } from "../src/model-gateway/in-process-tool-host.ts";
import { messagesReadOnce } from "../src/model-gateway/messages-read-once.ts";
import { ModelGateway } from "../src/model-gateway/model-gateway.ts";
import { ModelProvider } from "../src/model-gateway/model-provider.ts";
import type { ResolvedRoute } from "../src/model-gateway/model-provider.ts";
import { ModelRouteTableSchema } from "../src/model-gateway/model-routes.ts";
import type { ModelRouteTable } from "../src/model-gateway/model-routes.ts";
import type { ModelStep } from "../src/model-gateway/model-step.ts";
import type { TurnGate } from "../src/model-gateway/tool-approval.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { modelTasks } from "../src/personal-agent/storage-values.ts";
import { decodeTurnEnv } from "../src/personal-agent/turn-services.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import { fakeModel, fakePrices, resetFakes, scriptModel } from "./fakes.ts";
import { ownerTurnHost, ungatedSdkToolOf } from "./tool-hosts.ts";

const chatCompletion = {
  id: "chatcmpl-1",
  object: "chat.completion",
  created: 1_794_000_000,
  model: "anthropic/claude-sonnet-5-5",
  choices: [
    {
      index: 0,
      message: { role: "assistant", content: "Hi there" },
      finish_reason: "stop",
    },
  ],
  usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 },
};

const anthropicMessage = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-sonnet-5-5",
  content: [{ type: "text", text: "Hi there" }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: {
    input_tokens: 10,
    output_tokens: 2,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 9000,
  },
};

const flash = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";

const openAiRoutes: ModelRouteTable = {
  primary: {
    format: "openai",
    model: flash,
    reasoningEffort: "high",
    prices: fakePrices,
  },
  secondary: {
    format: "openai",
    model: flash,
    reasoningEffort: "high",
    prices: fakePrices,
  },
  reviewer: {
    format: "openai",
    model: flash,
    reasoningEffort: "high",
    prices: fakePrices,
  },
  tasks: env.MODEL_ROUTES.tasks,
};

useFakeClock();

describe("Model Gateway transport", () => {
  it("calls the model through the AI Gateway with the Owner Id metadata and no stored bodies", async () => {
    const requests: Request[] = [];
    const recordingFetch = (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Promise.resolve(Response.json(chatCompletion));
    };
    const provider = aiGatewayModelProvider(
      {
        url: "https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1",
        gatewayId: "assistant",
        routes: {
          primary: {
            format: "openai",
            model: "anthropic/claude-sonnet-5-5",
            reasoningEffort: "none",
            prices: fakePrices,
          },
          secondary: {
            format: "openai",
            model: "anthropic/claude-opus-5-5",
            reasoningEffort: "low",
            prices: fakePrices,
          },
          reviewer: {
            format: "openai",
            model: "anthropic/claude-opus-5-5",
            reasoningEffort: "medium",
            prices: fakePrices,
          },
          tasks: {
            reply: "primary",
            scheduled_task: "primary",
            proactive: "primary",
            eval_judge: "secondary",
            compaction: "primary",
            auto_review: "reviewer",
            style_writer: "secondary",
            memory_review: "secondary",
            outcome_review: "secondary",
            goal_planning: "secondary",
            reminder_check: "secondary",
            quiet_look: "secondary",
            goal_job: "secondary",
            background_job: "secondary",
            trigger: "secondary",
            file_extract: "primary",
          },
        },
        fetch: recordingFetch,
      },
      { token: "gateway-token", billing: "unified-billing" },
      OwnerIdSchema.make("owner-7")
    );

    const [reply] = await Effect.runPromise(
      ModelProvider.pipe(
        Effect.flatMap((models) =>
          Effect.promise(async () => [
            await generateText({
              model: models.route("reply").model,
              instructions: "You are Billy.",
              prompt: "Hi",
            }),
            await generateText({
              model: models.route("eval_judge").model,
              prompt: "Hi",
            }),
          ])
        ),
        Effect.provide(provider)
      )
    );

    expect(reply?.text).toBe("Hi there");
    const [request, judgeRequest] = requests;
    expect(request?.url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1/chat/completions"
    );
    expect(request?.headers.get("Authorization")).toBe("Bearer gateway-token");
    expect(request?.headers.get("cf-aig-gateway-id")).toBe("assistant");
    expect(request?.headers.get("cf-aig-metadata")).toBe(
      JSON.stringify({ ownerId: "owner-7" })
    );
    expect(request?.headers.get("cf-aig-collect-log-payload")).toBe("false");
    expect(request?.headers.has("cf-aig-no-wholesale")).toBe(false);
    for (const sent of requests) {
      expect(sent.headers.get("cf-aig-skip-cache")).toBe("true");
      expect(sent.headers.has("x-session-affinity")).toBe(true);
    }
    expect(await request?.json()).toEqual({
      model: "anthropic/claude-sonnet-5-5",
      reasoning_effort: "none",
      messages: [
        { role: "system", content: "You are Billy." },
        { role: "user", content: "Hi" },
      ],
    });
    expect(await judgeRequest?.json()).toMatchObject({
      model: "anthropic/claude-opus-5-5",
      reasoning_effort: "low",
    });
  });

  it("sends one opaque session affinity id for each Owner, for the main Conversation and the Side Sessions", async () => {
    const requests: Request[] = [];
    const recordingFetch = (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Promise.resolve(Response.json(chatCompletion));
    };
    const turnOf = (ownerId: string, task: "reply" | "scheduled_task") =>
      ModelProvider.pipe(
        Effect.flatMap((models) =>
          Effect.promise(() =>
            generateText({ model: models.route(task).model, prompt: "Hi" })
          )
        ),
        Effect.provide(
          aiGatewayModelProvider(
            {
              url: "https://gateway.example/compat",
              gatewayId: "assistant",
              routes: openAiRoutes,
              fetch: recordingFetch,
            },
            { token: "gateway-token", billing: "unified-billing" },
            OwnerIdSchema.make(ownerId)
          )
        )
      );

    await Effect.runPromise(
      Effect.all([
        turnOf("owner-7", "reply"),
        turnOf("owner-7", "reply"),
        turnOf("owner-7", "scheduled_task"),
        turnOf("owner-8", "reply"),
      ])
    );

    const affinities = requests.map((request) =>
      request.headers.get("x-session-affinity")
    );
    const [firstTurn, secondTurn, sideSession, otherOwner] = affinities;
    expect(affinities).toHaveLength(4);
    expect(firstTurn).toMatch(/^[0-9a-f]{64}$/u);
    expect(secondTurn).toBe(firstTurn);
    expect(sideSession).toBe(firstTurn);
    expect(otherOwner).not.toBe(firstTurn);
    expect(firstTurn).not.toContain("owner-7");
    expect(otherOwner).not.toContain("owner-8");
    for (const request of requests) {
      expect(request.headers.get("cf-aig-skip-cache")).toBe("true");
    }
  });

  it("calls a Claude route in the Anthropic format, with a cache breakpoint for one hour at the end of the system text and at the end of the request, and its effort", async () => {
    const requests: Request[] = [];
    const recordingFetch = (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Promise.resolve(Response.json(anthropicMessage));
    };
    const claude = {
      format: "anthropic",
      model: "anthropic/claude-sonnet-5.5",
      reasoningEffort: "medium",
      prices: fakePrices,
    } as const;
    const provider = aiGatewayModelProvider(
      {
        url: "https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1",
        gatewayId: "assistant",
        routes: {
          ...env.MODEL_ROUTES,
          primary: claude,
        },
        fetch: recordingFetch,
      },
      { token: "gateway-token", billing: "byok" },
      OwnerIdSchema.make("owner-7")
    );

    const reply = await Effect.runPromise(
      ModelProvider.pipe(
        Effect.flatMap((models) =>
          Effect.promise(() =>
            generateText({
              model: models.route("reply").model,
              instructions: "You are Billy.",
              prompt: "Hi",
            })
          )
        ),
        Effect.provide(provider)
      )
    );

    expect(reply.text).toBe("Hi there");
    expect(reply.usage.inputTokenDetails.cacheReadTokens).toBe(9000);
    const [request] = requests;
    expect(request?.url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1/messages"
    );
    expect(request?.headers.get("Authorization")).toBe("Bearer gateway-token");
    expect(request?.headers.has("x-api-key")).toBe(false);
    expect(request?.headers.get("cf-aig-gateway-id")).toBe("assistant");
    expect(request?.headers.get("cf-aig-no-wholesale")).toBe("true");
    expect(request?.headers.get("cf-aig-skip-cache")).toBe("true");
    expect(request?.headers.has("x-session-affinity")).toBe(true);
    const body = await request?.json();
    expect(body).toMatchObject({
      model: "anthropic/claude-sonnet-5.5",
      max_tokens: anthropicDefaultMaxOutputTokens,
      cache_control: { type: "ephemeral", ttl: "1h" },
      system: [
        {
          type: "text",
          text: "You are Billy.",
          cache_control: { type: "ephemeral", ttl: "1h" },
        },
      ],
      messages: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
      output_config: { effort: "medium" },
    });
    expect(body).not.toHaveProperty("temperature");
  });

  it("writes no cache for messages that only one call reads, and keeps the cache of the system text", async () => {
    const bodies: unknown[] = [];
    const recordingFetch = async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      bodies.push(await new Request(input, init).json());
      return Response.json(anthropicMessage);
    };
    const provider = aiGatewayModelProvider(
      {
        url: "https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1",
        gatewayId: "assistant",
        routes: env.MODEL_ROUTES,
        fetch: recordingFetch,
      },
      { token: "gateway-token", billing: "byok" },
      OwnerIdSchema.make("owner-7")
    );

    await Effect.runPromise(
      ModelProvider.pipe(
        Effect.flatMap((models) =>
          Effect.promise(() =>
            generateText({
              model: models.route("background_job").model,
              instructions: "You are Billy.",
              prompt: "Hi",
              providerOptions: messagesReadOnce,
            })
          )
        ),
        Effect.provide(provider)
      )
    );

    const [body] = bodies;
    expect(body).not.toHaveProperty("cache_control");
    expect(body).toMatchObject({
      system: [{ cache_control: { type: "ephemeral", ttl: "1h" } }],
      output_config: { effort: "medium" },
    });
  });

  const messagesBodyAfterLoad = async (
    primary: ModelRouteTable["primary"],
    offered: readonly string[]
  ) => {
    const requests: Request[] = [];
    const provider = aiGatewayModelProvider(
      {
        url: "https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1",
        gatewayId: "assistant",
        routes: { ...env.MODEL_ROUTES, primary },
        fetch: (input: RequestInfo | URL, init?: RequestInit) => {
          requests.push(new Request(input, init));
          return Promise.resolve(
            Response.json(
              primary.format === "anthropic"
                ? anthropicMessage
                : { choices: [{ message: { role: "assistant", content: "" } }] }
            )
          );
        },
      },
      { token: "gateway-token", billing: "byok" },
      OwnerIdSchema.make("owner-7")
    );
    await Effect.runPromise(
      Effect.gen(function* afterLoad() {
        const route = (yield* ModelProvider).route("reply");
        const deferral = route.supportsToolReferences
          ? { providerOptions: { anthropic: { deferLoading: true } } }
          : {};
        yield* Effect.promise(() =>
          generateText({
            model: route.model,
            tools: {
              react: aiTool({ inputSchema: jsonSchema({ type: "object" }) }),
              ...Object.fromEntries(
                offered.map((name) => [
                  name,
                  aiTool({
                    inputSchema: jsonSchema({ type: "object" }),
                    ...deferral,
                  }),
                ])
              ),
            },
            messages: [
              { role: "user", content: "Set my Quiet Hours." },
              {
                role: "assistant",
                content: [
                  {
                    type: "tool-call",
                    toolCallId: "call-1",
                    toolName: "load_tools",
                    input: { names: ["Settings"] },
                  },
                ],
              },
              {
                role: "tool",
                content: [
                  {
                    type: "tool-result",
                    toolCallId: "call-1",
                    toolName: "load_tools",
                    output: { type: "json", value: storedLoad },
                  },
                ],
              },
            ],
          })
        );
      }).pipe(Effect.provide(provider))
    );
    return requests[0]?.json<{
      tools: Record<string, unknown>[];
      messages: { content: unknown }[];
    }>();
  };

  const storedLoad = {
    loaded: [
      { tool: "list_schedules", by: "group" },
      { tool: "cancel_schedule", by: "group" },
    ],
  };

  const claudeRoute = {
    format: "anthropic",
    model: "anthropic/claude-haiku-5.5",
    reasoningEffort: "medium",
    prices: fakePrices,
  } as const;

  it("defers each Deferred tool on a Claude route and sends a stored load as references to the tools of this request", async () => {
    const all = await messagesBodyAfterLoad(claudeRoute, [
      "list_schedules",
      "cancel_schedule",
    ]);
    const oneGone = await messagesBodyAfterLoad(claudeRoute, [
      "list_schedules",
    ]);

    expect(
      all?.tools.map(({ name, defer_loading: deferred }) => [name, deferred])
    ).toEqual([
      ["react", undefined],
      ["list_schedules", true],
      ["cancel_schedule", true],
    ]);
    expect(all?.messages.at(-1)?.content).toEqual([
      {
        type: "tool_result",
        tool_use_id: "call-1",
        content: [
          { type: "tool_reference", tool_name: "list_schedules" },
          { type: "tool_reference", tool_name: "cancel_schedule" },
        ],
      },
    ]);
    expect(oneGone?.messages.at(-1)?.content).toMatchObject([
      { content: [{ type: "tool_reference", tool_name: "list_schedules" }] },
    ]);
  });

  it("sends a stored load as text on a route with no support for references, and defers nothing", async () => {
    const rolledBack = await messagesBodyAfterLoad(
      { ...claudeRoute, toolReferences: false },
      ["list_schedules", "cancel_schedule"]
    );
    const openAi = await messagesBodyAfterLoad(
      {
        format: "openai",
        model: "@cf/some/model",
        reasoningEffort: "none",
        prices: fakePrices,
      },
      ["list_schedules", "cancel_schedule"]
    );

    expect(rolledBack?.messages.at(-1)?.content).toMatchObject([
      { type: "tool_result", content: JSON.stringify(storedLoad) },
    ]);
    expect(openAi?.messages.at(-1)?.content).toBe(JSON.stringify(storedLoad));
    expect(JSON.stringify([rolledBack, openAi])).not.toContain("defer");
    expect(JSON.stringify([rolledBack, openAi])).not.toContain(
      "tool_reference"
    );
  });

  it("gives Anthropic only tool call ids of letters, digits, _, and -, also for an approved call of a Batch", async () => {
    const requests: Request[] = [];
    const recordingFetch = (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Promise.resolve(Response.json(anthropicMessage));
    };
    const provider = aiGatewayModelProvider(
      {
        url: "https://api.cloudflare.com/client/v4/accounts/account-1/ai/v1",
        gatewayId: "assistant",
        routes: {
          ...env.MODEL_ROUTES,
          primary: {
            format: "anthropic",
            model: "anthropic/claude-haiku-5.5",
            reasoningEffort: "medium",
            prices: fakePrices,
          },
        },
        fetch: recordingFetch,
      },
      { token: "gateway-token", billing: "byok" },
      OwnerIdSchema.make("owner-7")
    );
    const batchCallId = actionCallIdOf("DJgZEcQT5YXL", 0);
    const input = { url: "https://shop.example/products/kettle-k200" };

    await Effect.runPromise(
      ModelProvider.pipe(
        Effect.flatMap((models) =>
          Effect.promise(() =>
            generateText({
              model: models.route("reply").model,
              messages: [
                { role: "user", content: "The Owner approved it." },
                {
                  role: "assistant",
                  content: [
                    {
                      type: "tool-call",
                      toolCallId: batchCallId,
                      toolName: "read_page",
                      input,
                    },
                  ],
                },
                {
                  role: "tool",
                  content: [
                    {
                      type: "tool-result",
                      toolCallId: batchCallId,
                      toolName: "read_page",
                      output: { type: "text", value: "Price: 899 PLN" },
                    },
                  ],
                },
              ],
            })
          )
        ),
        Effect.provide(provider)
      )
    );

    const body = await requests[0]?.json();
    expect(body).toMatchObject({
      messages: [
        { role: "user" },
        {
          role: "assistant",
          content: [{ type: "tool_use", id: "DJgZEcQT5YXL_0", input }],
        },
        {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "DJgZEcQT5YXL_0" }],
        },
      ],
    });
  });

  it("gives each Model Task its configured route", () => {
    const configuredRoutes: ModelRouteTable = env.MODEL_ROUTES;
    const decoded = Schema.decodeUnknownSync(ModelRouteTableSchema)(
      configuredRoutes
    );
    const haiku = {
      format: "anthropic",
      model: "anthropic/claude-haiku-5.5",
      reasoningEffort: "medium",
      prices: env.MODEL_ROUTES.primary.prices,
    };
    const sonnet = {
      format: "anthropic",
      model: "anthropic/claude-sonnet-5.5",
      reasoningEffort: "medium",
      prices: env.MODEL_ROUTES.secondary.prices,
    };

    expect(
      Object.fromEntries(
        modelTasks.map((task) => [task, decoded[decoded.tasks[task]]])
      )
    ).toStrictEqual({
      reply: haiku,
      scheduled_task: sonnet,
      proactive: sonnet,
      eval_judge: sonnet,
      compaction: haiku,
      auto_review: sonnet,
      style_writer: sonnet,
      memory_review: sonnet,
      outcome_review: sonnet,
      goal_planning: sonnet,
      reminder_check: sonnet,
      quiet_look: sonnet,
      goal_job: sonnet,
      background_job: sonnet,
      trigger: sonnet,
      file_extract: haiku,
    });
    expect(decoded.tasks).toStrictEqual({
      reply: "primary",
      scheduled_task: "secondary",
      proactive: "secondary",
      eval_judge: "secondary",
      compaction: "primary",
      auto_review: "reviewer",
      style_writer: "secondary",
      memory_review: "secondary",
      outcome_review: "secondary",
      goal_planning: "secondary",
      reminder_check: "secondary",
      quiet_look: "secondary",
      goal_job: "secondary",
      background_job: "secondary",
      trigger: "secondary",
      file_extract: "primary",
    });
  });

  it("refuses a route table with no row for a Model Task", async () => {
    const { eval_judge: _judge, ...tasksWithoutJudge } = env.MODEL_ROUTES.tasks;
    const error = await Effect.runPromise(
      Effect.flip(
        decodeTurnEnv({
          ...env,
          AI_GATEWAY_URL: "https://gateway.example",
          MODEL_ROUTES: { ...env.MODEL_ROUTES, tasks: tasksWithoutJudge },
        } as unknown as Env)
      )
    );

    expect(error.names).toStrictEqual(["MODEL_ROUTES"]);
  });

  it("blocks the Unified Billing fallback when the billing mode is BYOK", () => {
    const headers = aiGatewayHeaders(
      "assistant",
      { token: "gateway-token", billing: "byok" },
      {
        ownerId: OwnerIdSchema.make("owner-7"),
        sessionAffinity: "session-affinity-of-owner-7",
      }
    );

    expect(headers["cf-aig-no-wholesale"]).toBe("true");
  });

  it("names the missing configuration without its values", async () => {
    const exit = await Effect.runPromiseExit(decodeTurnEnv(env));

    expect(Exit.isFailure(exit)).toBe(true);
    const failure = JSON.stringify(exit);
    expect(failure).toContain("AI_GATEWAY_URL");
    expect(failure).not.toContain(env.AI_GATEWAY_TOKEN);
    expect(failure).not.toContain(env.TELEGRAM_BOT_TOKEN);
  });

  it("gives the text tokens of a reply apart from the thinking only when the provider reports thinking tokens", async () => {
    const requests: Request[] = [];
    const replyWithUsage = (usage: object) =>
      Effect.runPromise(
        ModelGateway.pipe(
          Effect.flatMap((models) =>
            models.generate({
              task: "compaction",
              system: "Summarize.",
              messages: [{ role: "user", content: "Hi" }],
              stepLimit: 1,
              maxOutputTokens: 8000,
            })
          ),
          Effect.provide(
            gatewayOver(
              aiGatewayModelProvider(
                {
                  url: "https://gateway.example/compat",
                  gatewayId: "assistant",
                  routes: openAiRoutes,
                  fetch: (input, init) => {
                    requests.push(new Request(input, init));
                    return Promise.resolve(
                      Response.json({ ...chatCompletion, usage })
                    );
                  },
                },
                { token: "gateway-token", billing: "unified-billing" },
                OwnerIdSchema.make("owner-7")
              )
            )
          )
        )
      );
    const tokens = {
      prompt_tokens: 10,
      completion_tokens: 1500,
      total_tokens: 1510,
    };

    const reported = await replyWithUsage({
      ...tokens,
      completion_tokens_details: { reasoning_tokens: 1200 },
    });
    const unreported = await replyWithUsage(tokens);

    expect(reported.textTokensApartFromReasoning).toBe(300);
    expect(reported.usage.outputTokens).toBe(1500);
    expect(unreported.textTokensApartFromReasoning).toBeUndefined();
    expect(await requests[0]?.json()).toMatchObject({
      max_tokens: 8000,
      reasoning_effort: "high",
    });
  });

  it("records the start of each model call, not its end, as the time of the step", async () => {
    const callDelayMillis = 300;
    const callStarts: number[] = [];
    const slowModel = new MockLanguageModelV4({
      doGenerate: async () => {
        callStarts.push(Date.now());
        await Effect.runPromise(Effect.sleep(callDelayMillis));
        return {
          content: [{ type: "text", text: "Hi there" }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: {
              total: 10,
              noCache: 10,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: { total: 2, text: 2, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });

    const reply = await advanceWhile(
      Effect.runPromise(
        ModelGateway.pipe(
          Effect.flatMap((models) =>
            models.generate({
              task: "reply",
              system: "Be brief.",
              messages: [{ role: "user", content: "Hi" }],
              stepLimit: 1,
            })
          ),
          Effect.provide(gatewayWith(slowModel))
        )
      )
    );
    const finishedAt = Date.now();

    const [callStart] = callStarts;
    const [step] = reply.steps;
    expect(step?.calledAtMillis).toBeLessThanOrEqual(callStart ?? 0);
    expect(step?.calledAtMillis).toBeLessThanOrEqual(
      finishedAt - callDelayMillis
    );
  });

  it("records the start of the attempt that succeeded after a retry", async () => {
    const callStarts: number[] = [];
    const flakyModel = new MockLanguageModelV4({
      doGenerate: () => {
        callStarts.push(Date.now());
        if (callStarts.length === 1) {
          return Promise.reject(new Error("The model provider is down"));
        }
        return Promise.resolve({
          content: [{ type: "text", text: "Hi there" }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: {
              total: 10,
              noCache: 10,
              cacheRead: 0,
              cacheWrite: 0,
            },
            outputTokens: { total: 2, text: 2, reasoning: 0 },
          },
          warnings: [],
        });
      },
    });

    const reply = await advanceWhile(
      Effect.runPromise(
        ModelGateway.pipe(
          Effect.flatMap((models) =>
            models.generate({
              task: "reply",
              system: "Be brief.",
              messages: [{ role: "user", content: "Hi" }],
              stepLimit: 1,
            })
          ),
          Effect.provide(gatewayWith(flakyModel))
        )
      )
    );

    const [firstAttempt, secondAttempt] = callStarts;
    expect(callStarts).toHaveLength(2);
    expect(reply.steps[0]?.calledAtMillis).toBeGreaterThan(firstAttempt ?? 0);
    expect(reply.steps[0]?.calledAtMillis).toBeLessThanOrEqual(
      secondAttempt ?? 0
    );
  });

  it("does not repeat a successful model call when the usage write fails", async () => {
    resetFakes();
    const failingLedger = Layer.succeed(UsageLedger, {
      record: () =>
        Effect.fail(
          new EffectDrizzleQueryError({
            query: "insert",
            params: undefined,
            cause: "disk full",
          })
        ),
      recordToolCost: () => Effect.void,
      addToolCost: () => Effect.void,
      read: Effect.succeed([]),
      tokensSpent: () => Effect.succeed(0),
      costSpentUsd: () => Effect.succeed(0),
      selfStartedCostSpentUsd: () => Effect.succeed(0),
      ownerCostSpentUsd: () => Effect.succeed(0),
      eventPrefixCostUsd: () => Effect.succeed(0),
    });
    const gateway = ModelGateway.layer.pipe(
      Layer.provide(failingLedger),
      Layer.provide(
        Layer.succeed(ModelProvider, {
          route: () => ({
            model: fakeModel,
            reasoningEffort: "none",
            prices: fakePrices,
            supportsToolReferences: false,
          }),
        })
      )
    );

    const exit = await Effect.runPromiseExit(
      ModelGateway.pipe(
        Effect.flatMap((models) =>
          models.generate({
            task: "reply",
            system: "Be brief.",
            messages: [{ role: "user", content: "Hi" }],
            stepLimit: 4,
          })
        ),
        Effect.provide(gateway)
      )
    );

    expect(Exit.isFailure(exit)).toBe(true);
    expect(fakeModel.doGenerateCalls).toHaveLength(1);
  });
});

const gatewayOver = (provider: Layer.Layer<ModelProvider>) =>
  ModelGateway.layer.pipe(
    Layer.provide(
      Layer.succeed(UsageLedger, {
        record: () => Effect.void,
        recordToolCost: () => Effect.void,
        addToolCost: () => Effect.void,
        read: Effect.succeed([]),
        tokensSpent: () => Effect.succeed(0),
        costSpentUsd: () => Effect.succeed(0),
        selfStartedCostSpentUsd: () => Effect.succeed(0),
        ownerCostSpentUsd: () => Effect.succeed(0),
        eventPrefixCostUsd: () => Effect.succeed(0),
      })
    ),
    Layer.provide(provider)
  );

const gatewayWith = (model: ResolvedRoute["model"]) =>
  gatewayOver(
    Layer.succeed(ModelProvider, {
      route: () => ({
        model,
        reasoningEffort: "none",
        prices: fakePrices,
        supportsToolReferences: false,
      }),
    })
  );

const fakeModelGateway = gatewayWith(fakeModel);

const WordInput = z.object({ word: z.string() });

const isWordInput = (value: unknown): value is z.infer<typeof WordInput> =>
  WordInput.safeParse(value).success;

const keepWordTool = (
  kept: string[],
  callClass: CallClass,
  callClassOf?: (input: z.infer<typeof WordInput>) => CallClass
) =>
  agentTool({
    description: "Keep a word",
    inputSchema: WordInput,
    callClass,
    decidingValues: noDecidingValues,
    approvalSummary: {
      isInput: isWordInput,
      of: ({ word }) => Effect.succeed(`Keep the word "${word}"`),
    },
    ...(callClassOf === undefined
      ? {}
      : { callClassOfInput: { isInput: isWordInput, of: callClassOf } }),
    execute: ({ word }) =>
      Effect.sync(() => {
        kept.push(word);
        return { kept: word };
      }),
  });

const toolOutputsSentToModel = () =>
  fakeModel.doGenerateCalls.flatMap((call) =>
    call.prompt.flatMap((message) =>
      message.role === "tool"
        ? message.content.flatMap((part) =>
            part.type === "tool-result" ? [part.output] : []
          )
        : []
    )
  );

const approvalPartsOf = (steps: readonly ModelStep[]) =>
  steps
    .flatMap((step) => step.responseMessages)
    .flatMap((message): readonly { readonly type: string }[] =>
      typeof message.content === "string" ? [] : message.content
    )
    .filter(
      (part) =>
        part.type === "tool-approval-request" ||
        part.type === "tool-approval-response"
    );

describe("The gate in the Model Gateway", () => {
  it.each([
    { name: "a blocked tool", callClass: "Blocked" as const },
    {
      name: "a tool raised to blocked by its input",
      callClass: "Lasting" as const,
      callClassOfInput: ({ word }: { readonly word: string }) =>
        word === "secret" ? ("Blocked" as const) : ("Lasting" as const),
    },
  ])(
    "never runs $name and gives the model the reason",
    async ({ callClass, callClassOfInput }) => {
      resetFakes();
      scriptModel([
        { callTool: "keep_word", input: { word: "secret" } },
        { say: "I cannot keep that word." },
      ]);
      const kept: string[] = [];
      const tool = keepWordTool(kept, callClass, callClassOfInput);

      const reply = await Effect.runPromise(
        ModelGateway.pipe(
          Effect.flatMap((models) =>
            models.generate({
              task: "reply",
              system: "Be brief.",
              messages: [{ role: "user", content: "Keep secret" }],
              toolHost: ownerTurnHost({ keep_word: tool }),
              stepLimit: 4,
            })
          ),
          Effect.provide(fakeModelGateway)
        )
      );

      expect(kept).toEqual([]);
      expect(reply.text).toBe("I cannot keep that word.");
      expect(reply.endedWith).toEqual([]);
      expect(reply.steps[0]?.toolCalls).toEqual([
        expect.objectContaining({
          name: "keep_word",
          output: blockedCallReason,
          failed: true,
        }),
      ]);
      expect(toolOutputsSentToModel()).toEqual([
        { type: "execution-denied", reason: blockedCallReason },
      ]);
      expect(approvalPartsOf(reply.steps)).toEqual([]);
    }
  );

  it("never runs a blocked tool with input that is not JSON, and gives the model the reason", async () => {
    const kept: string[] = [];
    const usage = {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    };
    let modelCalls = 0;
    const brokenJsonModel = new MockLanguageModelV4({
      doGenerate: () => {
        modelCalls += 1;
        return Promise.resolve(
          modelCalls === 1
            ? {
                content: [
                  {
                    type: "tool-call",
                    toolCallId: "call-broken",
                    toolName: "keep_word",
                    input: '{"word": "sec',
                  },
                ],
                finishReason: { unified: "tool-calls", raw: "tool_calls" },
                usage,
                warnings: [],
              }
            : {
                content: [{ type: "text", text: "I cannot keep that word." }],
                finishReason: { unified: "stop", raw: "stop" },
                usage,
                warnings: [],
              }
        );
      },
    });

    await Effect.runPromise(
      ModelGateway.pipe(
        Effect.flatMap((models) =>
          models.generate({
            task: "reply",
            system: "Be brief.",
            messages: [{ role: "user", content: "Keep secret" }],
            toolHost: ownerTurnHost({
              keep_word: keepWordTool(kept, "Blocked"),
            }),
            stepLimit: 4,
          })
        ),
        Effect.provide(gatewayWith(brokenJsonModel))
      )
    );

    const toolOutputs = brokenJsonModel.doGenerateCalls.flatMap((call) =>
      call.prompt.flatMap((message) =>
        message.role === "tool"
          ? message.content.flatMap((part) =>
              part.type === "tool-result" ? [part.output] : []
            )
          : []
      )
    );
    expect(kept).toEqual([]);
    expect(toolOutputs).toEqual([
      { type: "execution-denied", reason: blockedCallReason },
    ]);
  });

  it("records the cost of a step from its tokens, with each kind of token at its own price", async () => {
    const pricedModel = new MockLanguageModelV4({
      doGenerate: () =>
        Promise.resolve({
          content: [{ type: "text", text: "Hi" }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: {
              total: 1000,
              noCache: 100,
              cacheRead: 800,
              cacheWrite: 100,
            },
            outputTokens: { total: 50, text: 50, reasoning: 0 },
          },
          warnings: [],
        }),
    });

    const reply = await Effect.runPromise(
      ModelGateway.pipe(
        Effect.flatMap((models) =>
          models.generate({
            task: "reply",
            system: "Be brief.",
            messages: [{ role: "user", content: "Hi" }],
            stepLimit: 1,
          })
        ),
        Effect.provide(gatewayWith(pricedModel))
      )
    );

    expect(reply.usage.costUsd).toBeCloseTo(1.18e-3, 10);
  });

  it("never runs the work of a blocked tool, even when execute is called without the gate", async () => {
    const kept: string[] = [];
    const blocked = keepWordTool(kept, "Blocked");
    const sdkTool = await ungatedSdkToolOf("keep_word", blocked);
    const execute = sdkTool?.execute;

    await expect(
      Promise.resolve(
        execute?.(
          { word: "secret" },
          { toolCallId: "call-1", messages: [], context: {} }
        )
      )
    ).rejects.toThrow(blockedCallReason);
    expect(kept).toEqual([]);
  });

  it("stops a Lasting call also in an owner Turn", async () => {
    resetFakes();
    scriptModel([
      { callTool: "keep_word", input: { word: "milk" } },
      { say: "Kept." },
    ]);
    const kept: string[] = [];

    await Effect.runPromise(
      ModelGateway.pipe(
        Effect.flatMap((models) =>
          models.generate({
            task: "reply",
            system: "Be brief.",
            messages: [{ role: "user", content: "Keep milk" }],
            toolHost: ownerTurnHost({
              keep_word: keepWordTool(kept, "Lasting"),
            }),
            stepLimit: 4,
          })
        ),
        Effect.provide(fakeModelGateway)
      )
    );

    expect(kept).toEqual([]);
  });

  it("stops a change call in an untrusted Turn before it runs, and returns its decoded input for Approval", async () => {
    resetFakes();
    scriptModel([
      { callTool: "keep_word", input: { word: "milk" } },
      { say: "Kept." },
    ]);
    const kept: string[] = [];

    const reply = await Effect.runPromise(
      ModelGateway.pipe(
        Effect.flatMap((models) =>
          models.generate({
            task: "reply",
            system: "Be brief.",
            messages: [{ role: "user", content: "Keep milk" }],
            toolHost: inProcessToolHost({
              tools: { keep_word: keepWordTool(kept, "Lasting") },
              turnGate: {
                trust: fixedTurnTrust("untrusted"),
                approvalMode: "AskOwner",
              },
            }),
            stepLimit: 4,
          })
        ),
        Effect.provide(fakeModelGateway)
      )
    );

    expect(kept).toEqual([]);
    expect(fakeModel.doGenerateCalls).toHaveLength(1);
    expect(reply.endedWith).toEqual([]);
    expect(reply.awaitingApproval).toEqual([
      {
        callId: expect.any(String),
        name: "keep_word",
        input: { word: "milk" },
      },
    ]);
    expect(JSON.stringify(reply.steps)).not.toContain("tool-approval");
  });
});

type OutcomeShape =
  | Exclude<CallOutcome, { readonly _tag: "WaitsForOwner" }>
  | { readonly _tag: "WaitsForOwner" };

const shapeOf = (outcome: CallOutcome): OutcomeShape =>
  outcome._tag === "WaitsForOwner" ? { _tag: "WaitsForOwner" } : outcome;

const outcomeOfModelLoop = (reply: {
  readonly steps: readonly ModelStep[];
  readonly awaitingApproval: readonly unknown[];
}): OutcomeShape => {
  if (reply.awaitingApproval.length > 0) {
    return { _tag: "WaitsForOwner" };
  }
  const [call] = reply.steps[0]?.toolCalls ?? [];
  return call?.failed === true
    ? { _tag: "Refused", reason: String(call.output) }
    : { _tag: "Ran", output: JSON.parse(String(call?.output)) };
};

const withoutCallId = ({
  toolCallId: _toolCallId,
  ...rest
}: {
  readonly toolCallId?: string;
}) => rest;

describe("The Call Runner", () => {
  it.each([
    { callClass: "Read" as const, trust: "owner" as const },
    { callClass: "Undoable" as const, trust: "owner" as const },
    { callClass: "Lasting" as const, trust: "untrusted" as const },
    { callClass: "AlwaysAsk" as const, trust: "owner" as const },
    { callClass: "Blocked" as const, trust: "owner" as const },
  ])(
    "runs a typed call that is not from the model with the same outcome and reports as the same model call ($callClass, $trust Turn)",
    async ({ callClass, trust }) => {
      const observedOf = () => {
        const kept: string[] = [];
        const reports: unknown[] = [];
        const asked: unknown[] = [];
        const turnGate: TurnGate = {
          trust: fixedTurnTrust(trust),
          approvalMode: "AskOwner",
          ranWithoutTap: (run) => Effect.sync(() => reports.push(run)),
          deniedCall: (run) =>
            Effect.sync(() => reports.push(withoutCallId(run))),
          askOwner: ({ callId: _callId, ...call }) =>
            Effect.sync(() => {
              asked.push(call);
              return {
                _tag: "Drafted",
                draft: { pendingApprovalId: "card-1", summary: "Keep milk" },
              } as const;
            }),
        };
        return { kept, reports, asked, turnGate };
      };
      resetFakes();
      scriptModel([
        { callTool: "keep_word", input: { word: "milk" } },
        { say: "Done." },
      ]);
      const model = observedOf();
      const reply = await Effect.runPromise(
        ModelGateway.pipe(
          Effect.flatMap((models) =>
            models.generate({
              task: "reply",
              system: "Be brief.",
              messages: [{ role: "user", content: "Keep milk" }],
              toolHost: inProcessToolHost({
                tools: { keep_word: keepWordTool(model.kept, callClass) },
                turnGate: model.turnGate,
              }),
              stepLimit: 4,
            })
          ),
          Effect.provide(fakeModelGateway)
        )
      );
      const typed = observedOf();
      const tools = { keep_word: keepWordTool(typed.kept, callClass) };

      const outcome = await Effect.runPromise(
        callRunnerOf({
          tools,
          turnGate: typed.turnGate,
        }).run({
          toolName: "keep_word",
          toolCallId: "typed-1",
          input: { word: "milk" },
          modelStepKey: 0,
        })
      );

      expect(shapeOf(outcome)).toEqual(outcomeOfModelLoop(reply));
      expect(typed.kept).toEqual(model.kept);
      expect(typed.reports).toEqual(model.reports);
      expect(typed.asked).toEqual(
        reply.awaitingApproval.map(({ callId: _callId, ...call }) => call)
      );
      if (outcome._tag === "WaitsForOwner") {
        expect(outcome).toMatchObject({
          pendingApprovalId: "card-1",
          output: expect.stringContaining("card-1"),
        });
      }
    }
  );

  it("refuses a typed call that needs the Owner when the Turn cannot make a card", async () => {
    const kept: string[] = [];
    const outcome = await Effect.runPromise(
      callRunnerOf({
        tools: { keep_word: keepWordTool(kept, "Lasting") },
        turnGate: {
          trust: fixedTurnTrust("untrusted"),
          approvalMode: "AskOwner",
        },
      }).run({
        toolName: "keep_word",
        toolCallId: "typed-1",
        input: { word: "milk" },
        modelStepKey: 0,
      })
    );

    expect(outcome).toEqual({
      _tag: "Refused",
      reason: approvalUnavailableRefusal,
    });
    expect(kept).toEqual([]);
  });

  it("refuses a typed call for a tool outside the tool set, and fails one whose input does not decode", async () => {
    const kept: string[] = [];
    const runner = callRunnerOf({
      tools: { keep_word: keepWordTool(kept, "Read") },
      turnGate: { trust: fixedTurnTrust("owner"), approvalMode: "AskOwner" },
    });

    const unknownTool = await Effect.runPromise(
      runner.run({
        toolName: "send_email",
        toolCallId: "typed-1",
        input: {},
        modelStepKey: 0,
      })
    );
    const undecoded = await Effect.runPromise(
      Effect.flip(
        runner.run({
          toolName: "keep_word",
          toolCallId: "typed-2",
          input: { word: 7 },
          modelStepKey: 0,
        })
      )
    );

    expect(unknownTool).toEqual({
      _tag: "Refused",
      reason: toolNotInTurnReason,
    });
    expect(undecoded._tag).toBe("ToolFailed");
    expect(kept).toEqual([]);
  });
});
