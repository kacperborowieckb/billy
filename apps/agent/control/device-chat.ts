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
import { pairPath, PairedDeviceSchema } from "@repo/contracts/pairing";
import type { InstanceUrl, PairingCode } from "@repo/contracts/pairing";
import { clientMessageIdOf } from "@repo/contracts/transcript";
import type {
  ClientMessageId,
  PageFrame,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { Clock, Duration, Effect, Option, Schema } from "effect";

import { DeviceNotPaired } from "./device-not-paired.ts";
import { instanceUrlOf, makePairingCode } from "./device-pairing.ts";
import { FrameMissing } from "./frame-missing.ts";
import { startLocalFakes } from "./local-fakes.ts";
import { startLocalWorker, temporarySecrets } from "./local-worker.ts";
import { addOwner, operatorToken, renderAddedOwner } from "./operator.ts";
import { ReplyMissing, replyPartsContain } from "./reply-missing.ts";
import { SocketNotOpened } from "./socket-not-opened.ts";

const sampleTelegramUserId = 424_243;

const replyTimeout = Duration.seconds(30);

const pairDevice = Effect.fnUntraced(function* pairDevice(
  instanceUrl: InstanceUrl,
  code: PairingCode
) {
  const response = yield* Effect.promise(() =>
    fetch(`${instanceUrl}${pairPath}`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, deviceName: "control CLI" }),
    })
  );
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 201) {
    return yield* new DeviceNotPaired({
      status: response.status,
      detail: body,
    });
  }
  return Schema.decodeUnknownSync(Schema.fromJsonString(PairedDeviceSchema))(
    body
  );
});

interface DeviceSocket {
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

const openDeviceSocket = (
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

const isPage = (frame: ServerFrame): frame is PageFrame =>
  frame._tag === "Page";

const readAfter = Effect.fnUntraced(function* readAfter(
  socket: DeviceSocket,
  item: TranscriptItem
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadAfter", cursor: item.cursor });
  return yield* socket.frameAfter(after, "Page", isPage);
});

const isAppText = (item: TranscriptItem) =>
  item._tag === "BillyText" && item.channel === "app";

const billyTextAfter = Effect.fnUntraced(
  function* billyTextAfter(socket: DeviceSocket, ownerText: TranscriptItem) {
    let readFrom = ownerText;
    for (;;) {
      const changes = socket.frames.length;
      const page = yield* readAfter(socket, readFrom);
      const reply = page.items.find(isAppText);
      if (reply !== undefined) {
        return reply;
      }
      readFrom = page.items.at(-1) ?? readFrom;
      if (!page.hasMore) {
        yield* socket.frameAfter(
          changes,
          "TranscriptChanged",
          (frame): frame is ServerFrame => frame._tag === "TranscriptChanged"
        );
      }
    }
  },
  Effect.timeoutOrElse({
    duration: replyTimeout,
    orElse: () =>
      Effect.fail(new FrameMissing({ wanted: "app BillyText item" })),
  })
);

const sendText = Effect.fnUntraced(function* sendText(
  socket: DeviceSocket,
  clientMessageId: ClientMessageId,
  text: string
) {
  const after = socket.frames.length;
  socket.send({ _tag: "SendText", clientMessageId, text });
  return yield* socket.frameAfter(
    after,
    "TextStored",
    (frame): frame is Extract<ServerFrame, { _tag: "TextStored" }> =>
      frame._tag === "TextStored" && frame.clientMessageId === clientMessageId
  );
});

const ownerTextOf = Effect.fnUntraced(function* ownerTextOf(
  socket: DeviceSocket,
  clientMessageId: ClientMessageId
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadNewest" });
  const page = yield* socket.frameAfter(after, "Page", isPage);
  const found = page.items.find(
    (item) =>
      item._tag === "OwnerText" && item.channelMessageId === clientMessageId
  );
  if (found === undefined) {
    return yield* new FrameMissing({ wanted: "OwnerText item" });
  }
  return found;
});

const itemLine = (item: TranscriptItem) => {
  const head = `  ${item.cursor} ${item._tag} (${item.channel}):`;
  switch (item._tag) {
    case "BillyReaction": {
      return `${head} ${item.emoji} on ${item.reactsToChannelMessageId}`;
    }
    case "BillyOwnerProofLink": {
      return `${head} button "${item.label}" to ${item.edgePath}`;
    }
    case "BillyDocument": {
      return `${head} file ${item.filename}`;
    }
    default: {
      return item.repliedTo === undefined
        ? `${head} "${item.text}"`
        : `${head} "${item.text}" in reply to ${item.repliedTo.channelMessageId}`;
    }
  }
};

const newClientMessageId = Effect.map(Clock.currentTimeMillis, (now) =>
  clientMessageIdOf(now, randomBytes(10))
);

interface ChatTarget {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly openingLines: readonly string[];
  readonly closingLines: () => readonly string[];
}

const localTarget = Effect.fnUntraced(function* localTarget() {
  const fakes = yield* startLocalFakes({});
  const secrets = temporarySecrets();
  const url = yield* startLocalWorker({
    vars: {
      TELEGRAM_API_URL: fakes.telegramApiUrl,
      AI_GATEWAY_URL: fakes.aiGatewayUrl,
    },
    secrets,
  });
  const owner = yield* addOwner({
    workerUrl: url.origin,
    token: secrets.OPERATOR_TOKEN,
    telegramUserId: sampleTelegramUserId,
  });
  return {
    workerUrl: url.origin,
    token: secrets.OPERATOR_TOKEN,
    ownerId: owner.ownerId,
    openingLines: [
      `Local Worker: ${url.origin} (temporary storage, fake Telegram, fake model)`,
      renderAddedOwner(owner),
    ],
    closingLines: () => [
      `Model calls in total: ${fakes.modelCalls().length}`,
      `Telegram sendMessage calls in total: ${fakes.sentTelegramMessages().length}`,
    ],
  } satisfies ChatTarget;
});

export const instanceTarget = Effect.fnUntraced(function* instanceTarget(
  workerUrl: string,
  ownerId: string
) {
  const token = yield* operatorToken;
  return {
    workerUrl,
    token,
    ownerId,
    openingLines: [`Instance: ${workerUrl}, Owner ${ownerId}`],
    closingLines: () => [],
  } satisfies ChatTarget;
});

const pairedSocket = Effect.fnUntraced(function* pairedSocket(
  target: ChatTarget
) {
  const instanceUrl = yield* instanceUrlOf(target.workerUrl);
  const { code } = yield* makePairingCode(target);
  const device = yield* pairDevice(instanceUrl, code);
  const socket = yield* openDeviceSocket(instanceUrl, device);
  return { device, socket };
});

const exchange = Effect.fnUntraced(function* exchange(
  socket: DeviceSocket,
  message: string,
  sends: number
) {
  const clientMessageId = yield* newClientMessageId;
  const lines: string[] = [];
  for (let send = 1; send <= sends; send += 1) {
    yield* sendText(socket, clientMessageId, message);
    lines.push(
      `App SendText ${clientMessageId} (send ${send} of ${sends}): "${message}" -> TextStored`
    );
  }
  const reply = yield* billyTextAfter(
    socket,
    yield* ownerTextOf(socket, clientMessageId)
  );
  return { lines, replyText: reply._tag === "BillyText" ? reply.text : "" };
});

const transcriptLines = Effect.fnUntraced(function* transcriptLines(
  socket: DeviceSocket
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadNewest" });
  const page = yield* socket.frameAfter(after, "Page", isPage);
  const frameTags = socket.frames.map(({ _tag }) => _tag);
  const frameCounts = [...new Set(frameTags)].map(
    (tag) => `${tag} x${frameTags.filter((each) => each === tag).length}`
  );
  return [
    `Server frames: ${frameCounts.join(", ")}`,
    "Display transcript, newest page:",
    ...page.items.map(itemLine),
  ];
});

export const chatThroughDevice = Effect.fnUntraced(function* chatThroughDevice({
  messages,
  contains,
  sendTwice,
  target,
}: {
  readonly messages: readonly string[];
  readonly contains: string | undefined;
  readonly sendTwice: boolean;
  readonly target: Option.Option<{
    readonly workerUrl: string;
    readonly ownerId: string;
  }>;
}) {
  const chatTarget = yield* Option.match(target, {
    onNone: localTarget,
    onSome: ({ workerUrl, ownerId }) => instanceTarget(workerUrl, ownerId),
  });
  const { device, socket } = yield* pairedSocket(chatTarget);
  const lines = [
    ...chatTarget.openingLines,
    `Paired Device ${device.deviceId} with a one-time code`,
  ];
  let replyText = "";
  for (const message of messages) {
    const exchanged = yield* exchange(socket, message, sendTwice ? 2 : 1);
    lines.push(...exchanged.lines);
    ({ replyText } = exchanged);
  }
  lines.push(...(yield* transcriptLines(socket)), ...chatTarget.closingLines());
  if (contains !== undefined) {
    if (!replyPartsContain([replyText], contains)) {
      return yield* new ReplyMissing({ contains, reply: replyText });
    }
    lines.push(`Result: the reply in the app contains "${contains}"`);
  }
  return lines.join("\n");
}, Effect.scoped);
