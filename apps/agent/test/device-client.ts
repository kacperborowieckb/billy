import type {
  PressApprovalFrame,
  ShowApprovalDetailsFrame,
} from "@repo/contracts/approval";
import type { ClientFrame, ServerFrame } from "@repo/contracts/device-socket";
import {
  clientFrameText,
  serverFrameOfText,
} from "@repo/contracts/device-socket";
import type { GrantsFrame } from "@repo/contracts/grants";
import type { ProgressFrame } from "@repo/contracts/routine-progress";
import { clientMessageIdOf } from "@repo/contracts/transcript";
import type {
  ClientMessageId,
  PageFrame,
  PageRead,
  TranscriptItem,
} from "@repo/contracts/transcript";
import { env, runInDurableObject } from "cloudflare:test";
import { Option } from "effect";
import { expect, vi } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { newCode, openSocket, pair } from "./device-requests.ts";

export const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

export const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

export const waitFor = (check: () => unknown) =>
  vi.waitFor(check, { timeout: 10_000 });

export const waitForInboxDone = (ownerId: string) =>
  waitFor(async () => {
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([]);
  });

let clientMessageCount = 0;

export const newClientMessageId = (): ClientMessageId => {
  clientMessageCount += 1;
  return clientMessageIdOf(
    Date.now() + clientMessageCount,
    crypto.getRandomValues(new Uint8Array(10))
  );
};

export const deviceClient = async (ownerId: string) => {
  const device = await pair(await newCode(ownerId));
  const { socket, connected } = await openSocket(device);
  const frames: ServerFrame[] = [];
  socket.addEventListener("message", (event) => {
    Option.map(serverFrameOfText(event.data), (frame) => frames.push(frame));
  });
  await connected;

  const send = (frame: ClientFrame) => {
    socket.send(clientFrameText(frame));
  };

  const nextFrameWhere = async <Frame extends ServerFrame>(
    isWanted: (frame: ServerFrame) => frame is Frame,
    after: number
  ) => {
    let found: Frame | undefined;
    await waitFor(() => {
      found = frames.slice(after).find(isWanted);
      expect(found).toBeDefined();
    });
    if (found === undefined) {
      throw new Error("The wanted frame did not arrive");
    }
    return found;
  };

  const sendText = (
    clientMessageId: ClientMessageId,
    text: string,
    repliedToChannelMessageId?: string
  ) => {
    const after = frames.length;
    send({
      _tag: "SendText",
      clientMessageId,
      text,
      ...(repliedToChannelMessageId === undefined
        ? {}
        : { repliedToChannelMessageId }),
    });
    return nextFrameWhere(
      (frame): frame is Extract<ServerFrame, { _tag: "TextStored" }> =>
        frame._tag === "TextStored" &&
        frame.clientMessageId === clientMessageId,
      after
    );
  };

  const read = (pageRead: PageRead) => {
    const after = frames.length;
    send(pageRead);
    return nextFrameWhere(
      (frame): frame is PageFrame => frame._tag === "Page",
      after
    );
  };

  const readDocument = (itemId: string) => {
    const after = frames.length;
    send({ _tag: "ReadDocument", itemId });
    return nextFrameWhere(
      (
        frame
      ): frame is Extract<ServerFrame, { _tag: "Document" | "NoDocument" }> =>
        (frame._tag === "Document" || frame._tag === "NoDocument") &&
        frame.itemId === itemId,
      after
    );
  };

  const press = (frame: Omit<PressApprovalFrame, "_tag">) => {
    const after = frames.length;
    send({ _tag: "PressApproval", ...frame });
    return nextFrameWhere(
      (stored): stored is Extract<ServerFrame, { _tag: "PressStored" }> =>
        stored._tag === "PressStored" && stored.pressId === frame.pressId,
      after
    );
  };

  const showDetails = (frame: Omit<ShowApprovalDetailsFrame, "_tag">) => {
    send({ _tag: "ShowApprovalDetails", ...frame });
  };

  const readProgress = () => {
    const after = frames.length;
    send({ _tag: "ReadProgress" });
    return nextFrameWhere(
      (frame): frame is ProgressFrame => frame._tag === "Progress",
      after
    );
  };

  const grantsAfter = (frame: ClientFrame) => {
    const after = frames.length;
    send(frame);
    return nextFrameWhere(
      (answer): answer is GrantsFrame => answer._tag === "Grants",
      after
    );
  };

  const pressAnswerOf = (pressId: string) =>
    nextFrameWhere(
      (answered): answered is Extract<ServerFrame, { _tag: "PressAnswered" }> =>
        answered._tag === "PressAnswered" && answered.pressId === pressId,
      0
    );

  return {
    device,
    socket,
    frames,
    sendText,
    read,
    readDocument,
    press,
    showDetails,
    pressAnswerOf,
    readProgress,
    grantsAfter,
  };
};

export const shownOf = (items: readonly TranscriptItem[]) =>
  items.map((item) => {
    switch (item._tag) {
      case "BillyReaction": {
        return [item._tag, item.channel, item.emoji];
      }
      case "BillyDocument": {
        return [item._tag, item.channel, item.filename];
      }
      case "BillyOwnerProofLink": {
        return [item._tag, item.channel, item.label, item.edgePath];
      }
      case "BillyApprovals":
      case "ApprovalsEdited": {
        return [
          item._tag,
          item.channel,
          item.approvals.map(({ summary, status }) => [summary, status]),
        ];
      }
      default: {
        return [item._tag, item.channel, item.text];
      }
    }
  });
