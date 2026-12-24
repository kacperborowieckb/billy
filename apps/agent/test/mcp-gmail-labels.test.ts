import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import {
  fakeGmailInbox,
  fakeGmailThreadIds,
} from "../control/mcp-flow/fake-gmail-inbox.ts";
import type { FakeMail } from "../control/mcp-flow/fake-gmail-inbox.ts";
import { fakeGmailTravelLabel } from "../control/mcp-flow/fake-gmail-labels.ts";
import { createFakeGmailMailbox } from "../control/mcp-flow/fake-gmail.ts";
import {
  blockedCallReason,
  unaskedChangeLimitReason,
} from "../src/approval/tool-gate.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import {
  gmailCall,
  gmailCatalogId,
  useGmailServer,
} from "./gmail-connection.ts";
import {
  approvalsOf,
  askForCall,
  ownerWithConnection,
  pressApprove,
  toolOutputOf,
} from "./mcp-approval-flow.ts";
import { pressOldButton } from "./old-undo-button.ts";
import { withTold } from "./receipt-lines.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const { trip, newsletter } = fakeGmailThreadIds;
const travel = fakeGmailTravelLabel.id;

const messageIdsOf = (threadId: string) =>
  fakeGmailInbox
    .filter((mail) => mail.threadId === threadId)
    .map(({ id }) => id);

const [firstTripMail = "", ownReply = "", lastTripMail = ""] =
  messageIdsOf(trip);
const [newsletterMail = ""] = messageIdsOf(newsletter);

const mailboxWith = (
  labelIdsOf: Readonly<Record<string, readonly string[]>> = {}
) => {
  const mails = fakeGmailInbox.map((mail): FakeMail => ({
    ...mail,
    labelIds: labelIdsOf[mail.id] ?? mail.labelIds,
  }));
  const mailbox = createFakeGmailMailbox({ mails });
  fakeMcpServer.answerWith(mailbox.answerTool);
  return mailbox;
};

const say = async (userId: number, reply: string) => {
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "clean my inbox" })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.at(-1)?.body.text).toContain(reply),
    { timeout: 10_000 }
  );
};

const change = async (
  userId: number,
  ...calls: readonly ReturnType<typeof gmailCall>[]
) => {
  const ownerId = await ownerWithConnection(userId, gmailCatalogId);
  scriptModel([...calls, { say: "Changed." }]);
  await say(userId, "Changed.");
  return ownerId;
};

const undosOf = (ownerId: string) =>
  rowsOf<{ undone_at: string | null }>(
    ownerId,
    "SELECT undone_at FROM receipt_undos"
  );

const tapUndo = async (userId: number) => {
  const answered = fakeTelegram.pressAnswers.length;
  await pressOldButton(userId, "u1");
  await vi.waitFor(
    () => expect(fakeTelegram.pressAnswers.length).toBeGreaterThan(answered),
    { timeout: 10_000 }
  );
};

beforeEach(() => {
  resetFakes();
  useGmailServer();
});

describe("a label change in Gmail", { timeout: 60_000 }, () => {
  it.each([
    {
      name: "archives a conversation and gives the inbox back only to the mails that had it",
      userId: 106_301,
      sender: "ana@example.com",
      earlier: {},
      call: gmailCall("unlabel_thread", {
        threadId: trip,
        labelIds: ["INBOX"],
      }),
      after: {
        [firstTripMail]: ["CATEGORY_PERSONAL"],
        [ownReply]: ["SENT"],
        [lastTripMail]: ["CATEGORY_PERSONAL", "UNREAD"],
      },
    },
    {
      name: "labels a conversation and keeps the label of the mail that already had it",
      userId: 106_302,
      sender: "ana@example.com",
      earlier: { [firstTripMail]: ["INBOX", travel] },
      call: gmailCall("label_thread", { threadId: trip, labelIds: [travel] }),
      after: {
        [firstTripMail]: ["INBOX", travel],
        [ownReply]: [travel, "SENT"],
        [lastTripMail]: ["CATEGORY_PERSONAL", "INBOX", travel, "UNREAD"],
      },
    },
    {
      name: "marks one mail as read",
      userId: 106_303,
      sender: "ana@example.com",
      earlier: {},
      call: gmailCall("unlabel_message", {
        messageId: lastTripMail,
        labelIds: ["UNREAD"],
      }),
      after: { [lastTripMail]: ["CATEGORY_PERSONAL", "INBOX"] },
    },
    {
      name: "marks a mail with no label as unread",
      userId: 106_304,
      sender: "ana@example.com",
      earlier: { [lastTripMail]: [] },
      call: gmailCall("label_message", {
        messageId: lastTripMail,
        labelIds: ["UNREAD"],
      }),
      after: { [lastTripMail]: ["UNREAD"] },
    },
    {
      name: "moves a mail to another tab and back to its earlier tab",
      userId: 106_305,
      sender: "letter@garden.example.com",
      earlier: {},
      call: gmailCall("update_message_labels", {
        messageId: newsletterMail,
        addLabelIds: ["CATEGORY_UPDATES"],
        removeLabelIds: ["UNREAD", "STARRED"],
      }),
      after: { [newsletterMail]: ["CATEGORY_UPDATES", "INBOX"] },
    },
  ])("$name", async ({ userId, sender, earlier, call, after }) => {
    const { labels } = mailboxWith(earlier);
    const before = labels();

    const ownerId = await change(userId, call);

    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(labels()).toEqual({ ...before, ...after });
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
      withTold("Changed.", `I changed something from "${sender}" in Gmail.`)
    );
    expect(fakeTelegram.sent.at(-1)?.body.reply_markup).toBeUndefined();

    await tapUndo(userId);

    await vi.waitFor(() => expect(labels()).toEqual(before));
  });

  it("keeps no undo for a mail that already has the label", async () => {
    const { labels } = mailboxWith({ [newsletterMail]: ["INBOX", travel] });
    const before = labels();

    const ownerId = await change(
      106_306,
      gmailCall("label_thread", { threadId: newsletter, labelIds: [travel] })
    );

    expect(labels()).toEqual(before);
    expect(await undosOf(ownerId)).toEqual([]);
  });

  it("keeps the Undo when only a part of it ran, and the next tap finishes it", async () => {
    const mailbox = mailboxWith();
    const before = mailbox.labels();
    let failing = true;
    fakeMcpServer.answerWith((tool, args, params) =>
      failing &&
      tool === "update_message_labels" &&
      args["messageId"] === lastTripMail
        ? textResult("Backend error", true)
        : mailbox.answerTool(tool, args, params)
    );
    const ownerId = await change(
      106_307,
      gmailCall("unlabel_thread", { threadId: trip, labelIds: ["INBOX"] })
    );

    await tapUndo(106_307);

    expect(mailbox.labels()[firstTripMail]).toContain("INBOX");
    expect(mailbox.labels()[lastTripMail]).not.toContain("INBOX");
    expect(await undosOf(ownerId)).toEqual([{ undone_at: null }]);

    failing = false;
    await tapUndo(106_307);

    await vi.waitFor(() => expect(mailbox.labels()).toEqual(before));
  });

  it("asks with the subject when code cannot read the labels first", async () => {
    const mailbox = mailboxWith();
    fakeMcpServer.answerWith((tool, args, params) =>
      args["messageFormat"] === "METADATA_ONLY"
        ? textResult("Backend error", true)
        : mailbox.answerTool(tool, args, params)
    );

    await askForCall(
      106_308,
      gmailCall("unlabel_thread", { threadId: trip, labelIds: ["INBOX"] })
    );

    await vi.waitFor(() =>
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
        'Gmail: remove the label "INBOX" from "Our trip to Porto" (name from Gmail)'
      )
    );
    expect(mailbox.writes).toEqual([]);
  });

  it("stops at the change limit of the run", async () => {
    const mailbox = mailboxWith();
    const threadIds = [
      newsletter,
      fakeGmailThreadIds.shopNewsletter,
      fakeGmailThreadIds.parcelNotice,
      fakeGmailThreadIds.signInNotice,
    ];

    await change(
      106_309,
      ...threadIds.map((threadId) =>
        gmailCall("unlabel_thread", { threadId, labelIds: ["INBOX"] })
      )
    );

    expect(
      mailbox.writes.map(({ arguments: args }) => args["threadId"])
    ).toEqual(threadIds.slice(0, 3));
    expect(toolOutputOf()).toContain(unaskedChangeLimitReason);
  });
});

describe("the move of a mail to the trash", { timeout: 60_000 }, () => {
  it.each([
    {
      tool: "trash_thread",
      userId: 106_310,
      args: { threadId: trip },
      line: 'Gmail: move to Trash the conversation "Our trip to Porto" (name from Gmail)',
      trashed: [firstTripMail, ownReply, lastTripMail],
    },
    {
      tool: "trash_message",
      userId: 106_311,
      args: { messageId: newsletterMail },
      line: 'Gmail: move to Trash "The Garden Letter: ten plants for the wi..." (name from Gmail)',
      trashed: [newsletterMail],
    },
  ])(
    "$tool waits for one tap, which also answers the question of Google",
    async ({ tool, userId, args, line, trashed }) => {
      const mailbox = mailboxWith();

      const { ownerId, approval } = await askForCall(
        userId,
        gmailCall(tool, args)
      );

      await vi.waitFor(() =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toContain(line)
      );
      expect(mailbox.writes).toEqual([]);

      const [asked = approval] = await approvalsOf(ownerId);
      scriptModel([{ say: "It is in the trash." }]);
      await pressApprove(userId, asked);

      await vi.waitFor(() =>
        expect(mailbox.writes.map(({ outcome }) => outcome)).toEqual([
          "Asked",
          "Allowed",
        ])
      );
      await vi.waitFor(() =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
          "It is in the trash."
        )
      );
      expect(await approvalsOf(ownerId)).toHaveLength(1);
      expect(
        Object.entries(mailbox.labels())
          .filter(([, labelIds]) => labelIds.includes("TRASH"))
          .map(([id]) => id)
      ).toEqual(trashed);
    }
  );
});

describe("a blocked Gmail tool", { timeout: 60_000 }, () => {
  it.each(
    [
      ["create_filter", { criteria: { from: "a@example.com" }, action: {} }],
      ["create_label", { displayName: "Travel" }],
      ["update_label", { labelId: travel }],
      ["mark_thread_spam", { threadId: trip }],
      ["mark_message_spam", { messageId: lastTripMail }],
      ["unmark_thread_spam", { threadId: trip }],
      ["unmark_message_spam", { messageId: lastTripMail }],
      [
        "apply_sensitive_thread_label",
        { threadId: trip, labelOption: "TRASH" },
      ],
      [
        "apply_sensitive_message_label",
        { messageId: lastTripMail, labelOption: "SPAM" },
      ],
      ["untrash_thread", { threadId: trip }],
      ["untrash_message", { messageId: lastTripMail }],
      ["label_thread", { threadId: trip, labelIds: [travel, "TRASH"] }],
      ["label_message", { messageId: lastTripMail, labelIds: ["SPAM"] }],
      ["unlabel_thread", { threadId: trip, labelIds: ["TRASH"] }],
      ["unlabel_message", { messageId: lastTripMail, labelIds: ["TRASH"] }],
      [
        "update_message_labels",
        { messageId: lastTripMail, removeLabelIds: ["TRASH"] },
      ],
    ].map(([tool, args], index) => ({
      tool: tool as string,
      args: args as Record<string, unknown>,
      userId: 106_320 + index,
    }))
  )("never runs: $tool with $args", async ({ tool, args, userId }) => {
    const mailbox = mailboxWith();

    const ownerId = await change(userId, gmailCall(tool, args));

    expect(toolOutputOf()).toContain(blockedCallReason);
    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(mailbox.writes).toEqual([]);
  });
});
