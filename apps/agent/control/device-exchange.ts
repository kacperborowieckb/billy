import type { ClientFrame, ServerFrame } from "@repo/contracts/device-socket";
import type {
  ClientMessageId,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { Effect } from "effect";

import {
  isPage,
  newClientMessageId,
  readAfter,
  replyTimeout,
} from "./device-socket-client.ts";
import type { DeviceSocket } from "./device-socket-client.ts";
import { FrameMissing } from "./frame-missing.ts";

const isAppAnswer = (item: TranscriptItem) =>
  (item._tag === "BillyText" || item._tag === "BillyReaction") &&
  item.channel === "app";

export const billyAnswerAfter = Effect.fnUntraced(
  function* billyAnswerAfter(socket: DeviceSocket, ownerText: TranscriptItem) {
    let readFrom = ownerText;
    for (;;) {
      const changes = socket.frames.length;
      const page = yield* readAfter(socket, readFrom);
      const reply = page.items.find(isAppAnswer);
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
      Effect.fail(
        new FrameMissing({ wanted: "app BillyText or BillyReaction item" })
      ),
  })
);

export const sendText = Effect.fnUntraced(function* sendText(
  socket: DeviceSocket,
  message: Omit<Extract<ClientFrame, { _tag: "SendText" }>, "_tag">
) {
  const { clientMessageId } = message;
  const after = socket.frames.length;
  socket.send({ _tag: "SendText", ...message });
  return yield* socket.frameAfter(
    after,
    "TextStored",
    (frame): frame is Extract<ServerFrame, { _tag: "TextStored" }> =>
      frame._tag === "TextStored" && frame.clientMessageId === clientMessageId
  );
});

export const ownerTextOf = Effect.fnUntraced(function* ownerTextOf(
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

export const exchange = Effect.fnUntraced(function* exchange(
  socket: DeviceSocket,
  message: string,
  { sends, replyTo }: { readonly sends: number; readonly replyTo?: string }
) {
  const clientMessageId = yield* newClientMessageId;
  const lines: string[] = [];
  for (let send = 1; send <= sends; send += 1) {
    yield* sendText(socket, {
      clientMessageId,
      text: message,
      ...(replyTo === undefined ? {} : { repliedToChannelMessageId: replyTo }),
    });
    lines.push(
      `App SendText ${clientMessageId} (send ${send} of ${sends}): "${message}" -> TextStored`
    );
  }
  const reply = yield* billyAnswerAfter(
    socket,
    yield* ownerTextOf(socket, clientMessageId)
  );
  return { lines, replyText: reply._tag === "BillyText" ? reply.text : "" };
});

export const sayInApp = Effect.fnUntraced(function* sayInApp(
  socket: DeviceSocket,
  text: string,
  replyTo: string | undefined
) {
  const { lines, replyText } = yield* exchange(socket, text, {
    sends: 1,
    ...(replyTo === undefined ? {} : { replyTo }),
  });
  return [
    ...(replyTo === undefined ? [] : [`The next text is about ${replyTo}`]),
    ...lines,
    `Reply in the app: "${replyText}"`,
  ];
});
