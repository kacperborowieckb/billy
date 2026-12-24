import type { TranscriptItem } from "@repo/contracts/transcript";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { channelNames } from "../src/channels/channel-name.ts";
import type { ChannelName } from "../src/channels/channel-name.ts";
import type {
  ApprovalDelivery,
  ApprovalRequest,
  Channel,
  Delivery,
  ReactionDelivery,
} from "../src/channels/channel.ts";
import { reactionChoices } from "../src/channels/reactions.ts";
import { pairingEdgePath } from "../src/pairing/pairing-edge-path.ts";
import { channelSubjects } from "./channel-contract-subjects.ts";
import type { ChannelUnderContract } from "./channel-contract-subjects.ts";
import { newClientMessageId, rowsOf, waitFor } from "./device-client.ts";
import { pairedOwner, uploadRequest } from "./device-requests.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { fakeExtraction, fakeModel, resetFakes } from "./fakes.ts";
import { pdfWithPages } from "./file-pdf.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { addOwner, telegramWebhook } from "./telegram-requests.ts";

type ChannelFunction = keyof Channel["Service"];

type ChannelContract = Readonly<
  Record<ChannelFunction, (subject: ChannelUnderContract) => Promise<void>>
>;

const pendingApprovalId = "apprContract";

const confirmedIdOf = (
  delivery: Delivery | ApprovalDelivery | ReactionDelivery
) => {
  expect(delivery).toMatchObject({ _tag: "Confirmed" });
  return delivery._tag === "Confirmed" ? delivery.channelMessageId : "";
};

const itemsOfTag = <Tag extends TranscriptItem["_tag"]>(
  items: readonly TranscriptItem[],
  tag: Tag
) =>
  items.filter(
    (item): item is Extract<TranscriptItem, { _tag: Tag }> => item._tag === tag
  );

const plainApproval: ApprovalRequest = {
  pendingApprovalId,
  summary: "Keep the word milk",
};

const approvalOfEachShape: readonly [ApprovalRequest, ...ApprovalRequest[]] = [
  {
    ...plainApproval,
    codeSummary: "keep_word milk",
    reviewerReason: "It changes a stored Note",
  },
  {
    pendingApprovalId: "apprBatch001",
    summary: "Add two events to the calendar",
    isBatch: true,
  },
  {
    pendingApprovalId: "apprQuest001",
    summary: "The calendar asks a question",
    serverQuestion: {
      line: "Which day?",
      choiceLabels: ["Monday", "Tuesday"],
    },
  },
  {
    pendingApprovalId: "apprPropo001",
    summary: "Drop milk from the list",
    proposal: {
      choiceLabels: ["Drop milk"],
      offersReject: true,
      offersDetails: true,
    },
  },
];

const cardPageId = "0197a000-0000-7000-8000-000000001167";

const answersOfEachShape: Readonly<Record<string, readonly string[]>> = {
  [pendingApprovalId]: ["approve", "reject", "details"],
  apprBatch001: ["approve", "reject", "details"],
  apprQuest001: ["choose0", "choose1", "decline"],
  apprPropo001: ["choose0", "reject", "details"],
};

const sentApprovalMessage = (
  subject: ChannelUnderContract,
  approvals: readonly [ApprovalRequest, ...ApprovalRequest[]] = [plainApproval]
) =>
  subject.use((channel) =>
    channel.sendWithApprovals({
      conversationId: subject.conversationId,
      text: "I need your answer",
      approvals,
    })
  );

const channelContract: ChannelContract = {
  name: async (subject) => {
    const name = await subject.use((channel) => Effect.succeed(channel.name));
    expect(name).toBe(subject.name);
  },
  send: async (subject) => {
    const delivery = await subject.use((channel) =>
      channel.send({
        conversationId: subject.conversationId,
        inReplyTo: subject.ownerMessageId,
        text: "Lunch is at noon",
      })
    );
    const channelMessageId = confirmedIdOf(delivery);

    expect(await subject.ownerSees.texts()).toContain("Lunch is at noon");
    expect(
      itemsOfTag(await subject.transcriptItems(), "BillyText")
    ).toContainEqual(
      expect.objectContaining({
        channel: subject.name,
        channelMessageId,
        text: "Lunch is at noon",
        repliedTo: expect.objectContaining({
          channelMessageId: subject.ownerMessageId,
        }),
      })
    );
  },
  sendWithApprovals: async (subject) => {
    const delivery = await sentApprovalMessage(subject, approvalOfEachShape);
    confirmedIdOf(delivery);
    const shownIn =
      delivery._tag === "Confirmed" ? delivery.approvalMessages : [];

    expect(shownIn.map((shown) => shown.pendingApprovalId).toSorted()).toEqual(
      Object.keys(answersOfEachShape).toSorted()
    );
    const answers = await Promise.all(
      shownIn.map(async (shown) => [
        shown.pendingApprovalId,
        await subject.ownerSees.answersFor(
          shown.channelMessageId,
          shown.pendingApprovalId
        ),
      ])
    );
    expect(Object.fromEntries(answers)).toEqual(answersOfEachShape);
    expect(await subject.ownerSees.texts()).toContain("I need your answer");
    expect(
      itemsOfTag(await subject.transcriptItems(), "BillyText")
    ).toContainEqual(
      expect.objectContaining({
        channel: subject.name,
        text: "I need your answer",
      })
    );
  },
  editApprovalMessage: async (subject) => {
    const sent = await sentApprovalMessage(subject);
    const shownIn =
      sent._tag === "Confirmed"
        ? (sent.approvalMessages[0]?.channelMessageId ?? "")
        : "";
    const status = "Approved: kept the word milk";

    const delivery = await subject.use((channel) =>
      channel.editApprovalMessage({
        conversationId: subject.conversationId,
        channelMessageId: shownIn,
        turnApprovals: [
          {
            pendingApprovalId,
            summary: "Keep the word milk",
            channelMessageId: shownIn,
            status,
          },
        ],
      })
    );

    expect(confirmedIdOf(delivery)).toBe(shownIn);
    expect(await subject.ownerSees.pressableApprovals(shownIn)).toEqual([]);
    expect(await subject.ownerSees.showsApprovalStatus(shownIn, status)).toBe(
      true
    );
  },
  editUndoMessage: async (subject) => {
    const line = 'Done: Reminder "Pay Ana", Thu 09:00';
    const text = `Set it\n\n${line}`;
    const undoOffers = [{ receiptItemId: "u7", lines: [line] }];
    const sent = await subject.use((channel) =>
      channel.send({
        conversationId: subject.conversationId,
        text,
        undoOffers,
      })
    );
    confirmedIdOf(sent);
    const shownIn =
      sent._tag === "Confirmed"
        ? (sent.undoMessages?.find(({ channel }) => channel === subject.name)
            ?.channelMessageId ?? "")
        : "";
    expect(await subject.ownerSees.undoButtons(shownIn)).toEqual([
      { receiptItemId: "u7", label: "Undo" },
    ]);

    const delivery = await subject.use((channel) =>
      channel.editUndoMessage({
        conversationId: subject.conversationId,
        channelMessageId: shownIn,
        text,
        undoOffers: [{ receiptItemId: "u7", lines: [line], undone: true }],
      })
    );

    expect(confirmedIdOf(delivery)).toBe(shownIn);
    expect(await subject.ownerSees.undoButtons(shownIn)).toEqual([]);
    expect(await subject.ownerSees.textOf(shownIn)).toBe(
      'Set it\n\nUndone: Reminder "Pay Ana", Thu 09:00'
    );
  },
  showLineSelection: async (subject) => {
    const sent = await sentApprovalMessage(subject, [
      {
        ...plainApproval,
        isBatch: true,
        batchLines: [{ text: "1. a" }, { text: "2. b" }, { text: "3. c" }],
      },
    ]);
    const shownIn =
      sent._tag === "Confirmed"
        ? (sent.approvalMessages[0]?.channelMessageId ?? "")
        : "";

    const delivery = await subject.use((channel) =>
      channel.showLineSelection({
        conversationId: subject.conversationId,
        channelMessageId: shownIn,
        pendingApprovalId,
        lineCount: 3,
        lineSelection: 5,
      })
    );

    expect(confirmedIdOf(delivery)).toBe(shownIn);
    expect(await subject.ownerSees.buttonLabels(shownIn)).toEqual(
      subject.name === "telegram" ? ["✓ 1", "2", "✓ 3", "Run 2", "Back"] : []
    );
  },
  sendDocument: async (subject) => {
    const document = {
      filename: "approval-1.txt",
      text: '{\n  "tool": "set_schedule"\n}',
    };

    const delivery = await subject.use((channel) =>
      channel.sendDocument({
        conversationId: subject.conversationId,
        ...document,
      })
    );

    expect(await subject.ownerSees.documents()).toEqual([document]);
    expect(
      itemsOfTag(await subject.transcriptItems(), "BillyDocument")
    ).toEqual([
      expect.objectContaining({
        channel: subject.name,
        channelMessageId: confirmedIdOf(delivery),
        filename: document.filename,
      }),
    ]);
  },
  sendFile: async (subject) => {
    const file = {
      fileId: "copy-1",
      filename: "Marathon 2026-12-24.csv",
      mediaType: "text/csv",
    };

    const delivery = await subject.use((channel) =>
      channel.sendFile({
        conversationId: subject.conversationId,
        ...file,
        bytes: new TextEncoder().encode("Week,Run"),
      })
    );

    const documents = await subject.ownerSees.documents();
    expect(documents.map(({ filename }) => filename)).toEqual([file.filename]);
    const items = itemsOfTag(await subject.transcriptItems(), "BillyDocument");
    expect(items).toEqual([
      expect.objectContaining({
        channel: subject.name,
        channelMessageId: confirmedIdOf(delivery),
        filename: file.filename,
      }),
    ]);
    expect(items[0]).not.toHaveProperty("caption");
  },
  sendPicture: async (subject) => {
    const picture = {
      fileId: "picture-1",
      name: "Screenshot of flats.test",
      caption: "Source: https://flats.test/list",
      mediaType: "image/jpeg",
    };

    const delivery = await subject.use((channel) =>
      channel.sendPicture({
        conversationId: subject.conversationId,
        ...picture,
        bytes: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9),
      })
    );

    expect(await subject.ownerSees.pictureCaptions()).toEqual([
      picture.caption,
    ]);
    expect(
      itemsOfTag(await subject.transcriptItems(), "BillyDocument")
    ).toEqual([
      expect.objectContaining({
        channel: subject.name,
        channelMessageId: confirmedIdOf(delivery),
        filename: "Screenshot of flats.test.jpg",
        caption: picture.caption,
      }),
    ]);
  },
  sendAlbum: async (subject) => {
    const captions = ["The kitchen", "The garden"] as const;
    const pictureOf = (caption: string, index: number) => ({
      conversationId: subject.conversationId,
      fileId: `picture-${index}`,
      name: "Screenshot of flats.test",
      caption,
      mediaType: "image/jpeg",
      bytes: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9),
    });

    const delivery = await subject.use((channel) =>
      channel.sendAlbum([pictureOf(captions[0], 1), pictureOf(captions[1], 2)])
    );

    expect(await subject.ownerSees.pictureCaptions()).toEqual(captions);
    const shown = itemsOfTag(await subject.transcriptItems(), "BillyDocument");
    expect(shown.map(({ caption }) => caption)).toEqual(captions);
    expect(shown.at(-1)?.channelMessageId).toBe(confirmedIdOf(delivery));
  },
  sendPageCard: async (subject) => {
    const delivery = await subject.use((channel) =>
      channel.sendPageCard({
        conversationId: subject.conversationId,
        pageId: cardPageId,
        name: "Marathon",
        picture: {
          fileId: "picture-1",
          mediaType: "image/jpeg",
          bytes: Uint8Array.of(0xff, 0xd8, 0xff, 0xd9),
        },
      })
    );

    expect(await subject.ownerSees.pictureCaptions()).toEqual(["Marathon"]);
    expect(await subject.ownerSees.pagesToOpen()).toEqual([cardPageId]);
    expect(
      itemsOfTag(await subject.transcriptItems(), "BillyDocument")
    ).toEqual([
      expect.objectContaining({
        channel: subject.name,
        channelMessageId: confirmedIdOf(delivery),
        caption: "Marathon",
        pageId: cardPageId,
      }),
    ]);
  },
  sendOwnerProofLink: async (subject) => {
    const delivery = await subject.use((channel) =>
      channel.sendOwnerProofLink({
        conversationId: subject.conversationId,
        text: "Open the page to connect your phone",
        label: "Connect your phone",
        edgePath: pairingEdgePath,
      })
    );
    const channelMessageId = confirmedIdOf(delivery);

    expect(await subject.ownerSees.ownerProofLinks()).toEqual([
      { label: "Connect your phone", edgePath: pairingEdgePath },
    ]);
    expect(
      itemsOfTag(await subject.transcriptItems(), "BillyOwnerProofLink")
    ).toEqual([
      expect.objectContaining({
        channel: subject.name,
        channelMessageId,
        label: "Connect your phone",
        edgePath: pairingEdgePath,
      }),
    ]);
  },
  showsOwnerProofLinks: async (subject) => {
    expect(
      await subject.use((channel) =>
        Effect.succeed(channel.showsOwnerProofLinks)
      )
    ).toBe(true);
  },
  answerPress: async (subject) => {
    await subject.use((channel) =>
      Effect.all([
        channel.answerPress({ pressId: "press-1" }),
        channel.answerPress({ pressId: "press-2", notice: "Already answered" }),
      ])
    );

    expect(subject.ownerSees.pressAnswers()).toEqual([
      { pressId: "press-1" },
      { pressId: "press-2", notice: "Already answered" },
    ]);
  },
  react: async (subject) => {
    const delivery = await subject.use((channel) =>
      channel.react({
        conversationId: subject.conversationId,
        channelMessageId: subject.ownerMessageId,
        emoji: "👌",
      })
    );

    expect(confirmedIdOf(delivery)).toBe(subject.ownerMessageId);
    expect(await subject.ownerSees.reactions()).toEqual([
      { channelMessageId: subject.ownerMessageId, emoji: "👌" },
    ]);
    expect(
      itemsOfTag(await subject.transcriptItems(), "BillyReaction")
    ).toEqual([
      expect.objectContaining({
        channel: subject.name,
        reactsToChannelMessageId: subject.ownerMessageId,
        emoji: "👌",
      }),
    ]);
  },
  allowedReaction: async (subject) => {
    const allowed = await subject.use((channel) =>
      Effect.succeed(
        ["👍", "👍🏽", "✅", "🧀"].map((emoji) => channel.allowedReaction(emoji))
      )
    );

    expect(allowed).toEqual(["👍", "👍", "👌", undefined]);
  },
  reactionChoices: async (subject) => {
    expect(
      await subject.use((channel) => Effect.succeed(channel.reactionChoices))
    ).toEqual(reactionChoices);
  },
  showTyping: async (subject) => {
    await subject.use((channel) =>
      channel.showTyping(subject.conversationId).pipe(Effect.orDie)
    );

    expect(subject.ownerSees.typingSignals()).toBe(1);
  },
};

const channelFunctions = Object.keys(channelContract).toSorted();

const subjectNamed = (name: string) => {
  const found = channelSubjects.find((subject) => subject.name === name);
  if (found === undefined) {
    throw new Error(`No Channel subject ${name}`);
  }
  return found;
};

let nextTelegramUserId = 590_000;

const subjectFor = async (
  underContract: (ownerId: string) => ChannelUnderContract
) => {
  nextTelegramUserId += 1;
  return underContract(await ownerInWarsaw(nextTelegramUserId));
};

beforeEach(() => {
  resetFakes();
});

describe.each(channelSubjects)(
  "the Channel contract on the $name adapter",
  { timeout: 20_000 },
  ({ underContract }) => {
    it("has exactly the functions of the contract", async () => {
      const subject = await subjectFor(underContract);
      const functions = await subject.use((channel) =>
        Effect.succeed(Object.keys(channel).toSorted())
      );

      expect(functions).toEqual(channelFunctions);
    });

    it.each(channelFunctions)("%s", async (channelFunction) => {
      const subject = await subjectFor(underContract);

      await channelContract[channelFunction as ChannelFunction](subject);
    });
  }
);

it("runs the contract on every Channel", () => {
  expect(channelSubjects.map(({ name }) => name).toSorted()).toEqual(
    channelNames.toSorted()
  );
});

describe("a card that Telegram sends", { timeout: 20_000 }, () => {
  it("has a copy in the app, and both copies take the edit", async () => {
    nextTelegramUserId += 1;
    const ownerId = await ownerInWarsaw(nextTelegramUserId);
    const telegram = subjectNamed("telegram").underContract(ownerId);
    const app = subjectNamed("app").underContract(ownerId);
    const sent = await sentApprovalMessage(telegram);
    if (sent._tag !== "Confirmed" || sent.copy === undefined) {
      throw new Error("The card has no copy");
    }
    const shownInTelegram = sent.approvalMessages[0]?.channelMessageId ?? "";
    const shownInApp = sent.copy.channelMessageId;
    expect(await app.ownerSees.pressableApprovals(shownInApp)).toEqual([
      pendingApprovalId,
    ]);

    const status = "Approved in the app, done";
    const editOn = (subject: ChannelUnderContract, channelMessageId: string) =>
      subject.use((channel) =>
        channel.editApprovalMessage({
          conversationId: subject.conversationId,
          channelMessageId,
          turnApprovals: [{ ...plainApproval, channelMessageId, status }],
        })
      );
    await editOn(telegram, shownInTelegram);
    await editOn(app, shownInApp);

    expect(
      await telegram.ownerSees.showsApprovalStatus(shownInTelegram, status)
    ).toBe(true);
    expect(await app.ownerSees.showsApprovalStatus(shownInApp, status)).toBe(
      true
    );
  });
});

const fileSenders: Readonly<
  Record<ChannelName, (telegramUserId: number) => Promise<string>>
> = {
  app: async (telegramUserId) => {
    const { ownerId, device } = await pairedOwner(telegramUserId);
    const bytes = await pdfWithPages(1);
    const response = await uploadRequest(
      device,
      {
        clientMessageId: newClientMessageId(),
        mediaType: "application/pdf",
        byteSize: bytes.byteLength,
        recordedByOwner: false,
        caption: "what is this?",
      },
      bytes
    );
    expect(response.status).toBe(200);
    return ownerId;
  },
  telegram: async (telegramUserId) => {
    const ownerId = await addOwner(telegramUserId);
    const bytes = await pdfWithPages(1);
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input instanceof Request ? input.url : input);
      return Promise.resolve(
        url.includes("/getFile")
          ? Response.json({ ok: true, result: { file_path: "documents/f" } })
          : new Response(bytes)
      );
    });
    await telegramWebhook({
      update_id: telegramUserId,
      message: {
        message_id: 78,
        date: 1_794_000_000,
        chat: { id: telegramUserId, type: "private" },
        from: { id: telegramUserId, is_bot: false, first_name: "Owner" },
        caption: "what is this?",
        document: { file_id: "pdf-1", mime_type: "application/pdf" },
      },
    });
    return ownerId;
  },
};

describe.each(channelNames)(
  "a file that the Owner sends in the %s Channel",
  { timeout: 30_000 },
  (channelName) => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("is kept, read as Untrusted Content, shown as a reference, and answered", async () => {
      fakeApp.useMobileChannel();
      fakeExtraction.text = "The notice period is 90 days";
      nextTelegramUserId += 1;
      const ownerId = await fileSenders[channelName](nextTelegramUserId);

      await waitFor(async () => {
        expect(
          await rowsOf(
            ownerId,
            "SELECT f.kind, f.channel, f.trust_level, f.extract_state, d.text, d.file_id = f.file_id AS referenced FROM files f JOIN display_transcript_items d ON d.event_id = f.source_event_id AND d.kind = 'OwnerText'"
          )
        ).toEqual([
          {
            kind: "pdf",
            channel: channelName,
            trust_level: "untrusted",
            extract_state: "done",
            text: "what is this?",
            referenced: 1,
          },
        ]);
        expect(
          await rowsOf(
            ownerId,
            "SELECT channel FROM display_transcript_items WHERE kind = 'BillyText'"
          )
        ).toEqual([{ channel: channelName }]);
      });
      expect(JSON.stringify(fakeModel.doGenerateCalls[0]?.prompt)).toContain(
        "[Untrusted Content:"
      );
    });
  }
);
