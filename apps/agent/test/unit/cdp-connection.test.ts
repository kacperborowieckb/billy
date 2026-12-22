import { describe, expect, it } from "vitest";

import { CdpConnection } from "../../browser-sites/cdp-connection.ts";

class SilentBrowserSocket extends EventTarget {
  readonly sent: string[] = [];

  accept() {
    return this;
  }

  send(message: string) {
    this.sent.push(message);
  }

  drop(code: number) {
    this.dispatchEvent(Object.assign(new Event("close"), { code, reason: "" }));
  }
}

const connectSilentBrowser = () => {
  const socket = new SilentBrowserSocket();
  return {
    socket,
    connection: new CdpConnection(socket as unknown as WebSocket),
  };
};

describe(CdpConnection, () => {
  it("fails a waiting command when the connection drops", async () => {
    const { socket, connection } = connectSilentBrowser();
    const answer = connection.send({ method: "Page.navigate" });
    socket.drop(1006);
    await expect(answer).rejects.toThrow("close 1006");
  });

  it("sends no command after a drop", async () => {
    const { socket, connection } = connectSilentBrowser();
    socket.drop(1006);
    await expect(connection.send({ method: "Page.navigate" })).rejects.toThrow(
      "close 1006"
    );
    expect(socket.sent).toStrictEqual([]);
  });
});
