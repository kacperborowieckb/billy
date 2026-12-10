import type { PressApprovalFrame } from "@repo/contracts/approval";
import type { ServerFrame } from "@repo/contracts/device-socket";
import type {
  PageFrame,
  ShownApproval,
  ShownUndoButton,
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

const approvalLine = (approval: ShownApproval) =>
  `${approval.summary}${approval.status === undefined ? "" : ` [${approval.status}]`}`;

const approvalsText = (approvals: readonly ShownApproval[]) =>
  approvals.map(approvalLine).join(" | ");

const buttonsText = (buttons: readonly ShownUndoButton[] | undefined) =>
  buttons === undefined || buttons.length === 0
    ? ""
    : ` [buttons: ${buttons.map(({ label }) => label).join(", ")}]`;

export const itemLine = (item: TranscriptItem) => {
  const head = `  ${item.cursor} ${item._tag} (${item.channel})`;
  switch (item._tag) {
    case "BillyReaction": {
      return `${head}: ${item.emoji} on ${item.reactsToChannelMessageId}`;
    }
    case "BillyOwnerProofLink": {
      return `${head}: button "${item.label}" to ${item.edgePath}`;
    }
    case "BillyDocument": {
      return `${head}: file ${item.filename}`;
    }
    case "BillyApprovals": {
      return `${head}: ${approvalsText(item.approvals)}`;
    }
    case "ApprovalsEdited": {
      return `${head} of ${item.editsItemId}: ${approvalsText(item.approvals)}`;
    }
    case "BillyTextEdited": {
      return `${head} of ${item.editsItemId}: "${item.text}"${buttonsText(item.undoButtons)}`;
    }
    default: {
      const text =
        item._tag === "BillyText"
          ? `"${item.text}"${buttonsText(item.undoButtons)}`
          : `"${item.text}"`;
      return item.repliedTo === undefined
        ? `${head}: ${text}`
        : `${head}: ${text} in reply to ${item.repliedTo.channelMessageId}`;
    }
  }
};

type ApprovalsItem = Extract<TranscriptItem, { _tag: "BillyApprovals" }>;

const allowingAnswerOf = (
  approval: ShownApproval
): Pick<PressApprovalFrame, "answer" | "choice"> =>
  approval.serverQuestion === undefined && approval.proposal === undefined
    ? { answer: "approve" }
    : { answer: "choose", choice: 0 };

export const newestApprovalsItem = Effect.fnUntraced(
  function* newestApprovalsItem(socket: DeviceSocket) {
    const after = socket.frames.length;
    socket.send({ _tag: "ReadNewest" });
    const page = yield* socket.frameAfter(after, "Page", isPage);
    const found = page.items.findLast(
      (item): item is ApprovalsItem => item._tag === "BillyApprovals"
    );
    if (found === undefined) {
      return yield* new FrameMissing({ wanted: "BillyApprovals item" });
    }
    return found;
  }
);

export const editOf = Effect.fnUntraced(
  function* editOf(socket: DeviceSocket, edited: ApprovalsItem) {
    let readFrom: TranscriptItem = edited;
    for (;;) {
      const changes = socket.frames.length;
      const page: PageFrame = yield* readAfter(socket, readFrom);
      const edit = page.items.find(
        (item) =>
          item._tag === "ApprovalsEdited" &&
          item.editsItemId === edited.itemId &&
          item.approvals.some(({ status }) => status !== undefined)
      );
      if (edit !== undefined) {
        return edit;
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
      Effect.fail(new FrameMissing({ wanted: "ApprovalsEdited item" })),
  })
);

export const pressNewestApproval = Effect.fnUntraced(
  function* pressNewestApproval(
    socket: DeviceSocket,
    sends: number,
    always: boolean
  ) {
    const item = yield* newestApprovalsItem(socket);
    const [approval] = item.approvals;
    if (approval === undefined) {
      return yield* new FrameMissing({ wanted: "an Approval in the item" });
    }
    const pressId = yield* newClientMessageId;
    const press: PressApprovalFrame = {
      _tag: "PressApproval",
      pressId,
      itemId: item.itemId,
      pendingApprovalId: approval.pendingApprovalId,
      ...(always ? { answer: "always" } : allowingAnswerOf(approval)),
    };
    const lines = [`App Approval message:${itemLine(item).slice(1)}`];
    for (let send = 1; send <= sends; send += 1) {
      const after = socket.frames.length;
      socket.send(press);
      yield* socket.frameAfter(
        after,
        "PressStored",
        (frame): frame is ServerFrame =>
          frame._tag === "PressStored" && frame.pressId === pressId
      );
      lines.push(
        `App PressApproval ${pressId} ${press.answer}${press.choice === undefined ? "" : ` ${press.choice}`} (send ${send} of ${sends}) -> PressStored`
      );
    }
    const edit = yield* editOf(socket, item);
    lines.push(`App Approval edit:${itemLine(edit).slice(1)}`);
    return lines;
  }
);
