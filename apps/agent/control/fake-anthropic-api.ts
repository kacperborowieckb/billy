import type { IncomingMessage, ServerResponse } from "node:http";

import { sendJson } from "./fake-http.ts";

const anthropicApiPath = "/anthropic/v1";

const errorStatuses = {
  invalid_request_error: 400,
  authentication_error: 401,
  rate_limit_error: 429,
} as const;

export const isAnthropicApiMessage = ({ url }: IncomingMessage) =>
  url === `${anthropicApiPath}/messages`;

export const anthropicApiUrlOn = (origin: string) =>
  `${origin}${anthropicApiPath}`;

export const fakeAnthropicApi = (key: string | undefined) => {
  let errors = 0;
  const sendError = (
    response: ServerResponse,
    type: keyof typeof errorStatuses,
    message: string
  ) => {
    errors += 1;
    sendJson(response, errorStatuses[type], {
      type: "error",
      error: { type, message },
      request_id: `req_fake_${errors}`,
    });
  };
  const refuseWrongKey = (
    request: IncomingMessage,
    response: ServerResponse
  ) => {
    const isWrong =
      isAnthropicApiMessage(request) &&
      (key === undefined || request.headers.authorization !== `Bearer ${key}`);
    if (isWrong) {
      sendError(response, "authentication_error", "The API key is not valid");
    }
    return isWrong;
  };
  return { sendError, refuseWrongKey };
};
