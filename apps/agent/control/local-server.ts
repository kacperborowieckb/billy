import { once } from "node:events";
import { createServer } from "node:http";
import type { RequestListener } from "node:http";

import { Effect } from "effect";

export const startLocalServer = (listener: RequestListener) =>
  Effect.map(
    Effect.acquireRelease(
      Effect.promise(async () => {
        const server = createServer(listener);
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        return server;
      }),
      (server) =>
        Effect.promise(async () => {
          server.closeAllConnections();
          server.close();
          await once(server, "close");
        })
    ),
    (server) => {
      const address = server.address();
      if (typeof address !== "object" || address === null) {
        throw new Error("The local server has no port");
      }
      return address.port;
    }
  );
