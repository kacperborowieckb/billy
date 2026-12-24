import { createSocket } from "node:dgram";
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

export type PageAnswers = Readonly<
  Record<string, (request: string) => unknown>
>;

export interface Outside {
  readonly address: string;
  readonly stunAddress: string;
  readonly proxyAddress: string;
  readonly pageAddress: string;
  readonly servePage: (document: string, answers?: PageAnswers) => void;
  readonly reached: () => readonly string[];
  readonly whenReached: Promise<null>;
  readonly close: () => Promise<void>;
}

const outsideHost = "outside.test";
export const outsideAddress = `http://${outsideHost}`;
export const chromeServiceAddress = "http://chrome-service.test/";
const pageAddress = "http://page.test/";

const textOf = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf-8");
};

export const openOutside = async (): Promise<Outside> => {
  const requests: string[] = [];
  const { promise: whenReached, resolve: noteReached } =
    Promise.withResolvers<null>();
  const record = (request: string) => {
    requests.push(request);
    noteReached(null);
  };
  let pageDocument = "";
  let pageAnswers: PageAnswers = {};
  const answerOf = (address: string) =>
    address.startsWith(pageAddress)
      ? pageAnswers[address.slice(pageAddress.length - 1)]
      : undefined;
  const server = createServer(async (request, response) => {
    const answer = answerOf(request.url ?? "");
    if (answer !== undefined) {
      const answered = answer(await textOf(request));
      response
        .writeHead(answered === undefined ? 500 : 200, {
          "content-type": "application/json",
        })
        .end(JSON.stringify(answered));
      return;
    }
    if (request.url === pageAddress) {
      response
        .writeHead(200, { "content-type": "text/html; charset=utf-8" })
        .end(pageDocument);
      return;
    }
    if (!request.url?.startsWith(chromeServiceAddress)) {
      record(`${request.method} ${request.url}`);
    }
    response.writeHead(200, { "access-control-allow-origin": "*" }).end();
  });
  server.on("connect", (request, socket) => {
    record(`CONNECT ${request.url}`);
    socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  });
  const datagrams = createSocket("udp4");
  datagrams.on("message", () => {
    record("UDP stun");
  });
  server.listen(0, "127.0.0.1");
  datagrams.bind(0, "127.0.0.1");
  await Promise.all([once(server, "listening"), once(datagrams, "listening")]);
  const { port } = server.address() as AddressInfo;
  return {
    address: outsideAddress,
    stunAddress: `stun:127.0.0.1:${datagrams.address().port}`,
    proxyAddress: `http://127.0.0.1:${port}`,
    pageAddress,
    servePage: (document, answers = {}) => {
      pageDocument = document;
      pageAnswers = answers;
    },
    whenReached,
    reached: () => [...new Set(requests)],
    close: async () => {
      server.closeAllConnections();
      await Promise.all([
        once(server.close(), "close"),
        once(datagrams.close(), "close"),
      ]);
    },
  };
};
