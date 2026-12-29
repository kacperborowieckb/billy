import type { IncomingMessage, ServerResponse } from "node:http";

import { Effect, Schema } from "effect";

import {
  recordRoute,
  resetRoute,
  switchRoute,
} from "../browser-trial/booking-site/booking-desk.ts";
import { bookingSiteHosts } from "../browser-trial/booking-site/booking-pages.ts";
import { SwitchRequestSchema } from "../browser-trial/booking-site/booking-record.ts";
import {
  BookingSite,
  droppedConnection,
} from "../browser-trial/booking-site/booking-site.ts";
import { webSocketMethod } from "../browser-trial/booking-site/senders.ts";
import { documentOf } from "../browser-trial/test-site/render-site-page.ts";
import { readBody, readText, sendJson } from "./fake-http.ts";
import { startLocalServer } from "./local-server.ts";
import { countWebSocketMessages } from "./web-socket-counter.ts";

const answerVisitor = async (
  site: BookingSite,
  request: IncomingMessage,
  response: ServerResponse
) => {
  const { method = "GET", url = "/", headers } = request;
  const body = await readText(request);
  const answer = site.answer({
    method,
    url: `http://${headers.host}${url}`,
    fields: [...new URLSearchParams(body)],
  });
  if (answer === droppedConnection) {
    request.socket.destroy();
    return;
  }
  if (answer.parts === undefined) {
    response.writeHead(200, {
      "Content-Type": "text/javascript",
      "Cache-Control": "no-store",
      Connection: "close",
    });
    response.end(answer.script);
    return;
  }
  response.writeHead(answer.status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "close",
  });
  response.end(documentOf(answer));
};

const answerDesk = async (
  site: BookingSite,
  request: IncomingMessage,
  response: ServerResponse
) => {
  switch (`${request.method} ${request.url}`) {
    case `GET ${recordRoute}`: {
      sendJson(response, 200, site.record);
      break;
    }
    case `POST ${resetRoute}`: {
      site.reset();
      sendJson(response, 200, {});
      break;
    }
    case `POST ${switchRoute}`: {
      const { turnOn } = Schema.decodeUnknownSync(SwitchRequestSchema)(
        await readBody(request)
      );
      site.turnOn(turnOn);
      sendJson(response, 200, {});
      break;
    }
    default: {
      sendJson(response, 404, {});
    }
  }
};

const isVisitor = ({ headers }: IncomingMessage) =>
  bookingSiteHosts.includes(headers.host ?? "");

export const startBookingSite = Effect.fnUntraced(function* startBookingSite() {
  const site = new BookingSite();
  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    try {
      await (isVisitor(request) ? answerVisitor : answerDesk)(
        site,
        request,
        response
      );
    } catch (error) {
      sendJson(response, 500, { error: String(error) });
    }
  };
  const port = yield* startLocalServer(answer, {
    onUpgrade: (request, socket) =>
      countWebSocketMessages(request, socket, () =>
        site.answer({
          method: webSocketMethod,
          url: `http://${request.headers.host}${request.url}`,
        })
      ),
  });
  return { port, deskUrl: `http://127.0.0.1:${port}` };
});
