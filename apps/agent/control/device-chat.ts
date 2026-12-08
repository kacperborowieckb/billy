import type { ServerFrame } from "@repo/contracts/device-socket";
import { pairPath, PairedDeviceSchema } from "@repo/contracts/pairing";
import type { InstanceUrl, PairingCode } from "@repo/contracts/pairing";
import type {
  ClientMessageId,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { Effect, Option, Schema } from "effect";

import { itemLine, pressNewestApproval } from "./device-approval.ts";
import { DeviceNotPaired } from "./device-not-paired.ts";
import { instanceUrlOf, makePairingCode } from "./device-pairing.ts";
import { progressLines } from "./device-progress.ts";
import {
  isPage,
  newClientMessageId,
  openDeviceSocket,
  readAfter,
  replyTimeout,
} from "./device-socket-client.ts";
import type { DeviceSocket } from "./device-socket-client.ts";
import { FrameMissing } from "./frame-missing.ts";
import { startLocalFakes } from "./local-fakes.ts";
import { startLocalWorker, temporarySecrets } from "./local-worker.ts";
import { addOwner, operatorToken, renderAddedOwner } from "./operator.ts";
import { ReplyMissing, replyPartsContain } from "./reply-missing.ts";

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
    telegramUserId: undefined,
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

export type DeviceTarget = Pick<ChatTarget, "workerUrl" | "token" | "ownerId">;

export const pairedSocket = Effect.fnUntraced(function* pairedSocket(
  target: DeviceTarget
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
  approve,
  progress,
  target,
}: {
  readonly messages: readonly string[];
  readonly contains: string | undefined;
  readonly sendTwice: boolean;
  readonly approve: boolean;
  readonly progress: boolean;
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
    if (progress) {
      lines.push(...(yield* progressLines(socket, `after "${message}"`)));
    }
  }
  if (approve) {
    lines.push(...(yield* pressNewestApproval(socket, sendTwice ? 2 : 1)));
    if (progress) {
      lines.push(...(yield* progressLines(socket, "after the press")));
    }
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
