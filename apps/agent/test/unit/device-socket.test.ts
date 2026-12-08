import { describe, expect, it } from "vitest";

import { answerOrClose } from "../../src/personal-agent/device-socket.ts";

const recordingConnection = () => {
  const sent: unknown[] = [];
  const closed: (number | undefined)[] = [];
  return {
    sent,
    closed,
    connection: {
      send: (text: string | ArrayBuffer | ArrayBufferView) => {
        sent.push(text);
      },
      close: (code?: number) => {
        closed.push(code);
      },
    },
  };
};

const failingHost = {
  receive: () => Promise.reject(new Error("The store failed")),
  run: () => Promise.reject(new Error("The transcript read failed")),
  showApprovalDetails: () => Promise.reject(new Error("The details failed")),
  readProgress: () => Promise.reject(new Error("The progress failed")),
  readGrants: () => Promise.reject(new Error("The Grants read failed")),
  revokeGrant: () => Promise.reject(new Error("The revoke failed")),
};

describe("a frame that the Personal Agent cannot answer", () => {
  it("closes the socket with 1011 and sends no frame, so the app connects again and syncs", async () => {
    const socket = recordingConnection();

    await answerOrClose(socket.connection, { _tag: "ReadNewest" }, failingHost);

    expect(socket.sent).toEqual([]);
    expect(socket.closed).toEqual([1011]);
  });

  it("answers a Ping with a Pong and keeps the socket open", async () => {
    const socket = recordingConnection();

    await answerOrClose(socket.connection, { _tag: "Ping" }, failingHost);

    expect(socket.sent).toEqual([JSON.stringify({ _tag: "Pong" })]);
    expect(socket.closed).toEqual([]);
  });
});
