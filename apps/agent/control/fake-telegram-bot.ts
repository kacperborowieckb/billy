import type { IncomingMessage, ServerResponse } from "node:http";

import { sendJson } from "./fake-http.ts";

const getMePath = /^\/telegram\/bot[^/]+\/getMe$/u;

export const answerGetMe = (
  request: IncomingMessage,
  response: ServerResponse
) => {
  if (!getMePath.test(request.url ?? "")) {
    return false;
  }
  sendJson(response, 200, {
    ok: true,
    result: { id: 1, is_bot: true, username: "fake_billy_bot" },
  });
  return true;
};
