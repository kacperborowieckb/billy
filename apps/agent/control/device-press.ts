import type { ServerFrame } from "@repo/contracts/device-socket";
import type {
  ShownUndoButton,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { Effect } from "effect";

import {
  isPage,
  newClientMessageId,
  replyTimeout,
} from "./device-socket-client.ts";
import type { DeviceSocket } from "./device-socket-client.ts";
import { FrameMissing } from "./frame-missing.ts";

export const newestItems = Effect.fnUntraced(function* newestItems(
  socket: DeviceSocket
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadNewest" });
  const page = yield* socket.frameAfter(after, "Page", isPage);
  return page.items;
});

export const waitForPictures = Effect.fnUntraced(
  function* waitForPictures(socket: DeviceSocket, count: number) {
    for (;;) {
      const changes = socket.frames.length;
      const items = yield* newestItems(socket);
      if (
        items.filter(({ _tag }) => _tag === "BillyDocument").length >= count
      ) {
        return;
      }
      yield* socket.frameAfter(
        changes,
        "TranscriptChanged",
        (frame): frame is ServerFrame => frame._tag === "TranscriptChanged"
      );
    }
  },
  (wait, _socket, count) =>
    Effect.timeoutOrElse(wait, {
      duration: replyTimeout,
      orElse: () =>
        Effect.fail(
          new FrameMissing({ wanted: `${count} BillyDocument items` })
        ),
    })
);

const buttonsByItem = (items: readonly TranscriptItem[]) => {
  const shown = new Map<string, readonly ShownUndoButton[]>();
  for (const item of items) {
    if (item._tag === "BillyText" && item.undoButtons !== undefined) {
      shown.set(item.itemId, item.undoButtons);
    }
    if (item._tag === "BillyTextEdited") {
      shown.set(item.editsItemId, item.undoButtons);
    }
  }
  return shown;
};

const newestButton = (items: readonly TranscriptItem[], label: string) =>
  [...buttonsByItem(items)]
    .flatMap(([itemId, buttons]) =>
      buttons
        .filter((button) => button.label === label)
        .map(({ receiptItemId }) => ({ itemId, receiptItemId }))
    )
    .at(-1);

export const pressLines = Effect.fnUntraced(function* pressLines(
  socket: DeviceSocket,
  label: string
) {
  const button = newestButton(yield* newestItems(socket), label);
  if (button === undefined) {
    return yield* new FrameMissing({ wanted: `"${label}" button` });
  }
  const pressId = yield* newClientMessageId;
  const after = socket.frames.length;
  socket.send({ _tag: "PressUndo", pressId, ...button });
  const answered = yield* socket.frameAfter(
    after,
    "PressAnswered",
    (frame): frame is Extract<ServerFrame, { _tag: "PressAnswered" }> =>
      frame._tag === "PressAnswered" && frame.pressId === pressId
  );
  return [
    `App PressUndo "${label}" -> PressAnswered${answered.notice === undefined ? "" : `: "${answered.notice}"`}`,
  ];
});
