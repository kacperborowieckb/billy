import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, RequestListener } from "node:http";
import type { Duplex } from "node:stream";

import { Effect } from "effect";

type UpgradeListener = (request: IncomingMessage, socket: Duplex) => void;

interface LocalServerOptions {
  readonly onUpgrade?: UpgradeListener;
  readonly port?: number;
}

export const startLocalServer = (
  listener: RequestListener,
  { onUpgrade, port = 0 }: LocalServerOptions = {}
) =>
  Effect.map(
    Effect.acquireRelease(
      Effect.promise(async () => {
        const server = createServer(listener);
        const upgraded = new Set<Duplex>();
        if (onUpgrade !== undefined) {
          server.on("upgrade", (request, socket) => {
            upgraded.add(socket);
            socket.once("close", () => upgraded.delete(socket));
            onUpgrade(request, socket);
          });
        }
        server.listen(port, "127.0.0.1");
        await once(server, "listening");
        return { server, upgraded };
      }),
      ({ server, upgraded }) =>
        Effect.promise(async () => {
          for (const socket of upgraded) {
            socket.destroy();
          }
          server.closeAllConnections();
          server.close();
          await once(server, "close");
        })
    ),
    ({ server }) => {
      const address = server.address();
      if (typeof address !== "object" || address === null) {
        throw new Error("The local server has no port");
      }
      return address.port;
    }
  );
