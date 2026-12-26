import { connectionRouteOf } from "./local-chrome-contract.ts";

const lostConnectionCode = 1011;

const linesOf = async function* linesOf(body: ReadableStream<Uint8Array>) {
  let rest = "";
  const text = body.pipeThrough(
    new TextDecoderStream() as unknown as ReadableWritablePair<
      string,
      Uint8Array
    >
  );
  for await (const chunk of text) {
    const lines = `${rest}${chunk}`.split("\n");
    rest = lines.pop() ?? "";
    yield* lines.filter((line) => line !== "");
  }
};

const passMessagesOfChrome = async (
  body: ReadableStream<Uint8Array>,
  socket: WebSocket
) => {
  try {
    for await (const message of linesOf(body)) {
      socket.send(message);
    }
    socket.close(lostConnectionCode, "Chrome ended the connection");
  } catch (error) {
    socket.close(lostConnectionCode, String(error).slice(0, 100));
  }
};

const passMessagesToChrome = (socket: WebSocket, connectionUrl: URL) => {
  let waiting: string[] = [];
  let sending = false;
  const send = async () => {
    if (sending) {
      return;
    }
    sending = true;
    try {
      while (waiting.length > 0) {
        const messages = waiting;
        waiting = [];
        // oxlint-disable-next-line no-await-in-loop
        const response = await fetch(connectionUrl, {
          method: "POST",
          body: JSON.stringify(messages),
        });
        // oxlint-disable-next-line no-await-in-loop
        await response.body?.cancel();
      }
    } catch (error) {
      socket.close(lostConnectionCode, String(error).slice(0, 100));
    } finally {
      sending = false;
    }
  };
  socket.addEventListener("message", ({ data }) => {
    waiting.push(String(data));
    void send();
  });
};

export const connectToChrome = async (chromesUrl: string, id: string) => {
  const connectionUrl = new URL(
    connectionRouteOf(id, crypto.randomUUID()),
    chromesUrl
  );
  const closed = new AbortController();
  const { body } = await fetch(connectionUrl, { signal: closed.signal });
  if (body === null) {
    throw new Error("the local Chrome gave no connection");
  }
  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();
  server.addEventListener("close", () => closed.abort());
  passMessagesToChrome(server, connectionUrl);
  void passMessagesOfChrome(body, server);
  return new Response(null, { status: 101, webSocket: client });
};
