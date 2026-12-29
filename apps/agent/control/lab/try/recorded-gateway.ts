import type { IncomingMessage } from "node:http";

import { Effect } from "effect";

import { anthropicMessageOf } from "../../fake-anthropic-messages.ts";
import { readBody, sendJson } from "../../fake-http.ts";
import { startLocalServer } from "../../local-server.ts";

export interface SentBody {
  readonly model: string;
  readonly system: readonly { readonly text: string }[];
  readonly tools?: readonly {
    readonly name: string;
    readonly description: string;
    readonly defer_loading?: boolean;
  }[];
  readonly messages: readonly { readonly content: unknown }[];
  readonly output_config?: { readonly effort: string };
}

export interface SentRequest {
  readonly path: string;
  readonly token: string;
  readonly body: SentBody;
}

export type GatewayAnswer =
  | { readonly text: string }
  | { readonly tool: string; readonly input: unknown }
  | { readonly failsWith: number };

const messageOf = (answer: Exclude<GatewayAnswer, { failsWith: number }>) =>
  "text" in answer
    ? { content: answer.text }
    : {
        content: null,
        tool_calls: [
          {
            id: "call-1",
            function: {
              name: answer.tool,
              arguments: JSON.stringify(answer.input),
            },
          },
        ],
      };

const tokenOf = ({ headers }: IncomingMessage) => headers.authorization ?? "";

export const startRecordedGateway = (
  answerTo: (body: SentBody) => GatewayAnswer | Promise<GatewayAnswer>
) => {
  const requests: SentRequest[] = [];
  return Effect.map(
    startLocalServer(async (request, response) => {
      const body = (await readBody(request)) as SentBody;
      requests.push({ path: request.url ?? "", token: tokenOf(request), body });
      const answer = await answerTo(body);
      if ("failsWith" in answer) {
        sendJson(response, answer.failsWith, {
          type: "error",
          error: { type: "rate_limit_error", message: "Too many requests" },
        });
        return;
      }
      sendJson(
        response,
        200,
        anthropicMessageOf({
          id: `message-${requests.length}`,
          model: body.model,
          message: messageOf(answer),
          usage: { inputTokens: 1000, outputTokens: 100 },
        })
      );
    }),
    (port) => ({ url: `http://127.0.0.1:${port}`, requests })
  );
};
