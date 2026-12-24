import { createSocket } from "node:dgram";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface Outside {
  readonly address: string;
  readonly stunAddress: string;
  readonly proxyAddress: string;
  readonly pageAddress: string;
  readonly servePage: (document: string) => void;
  readonly reached: () => readonly string[];
  readonly whenReached: Promise<null>;
  readonly close: () => Promise<void>;
}

const outsideHost = "outside.test";
export const chromeServiceAddress = "http://chrome-service.test/";
const pageAddress = "http://page.test/";

export const openOutside = async (): Promise<Outside> => {
  const requests: string[] = [];
  const { promise: whenReached, resolve: noteReached } =
    Promise.withResolvers<null>();
  const record = (request: string) => {
    requests.push(request);
    noteReached(null);
  };
  let pageDocument = "";
  const server = createServer((request, response) => {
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
    address: `http://${outsideHost}`,
    stunAddress: `stun:127.0.0.1:${datagrams.address().port}`,
    proxyAddress: `http://127.0.0.1:${port}`,
    pageAddress,
    servePage: (document) => {
      pageDocument = document;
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
