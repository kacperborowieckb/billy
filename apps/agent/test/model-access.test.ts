import { generateText, jsonSchema, tool } from "ai";
import { env } from "cloudflare:test";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { anthropicApiModelIdOf } from "../src/model-gateway/anthropic-api.ts";
import {
  modelProviderOf,
  modelSecretsOf,
} from "../src/model-gateway/model-access.ts";
import { ModelProvider } from "../src/model-gateway/model-provider.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { decodeTurnEnv } from "../src/personal-agent/turn-services.ts";
import { anthropicApiUsage, anthropicKeyEnv } from "./fake-anthropic-api.ts";
import { fakePrices } from "./fakes.ts";

const envWith = (base: Env, values: Record<string, unknown>) =>
  ({ ...base, ...values }) as unknown as Env;

const gatewayEnv = envWith(env, {
  AI_GATEWAY_URL: "https://gateway.example/v1",
});

const invalidNamesOf = async (values: Env) => {
  const error = await Effect.runPromise(Effect.flip(decodeTurnEnv(values)));
  return error.names;
};

const requestOf = async (values: Env) => {
  const requests: Request[] = [];
  const { modelAccess } = await Effect.runPromise(decodeTurnEnv(values));
  const provider = modelProviderOf(modelAccess, OwnerIdSchema.make("owner-7"), {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Promise.resolve(
        Response.json({
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude-haiku-5-5",
          content: [{ type: "text", text: "Hi there" }],
          stop_reason: "end_turn",
          stop_sequence: null,
          usage: anthropicApiUsage,
        })
      );
    },
  });
  await Effect.runPromise(
    ModelProvider.pipe(
      Effect.flatMap((models) =>
        Effect.promise(() =>
          generateText({
            model: models.route("reply").model,
            instructions: "You are Billy.",
            tools: {
              react: tool({ inputSchema: jsonSchema({ type: "object" }) }),
              list_schedules: tool({
                inputSchema: jsonSchema({ type: "object" }),
                providerOptions: { anthropic: { deferLoading: true } },
              }),
            },
            messages: [
              { role: "user", content: "Hi" },
              { role: "assistant", content: "Hello" },
              { role: "user", content: "What is next?" },
            ],
          })
        )
      ),
      Effect.provide(provider)
    )
  );
  const [request] = requests;
  if (request === undefined) {
    throw new Error("The model call sent no request");
  }
  return {
    url: request.url,
    headers: request.headers,
    body: await request.json<Record<string, unknown>>(),
  };
};

describe("The model path of an Instance", () => {
  it("sends the same body on both paths, except the name of the model", async () => {
    const gateway = await requestOf(gatewayEnv);
    const direct = await requestOf(anthropicKeyEnv);

    expect(gateway.body["model"]).toBe("anthropic/claude-haiku-5.5");
    expect(direct.body).toEqual({ ...gateway.body, model: "claude-haiku-5-5" });
    expect(gateway.url).toBe("https://gateway.example/v1/messages");
    expect(direct.url).toBe("https://api.anthropic.com/v1/messages");
    expect(direct.headers.has("x-session-affinity")).toBe(false);
  });

  it("requires only the values of the chosen path", async () => {
    expect(
      await invalidNamesOf(
        envWith(anthropicKeyEnv, { ANTHROPIC_API_KEY: undefined })
      )
    ).toEqual(["ANTHROPIC_API_KEY"]);
    expect(
      await invalidNamesOf(
        envWith(gatewayEnv, {
          AI_GATEWAY_TOKEN: "",
          ANTHROPIC_API_URL: undefined,
        })
      )
    ).toEqual(["AI_GATEWAY_TOKEN"]);
  });

  it("needs the gateway id again when an Instance with a key turns Web Search on", async () => {
    expect(
      await invalidNamesOf(
        envWith(anthropicKeyEnv, { WEB_SEARCH_PROVIDER: "exa" })
      )
    ).toEqual(["AI_GATEWAY_ID"]);
  });

  it("names an unknown path, and a route that is no Claude model on the direct path", async () => {
    expect(
      await invalidNamesOf(envWith(gatewayEnv, { MODEL_PATH: "openai" }))
    ).toEqual(["MODEL_PATH"]);
    expect(
      await invalidNamesOf(
        envWith(anthropicKeyEnv, {
          MODEL_ROUTES: {
            ...env.MODEL_ROUTES,
            secondary: {
              format: "openai",
              model: "@cf/deepseek-ai/deepseek-v4.1-flash-1017",
              reasoningEffort: "high",
              prices: fakePrices,
            },
          },
        })
      )
    ).toEqual(["MODEL_ROUTES"]);
  });

  it.each([
    ["anthropic/claude-haiku-5.5", "claude-haiku-5-5"],
    ["anthropic/claude-opus-5.6", "claude-opus-5-6"],
    ["anthropic/claude-sonnet-5", "claude-sonnet-5"],
  ])("names %s as %s on the direct API", (routeModel, modelId) => {
    expect(anthropicApiModelIdOf(routeModel)).toBe(modelId);
  });

  it("gives the Redactor each model secret that is set, also one of the path that is not in use", () => {
    expect(
      modelSecretsOf({ AI_GATEWAY_TOKEN: "token", ANTHROPIC_API_KEY: "key" })
    ).toEqual(["token", "key"]);
  });
});
