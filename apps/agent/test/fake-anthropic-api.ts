import { env } from "cloudflare:workers";
import { Effect } from "effect";

import { modelProviderOf } from "../src/model-gateway/model-access.ts";
import { ModelProvider } from "../src/model-gateway/model-provider.ts";
import type { ModelTask } from "../src/model-gateway/model-provider.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { decodeTurnEnv } from "../src/personal-agent/turn-services.ts";

export const testAnthropicApiKey = "test-anthropic-api-key";

export const anthropicApiUrl = "https://api.anthropic.com/v1";

export const anthropicKeyEnv = {
  ...env,
  MODEL_PATH: "anthropic",
  ANTHROPIC_API_URL: anthropicApiUrl,
  ANTHROPIC_API_KEY: testAnthropicApiKey,
  AI_GATEWAY_URL: "",
  AI_GATEWAY_ID: "",
  AI_GATEWAY_TOKEN: undefined,
  WEB_SEARCH_PROVIDER: "off",
} as unknown as Env;

export const anthropicApiUsage = {
  input_tokens: 1000,
  cache_creation_input_tokens: 4000,
  cache_read_input_tokens: 20_000,
  output_tokens: 200,
  cache_creation: {
    ephemeral_5m_input_tokens: 0,
    ephemeral_1h_input_tokens: 4000,
  },
};

export type AnthropicApiAnswer =
  | { readonly say: string }
  | { readonly callTool: string; readonly input: unknown }
  | {
      readonly status: number;
      readonly errorType: string;
      readonly message: string;
    };

export interface AnthropicApiCall {
  readonly url: string;
  readonly headers: Headers;
  readonly body: {
    readonly model: string;
    readonly system: readonly {
      readonly text: string;
      readonly cache_control?: unknown;
    }[];
    readonly messages: readonly unknown[];
    readonly tools?: readonly { readonly name: string }[];
    readonly cache_control?: unknown;
  };
}

interface AnswersOfRequests {
  readonly about: string;
  readonly answers: AnthropicApiAnswer[];
}

const state = {
  isOn: false,
  calls: [] as AnthropicApiCall[],
  scripts: [] as AnswersOfRequests[],
};

const errorResponse = (status: number, type: string, message: string) =>
  Response.json(
    {
      type: "error",
      error: { type, message },
      request_id: `req_test_${state.calls.length}`,
    },
    { status }
  );

const messageResponse = (
  model: string,
  answer: Exclude<AnthropicApiAnswer, { readonly status: number }>
) =>
  Response.json({
    id: `msg_test_${state.calls.length}`,
    type: "message",
    role: "assistant",
    model,
    content: [
      "say" in answer
        ? { type: "text", text: answer.say }
        : {
            type: "tool_use",
            id: `toolu_test_${state.calls.length}`,
            name: answer.callTool,
            input: answer.input,
          },
    ],
    stop_reason: "say" in answer ? "end_turn" : "tool_use",
    stop_sequence: null,
    usage: anthropicApiUsage,
  });

const nextAnswerFor = (body: string) =>
  state.scripts
    .find(({ about, answers }) => answers.length > 0 && body.includes(about))
    ?.answers.shift();

const answerCall = async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(input, init);
  const text = await request.text();
  const body = JSON.parse(text) as AnthropicApiCall["body"];
  state.calls.push({ url: request.url, headers: request.headers, body });
  if (
    request.headers.get("Authorization") !== `Bearer ${testAnthropicApiKey}`
  ) {
    return errorResponse(401, "authentication_error", "invalid bearer token");
  }
  const answer = nextAnswerFor(text);
  if (answer === undefined) {
    return errorResponse(400, "invalid_request_error", "No answer is scripted");
  }
  return "status" in answer
    ? errorResponse(answer.status, answer.errorType, answer.message)
    : messageResponse(body.model, answer);
};

export const fakeAnthropicApi = {
  get isOn() {
    return state.isOn;
  },
  get calls(): readonly AnthropicApiCall[] {
    return state.calls;
  },
  turnOn: () => {
    state.isOn = true;
  },
  answer: (answers: readonly AnthropicApiAnswer[], about = "") => {
    state.scripts.push({ about, answers: [...answers] });
  },
  reset: () => {
    state.isOn = false;
    state.calls = [];
    state.scripts = [];
  },
};

export const anthropicApiRouteOf = (task: ModelTask) =>
  Effect.runSync(
    Effect.gen(function* routeOfTask() {
      const { modelAccess } = yield* decodeTurnEnv(anthropicKeyEnv);
      const { route } = yield* ModelProvider.pipe(
        Effect.provide(
          modelProviderOf(modelAccess, OwnerIdSchema.make("owner-1"), {
            fetch: answerCall,
          })
        )
      );
      return route(task);
    })
  );
