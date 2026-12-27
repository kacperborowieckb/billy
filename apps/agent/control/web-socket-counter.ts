import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const acceptSuffix = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const frameKinds = 16;
const messageKinds: ReadonlySet<number> = new Set([1, 2]);

export const countWebSocketMessages = (
  { headers }: IncomingMessage,
  socket: Duplex,
  onMessage: () => void
) => {
  const accept = createHash("sha1")
    .update(`${headers["sec-websocket-key"]}${acceptSuffix}`)
    .digest("base64");
  socket.on("error", () => socket.destroy());
  socket.on("data", (frame: Buffer) => {
    if (messageKinds.has((frame[0] ?? 0) % frameKinds)) {
      onMessage();
    }
  });
  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "",
      "",
    ].join("\r\n")
  );
};
