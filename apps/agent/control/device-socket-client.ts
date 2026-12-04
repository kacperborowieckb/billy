import { randomBytes } from "node:crypto";

import {
  clientFrameText,
  deviceAuthorizationOf,
  serverFrameOfText,
  socketUrlOf,
} from "@repo/contracts/device-socket";
import type {
  ClientFrame,
  DeviceCredential,
  ServerFrame,
} from "@repo/contracts/device-socket";
import type { InstanceUrl } from "@repo/contracts/pairing";
import { clientMessageIdOf } from "@repo/contracts/transcript";
import type { PageFrame, TranscriptItem } from "@repo/contracts/transcript";
import { Clock, Duration, Effect, Option } from "effect";

import { FrameMissing } from "./frame-missing.ts";
import { SocketNotOpened } from "./socket-not-opened.ts";

export const replyTimeout = Duration.seconds(30);

export interface DeviceSocket {
  readonly frames: ServerFrame[];
  readonly send: (frame: ClientFrame) => void;
  readonly frameAfter: <Frame extends ServerFrame>(
    after: number,
    wanted: string,
    isWanted: (frame: ServerFrame) => frame is Frame
  ) => Effect.Effect<Frame, FrameMissing>;
}

const openSocketPromise = (url: string, credential: DeviceCredential) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(url, {
      headers: { Authorization: deviceAuthorizationOf(credential) },
    });
    socket.addEventListener("open", () => resolve(socket), { once: true });
    socket.addEventListener("error", () => reject(new Error(url)), {
      once: true,
    });
  });

const deviceSocketOf = (socket: WebSocket): DeviceSocket => {
  const frames: ServerFrame[] = [];
  const listeners = new Set<() => void>();
  socket.addEventListener("message", ({ data }) => {
    Option.map(serverFrameOfText(data), (frame) => frames.push(frame));
    for (const listener of listeners) {
      listener();
    }
  });
  const frameAfter = <Frame extends ServerFrame>(
    after: number,
    wanted: string,
    isWanted: (frame: ServerFrame) => frame is Frame
  ) =>
    Effect.callback<Frame>((resume) => {
      const check = () => {
        const found = frames.slice(after).find(isWanted);
        if (found !== undefined) {
          listeners.delete(check);
          resume(Effect.succeed(found));
        }
      };
      listeners.add(check);
      check();
      return Effect.sync(() => listeners.delete(check));
    }).pipe(
      Effect.timeoutOrElse({
        duration: replyTimeout,
        orElse: () => Effect.fail(new FrameMissing({ wanted })),
      })
    );
  return {
    frames,
    send: (frame) => socket.send(clientFrameText(frame)),
    frameAfter,
  };
};

export const openDeviceSocket = (
  instanceUrl: InstanceUrl,
  credential: DeviceCredential
) =>
  Effect.acquireRelease(
    Effect.tryPromise({
      try: () => openSocketPromise(socketUrlOf(instanceUrl), credential),
      catch: () => new SocketNotOpened({ url: socketUrlOf(instanceUrl) }),
    }),
    (socket) => Effect.sync(() => socket.close())
  ).pipe(Effect.map(deviceSocketOf));

export const isPage = (frame: ServerFrame): frame is PageFrame =>
  frame._tag === "Page";

export const readAfter = Effect.fnUntraced(function* readAfter(
  socket: DeviceSocket,
  item: TranscriptItem
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadAfter", cursor: item.cursor });
  return yield* socket.frameAfter(after, "Page", isPage);
});

export const newClientMessageId = Effect.map(Clock.currentTimeMillis, (now) =>
  clientMessageIdOf(now, randomBytes(10))
);
