import type { UploadMetadata } from "@repo/contracts/upload";
import { maxTakenFileBytes } from "@repo/contracts/upload";
import { beforeEach, describe, expect, it } from "vitest";

import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import {
  deviceClient,
  newClientMessageId,
  rowsOf,
  waitFor,
  waitForInboxDone,
} from "./device-client.ts";
import { pairedOwner, uploadRequest } from "./device-requests.ts";
import { fakeApp } from "./fake-app-channel.ts";
import {
  fakeExtraction,
  fakeModel,
  fakeTranscription,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { everyStoreText, tapApprove } from "./forget-test-agent.ts";
import { toolOutputOf } from "./mcp-approval-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const audio = new Uint8Array([1, 2, 3]);

const voiceMemo = (
  overrides: Partial<UploadMetadata> = {}
): UploadMetadata => ({
  clientMessageId: newClientMessageId(),
  mediaType: "audio/mp4",
  byteSize: audio.byteLength,
  recordedByOwner: true,
  durationSeconds: 4,
  ...overrides,
});

const billyTexts = (ownerId: string) =>
  rowsOf<{ text: string }>(
    ownerId,
    "SELECT text FROM display_transcript_items WHERE kind = 'BillyText' ORDER BY cursor"
  );

const waitForBillyText = async (ownerId: string, part: string) => {
  await waitFor(async () => {
    expect(JSON.stringify(await billyTexts(ownerId))).toContain(part);
  });
  await waitForInboxDone(ownerId);
};

const filesFoundInApp = async (
  ownerId: string,
  client: Awaited<ReturnType<typeof deviceClient>>,
  query: string
) => {
  scriptModel([
    { callTool: notesToolName, input: { op: "search", query } },
    { say: "Looked" },
  ]);
  await client.sendText(newClientMessageId(), "where is it?");
  await waitForInboxDone(ownerId);
  return JSON.parse(toolOutputOf(notesToolName)).value.files;
};

beforeEach(() => {
  resetFakes();
  fakeApp.useMobileChannel();
});

describe("a voice memo of the app", { timeout: 30_000 }, () => {
  it("is one File for a resend, and its transcript is the Owner's words", async () => {
    const { ownerId } = await pairedOwner(87_001);
    const client = await deviceClient(ownerId);
    fakeTranscription.text = "water the plants on Friday";
    scriptModel([{ say: "Friday it is" }]);
    const metadata = voiceMemo();

    const first = await uploadRequest(client.device, metadata, audio);
    const resent = await uploadRequest(client.device, metadata, audio);
    await waitForBillyText(ownerId, "Friday it is");

    expect([first.status, resent.status]).toEqual([200, 200]);
    expect(await resent.json()).toEqual({
      clientMessageId: metadata.clientMessageId,
    });
    expect(
      await rowsOf(
        ownerId,
        "SELECT kind, channel, origin, trust_level, extract_state FROM files"
      )
    ).toEqual([
      {
        kind: "voice",
        channel: "app",
        origin: "owner_sent",
        trust_level: "owner",
        extract_state: "done",
      },
    ]);
    expect(await rowsOf(ownerId, "SELECT text FROM inbox_events")).toEqual([
      { text: "water the plants on Friday" },
    ]);
    const page = await client.read({ _tag: "ReadNewest" });
    expect(page.items[0]).toMatchObject({
      _tag: "OwnerText",
      channelMessageId: metadata.clientMessageId,
      text: "",
      file: { kind: "voice", name: expect.stringContaining("Voice message") },
    });
  });

  it("is Untrusted Content when it is an audio file and not a memo", async () => {
    const { ownerId, device } = await pairedOwner(87_002);

    await uploadRequest(
      device,
      voiceMemo({ recordedByOwner: false, mediaType: "audio/mpeg" }),
      audio
    );
    await waitFor(async () => {
      expect(await rowsOf(ownerId, "SELECT trust_level FROM files")).toEqual([
        { trust_level: "untrusted" },
      ]);
    });
    await waitForInboxDone(ownerId);
  });
});

describe(
  "a file that the app cannot give to Billy",
  { timeout: 30_000 },
  () => {
    it.each([
      {
        name: "a file over 20 MB",
        metadata: { byteSize: maxTakenFileBytes + 1 },
        bytes: new Uint8Array(),
        said: "too large for me to take",
        userId: 87_003,
      },
    ])("keeps no File of $name and says so in the app", async (example) => {
      const { ownerId, device } = await pairedOwner(example.userId);

      const response = await uploadRequest(
        device,
        voiceMemo(example.metadata),
        example.bytes
      );
      await waitForBillyText(ownerId, example.said);

      expect(response.status).toBe(200);
      expect(await rowsOf(ownerId, "SELECT * FROM files")).toEqual([]);
    });

    it("takes nothing without a Device, bytes, or readable metadata", async () => {
      const { ownerId } = await pairedOwner(87_005);
      const { device } = await deviceClient(ownerId);
      const { device: stranger } = await pairedOwner(87_007);

      const responses = [
        await uploadRequest(null, voiceMemo(), audio),
        await uploadRequest(
          {
            ...device,
            deviceSecret: stranger.deviceSecret,
          },
          voiceMemo(),
          audio
        ),
        await uploadRequest(device, "{}", audio),
        await uploadRequest(device, voiceMemo()),
      ];
      const statuses = responses.map(({ status }) => status);

      expect(statuses).toEqual([401, 401, 400, 400]);
      expect(await rowsOf(ownerId, "SELECT * FROM inbox_events")).toEqual([]);
      expect(fakeModel.doGenerateCalls).toHaveLength(0);
    });
  }
);

describe("a Forget of a File of the app", { timeout: 30_000 }, () => {
  it("removes the File that its caption found, and the caption from each table", async () => {
    const { ownerId } = await pairedOwner(87_006);
    const client = await deviceClient(ownerId);
    fakeExtraction.text = "Model X200";
    await uploadRequest(
      client.device,
      {
        clientMessageId: newClientMessageId(),
        mediaType: "image/jpeg",
        byteSize: audio.byteLength,
        recordedByOwner: false,
        caption: "Boiler manual",
      },
      audio
    );
    await waitFor(async () => {
      expect(await billyTexts(ownerId)).not.toEqual([]);
    });
    await waitForInboxDone(ownerId);
    const [file] = await rowsOf<{ file_id: string }>(
      ownerId,
      "SELECT file_id FROM files"
    );
    expect(await filesFoundInApp(ownerId, client, "boiler")).toEqual([
      expect.objectContaining({
        fileId: file?.file_id,
        ownerCaption: "Boiler manual",
      }),
    ]);
    scriptModel([
      {
        callTool: forgetPreviewToolName,
        input: {
          noteIds: [],
          profileEntryIds: [],
          fileIds: [file?.file_id ?? ""],
        },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await telegramWebhook(
      textUpdate({ fromUserId: 87_006, text: "Forget my photo" })
    );
    const waitingPlan = () =>
      rowsOf<{ pending_approval_id: string; channel_message_id: string }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
      );
    await waitFor(async () => {
      expect(await waitingPlan()).toHaveLength(1);
    });
    const [approval] = await waitingPlan();

    await tapApprove(87_006, {
      pendingApprovalId: approval?.pending_approval_id ?? "",
      messageId: Number(approval?.channel_message_id),
    });
    await waitFor(async () => {
      expect(await rowsOf(ownerId, "SELECT * FROM files")).toEqual([]);
    });

    expect(
      await rowsOf(
        ownerId,
        "SELECT * FROM display_transcript_items WHERE file_id IS NOT NULL"
      )
    ).toEqual([]);
    const kept = await everyStoreText(ownerId);
    expect(kept.filter((row) => /boiler|x200/iu.test(row))).toEqual([]);
    expect(await filesFoundInApp(ownerId, client, "boiler X200")).toEqual([]);
  });
});
