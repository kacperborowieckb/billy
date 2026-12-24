import type { ServerFrame } from "@repo/contracts/device-socket";
import type { DocumentFrame, TranscriptItem } from "@repo/contracts/transcript";
import { Effect } from "effect";

import {
  itemLine,
  newestApprovalsItem,
  pressNewestApproval,
} from "./device-approval.ts";
import { instanceTarget, pairedSocket } from "./device-chat.ts";
import { newestItems, pressLines } from "./device-press.ts";
import {
  newClientMessageId,
  readAfter,
  replyTimeout,
} from "./device-socket-client.ts";
import type { DeviceSocket } from "./device-socket-client.ts";
import { FrameMissing } from "./frame-missing.ts";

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
