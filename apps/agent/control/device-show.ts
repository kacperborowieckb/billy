import type { ServerFrame } from "@repo/contracts/device-socket";
import type {
  DocumentFrame,
  ShownUndoButton,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { Effect } from "effect";

import {
  itemLine,
  newestApprovalsItem,
  pressNewestApproval,
} from "./device-approval.ts";
import { instanceTarget, pairedSocket } from "./device-chat.ts";
import {
  isPage,
  newClientMessageId,
  readAfter,
  replyTimeout,
} from "./device-socket-client.ts";
import type { DeviceSocket } from "./device-socket-client.ts";
import { FrameMissing } from "./frame-missing.ts";

const newestItems = Effect.fnUntraced(function* newestItems(
  socket: DeviceSocket
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadNewest" });
  const page = yield* socket.frameAfter(after, "Page", isPage);
  return page.items;
});

const nextDocumentItem = Effect.fnUntraced(
  function* nextDocumentItem(socket: DeviceSocket, from: TranscriptItem) {
    let readFrom = from;
    for (;;) {
      const changes = socket.frames.length;
      const page = yield* readAfter(socket, readFrom);
      const found = page.items.find((item) => item._tag === "BillyDocument");
      if (found !== undefined) {
        return found;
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
      Effect.fail(new FrameMissing({ wanted: "BillyDocument item" })),
  })
);

const readDocument = Effect.fnUntraced(function* readDocument(
  socket: DeviceSocket,
  itemId: string
) {
  const after = socket.frames.length;
  socket.send({ _tag: "ReadDocument", itemId });
  return yield* socket.frameAfter(
    after,
    "Document",
    (frame): frame is DocumentFrame =>
      frame._tag === "Document" && frame.itemId === itemId
  );
});

const detailsLines = Effect.fnUntraced(function* detailsLines(
  socket: DeviceSocket
) {
  const card = yield* newestApprovalsItem(socket);
  const [approval] = card.approvals;
  const newest = (yield* newestItems(socket)).at(-1);
  if (approval === undefined || newest === undefined) {
    return yield* new FrameMissing({ wanted: "an Approval in the item" });
  }
  socket.send({
    _tag: "ShowApprovalDetails",
    pressId: yield* newClientMessageId,
    pendingApprovalId: approval.pendingApprovalId,
  });
  const sent = yield* nextDocumentItem(socket, newest);
  const document = yield* readDocument(socket, sent.itemId);
  return [`Details of "${approval.summary}":`, document.text];
});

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

const pressLines = Effect.fnUntraced(function* pressLines(
  socket: DeviceSocket,
  label: string
) {
  const button = newestButton(yield* newestItems(socket), label);
  if (button === undefined) {
    return yield* new FrameMissing({ wanted: `a "${label}" button` });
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

export const showThroughDevice = Effect.fnUntraced(function* showThroughDevice({
  workerUrl,
  ownerId,
  details,
  approve,
  press,
}: {
  readonly workerUrl: string;
  readonly ownerId: string;
  readonly details: boolean;
  readonly approve: boolean;
  readonly press: string | undefined;
}) {
  const target = yield* instanceTarget(workerUrl, ownerId);
  const { device, socket } = yield* pairedSocket(target);
  const lines = [
    ...target.openingLines,
    `Paired Device ${device.deviceId} with a one-time code`,
  ];
  if (press !== undefined) {
    lines.push(...(yield* pressLines(socket, press)));
  }
  if (details) {
    lines.push(...(yield* detailsLines(socket)));
  }
  if (approve) {
    lines.push(...(yield* pressNewestApproval(socket, 1, false)));
  }
  lines.push(
    "Display transcript, newest page:",
    ...(yield* newestItems(socket)).map(itemLine)
  );
  return lines.join("\n");
}, Effect.scoped);
