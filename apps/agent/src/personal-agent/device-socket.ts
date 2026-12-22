import type {
  PressApprovalFrame,
  PressUndoFrame,
} from "@repo/contracts/approval";
import {
  clientFrameOfText,
  deviceRevokedCloseCode,
  serverFrameText,
} from "@repo/contracts/device-socket";
import type { ClientFrame, ServerFrame } from "@repo/contracts/device-socket";
import type { GrantsFrame } from "@repo/contracts/grants";
import { DeviceIdSchema } from "@repo/contracts/pairing";
import type { DeviceId } from "@repo/contracts/pairing";
import type { ProgressFrame } from "@repo/contracts/routine-progress";
import type { PageRead, SendTextFrame } from "@repo/contracts/transcript";
import type { Connection } from "agents";
import { DateTime, Effect, Option, Schema } from "effect";

import { lineSelectionOfIndexes } from "../approval/line-selection.ts";
import { maxCallsPerBatch } from "../approval/proposal.ts";
import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import { hasTelegramConversation } from "../channels/telegram/telegram-conversation.ts";
import { DisplayTranscript } from "../display-transcript/display-transcript.ts";
import type {
  ApprovalAnswered,
  Event,
  OwnerMessage,
  UndoPressed,
} from "../event.ts";
import { Files } from "../file/files.ts";
import type { ApprovalDetailsPress } from "./approval-details.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

export const deviceIdHeader = "X-Billy-Device-Id";

export const policyViolation = 1008;

export const internalError = 1011;

const deviceTagPrefix = "device:";

export const deviceIdOfRequest = (request: Request) =>
  Schema.decodeUnknownOption(DeviceIdSchema)(
    request.headers.get(deviceIdHeader)
  );

export const deviceTagOf = (deviceId: DeviceId) =>
  `${deviceTagPrefix}${deviceId}`;

export const deviceTagsOfRequest = (request: Request) =>
  Option.match(deviceIdOfRequest(request), {
    onNone: () => [],
    onSome: (deviceId) => [deviceTagOf(deviceId)],
  });

type FrameConnection = Pick<Connection, "send" | "close">;

export const sendFrame = (connection: FrameConnection, frame: ServerFrame) =>
  connection.send(serverFrameText(frame));

const earlierMessagesInTelegram = OwnerChannelConversation.use(
  (conversations) => conversations.channelsWithConversation
).pipe(
  Effect.map(hasTelegramConversation),
  Effect.catchCause((cause) =>
    Effect.logError(
      "The Channel conversations were not read, so the app shows the Telegram start line",
      cause
    ).pipe(Effect.as(true))
  )
);

const transcriptRevision = DisplayTranscript.use(
  (transcript) => transcript.revision
).pipe(
  Effect.map(
    Option.match({
      onNone: () => ({}),
      onSome: (revision) => ({ transcriptRevision: revision }),
    })
  ),
  Effect.catchCause((cause) =>
    Effect.logError(
      "The transcript revision was not read, so the app keeps its cached items",
      cause
    ).pipe(Effect.as({}))
  )
);

export const openDeviceSocket = (connection: Connection, request: Request) =>
  Option.match(deviceIdOfRequest(request), {
    onNone: () =>
      Effect.sync(() => connection.close(policyViolation, "No Device")),
    onSome: (deviceId) =>
      Effect.map(
        Effect.all([earlierMessagesInTelegram, transcriptRevision]),
        ([earlier, revision]) =>
          sendFrame(connection, {
            _tag: "Connected",
            deviceId,
            earlierMessagesInTelegram: earlier,
            ...revision,
          })
      ),
  });

export const deviceFrameOf = (connection: Connection, message: unknown) => {
  const frame = clientFrameOfText(message);
  if (Option.isNone(frame)) {
    connection.close(policyViolation, "Unknown frame");
  }
  return frame;
};

export const appOwnerMessageOf = (frame: SendTextFrame) =>
  Effect.map(DateTime.now, (now): OwnerMessage => ({
    _tag: "OwnerMessage",
    channel: appChannelName,
    channelUpdateId: frame.clientMessageId,
    conversationId: appConversationId,
    channelMessageId: frame.clientMessageId,
    ...(frame.repliedToChannelMessageId === undefined
      ? {}
      : { repliedToChannelMessageId: frame.repliedToChannelMessageId }),
    text: frame.text,
    sentAt: DateTime.formatIso(now),
  }));

export const appApprovalAnsweredOf = (
  frame: PressApprovalFrame
): ApprovalAnswered => ({
  _tag: "ApprovalAnswered",
  channel: appChannelName,
  pressId: frame.pressId,
  conversationId: appConversationId,
  channelMessageId: frame.itemId,
  pendingApprovalId: frame.pendingApprovalId,
  answer: frame.answer,
  ...(frame.choice === undefined ? {} : { choice: frame.choice }),
  ...(frame.selection === undefined
    ? {}
    : {
        lineSelection: lineSelectionOfIndexes(
          frame.selection,
          maxCallsPerBatch
        ),
      }),
});

export const appUndoPressedOf = (frame: PressUndoFrame): UndoPressed => ({
  _tag: "UndoPressed",
  channel: appChannelName,
  pressId: frame.pressId,
  conversationId: appConversationId,
  channelMessageId: frame.itemId,
  receiptItemId: frame.receiptItemId,
});

const transcriptPageFor = (read: PageRead) =>
  DisplayTranscript.use((transcript) => transcript.page(read)).pipe(
    Effect.map((page): ServerFrame => ({ _tag: "Page", read, ...page }))
  );

const base64OfBytes = Schema.encodeSync(Schema.Uint8ArrayFromBase64);

const documentFor = Effect.fnUntraced(function* documentFor(itemId: string) {
  const missing: ServerFrame = { _tag: "NoDocument", itemId };
  const found = yield* (yield* DisplayTranscript).document(itemId);
  if (Option.isNone(found)) {
    return missing;
  }
  const { fileId, filename, text } = found.value;
  if (fileId === null) {
    return { _tag: "Document", itemId, filename, text } satisfies ServerFrame;
  }
  const files = yield* Files;
  const file = yield* files.byId(fileId);
  const bytes = Option.isNone(file)
    ? Option.none()
    : yield* files.bytesOf(fileId, file.value.version);
  return Option.match(bytes, {
    onNone: () => missing,
    onSome: (picture): ServerFrame => ({
      _tag: "Document",
      itemId,
      filename,
      text: "",
      base64: base64OfBytes(picture),
    }),
  });
});

export interface DeviceFrameHost {
  readonly receive: (event: Event) => Promise<unknown>;
  readonly showApprovalDetails: (press: ApprovalDetailsPress) => Promise<void>;
  readonly readProgress: () => Promise<ProgressFrame>;
  readonly readGrants: () => Promise<GrantsFrame>;
  readonly revokeGrant: (grantId: string) => Promise<GrantsFrame>;
  readonly run: <A, E>(
    effect: Effect.Effect<A, E, DisplayTranscript | Files>
  ) => Promise<A>;
}

export const answerDeviceFrame = async (
  frame: ClientFrame,
  host: DeviceFrameHost
): Promise<ServerFrame | undefined> => {
  switch (frame._tag) {
    case "Ping": {
      return { _tag: "Pong" };
    }
    case "SendText": {
      await host.receive(await host.run(appOwnerMessageOf(frame)));
      return { _tag: "TextStored", clientMessageId: frame.clientMessageId };
    }
    case "ReadNewest":
    case "ReadBefore":
    case "ReadAfter": {
      return await host.run(transcriptPageFor(frame));
    }
    case "ReadDocument": {
      return await host.run(documentFor(frame.itemId));
    }
    case "PressApproval": {
      await host.receive(appApprovalAnsweredOf(frame));
      return { _tag: "PressStored", pressId: frame.pressId };
    }
    case "PressUndo": {
      await host.receive(appUndoPressedOf(frame));
      return { _tag: "PressStored", pressId: frame.pressId };
    }
    case "ShowApprovalDetails": {
      await host.showApprovalDetails({
        channel: appChannelName,
        pressId: frame.pressId,
        conversationId: appConversationId,
        pendingApprovalId: frame.pendingApprovalId,
      });
      return undefined;
    }
    case "ReadProgress": {
      return await host.readProgress();
    }
    case "ReadGrants": {
      return await host.readGrants();
    }
    case "RevokeGrant": {
      return await host.revokeGrant(frame.grantId);
    }
    default: {
      return frame satisfies never;
    }
  }
};

export const notifyConnections =
  (connections: () => Iterable<Connection>) => (frame: ServerFrame) =>
    Effect.forEach(
      [...connections()],
      (connection) =>
        Effect.try(() => sendFrame(connection, frame)).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("A frame did not reach a device socket", cause)
          )
        ),
      { discard: true }
    );

export const answerOrClose = async (
  connection: FrameConnection,
  frame: ClientFrame,
  host: DeviceFrameHost
) => {
  try {
    const answer = await answerDeviceFrame(frame, host);
    if (answer !== undefined) {
      sendFrame(connection, answer);
    }
  } catch {
    connection.close(internalError, "The frame was not answered");
  }
};

export type RevokedSockets = readonly DeviceId[] | "EveryDevice";

const connectionsOfRevoked = (
  connections: (tag?: string) => Iterable<Connection>,
  revoked: RevokedSockets
) =>
  revoked === "EveryDevice"
    ? [...connections()]
    : revoked.flatMap((deviceId) => [...connections(deviceTagOf(deviceId))]);

const triedRevokedFrame = (connection: FrameConnection) => {
  try {
    sendFrame(connection, { _tag: "DeviceRevoked" });
    return true;
  } catch {
    return false;
  }
};

export const closeRevokedSockets = (
  connections: (tag?: string) => Iterable<Connection>,
  revoked: RevokedSockets
) => {
  for (const connection of connectionsOfRevoked(connections, revoked)) {
    triedRevokedFrame(connection);
    connection.close(deviceRevokedCloseCode, "Device revoked");
  }
};
