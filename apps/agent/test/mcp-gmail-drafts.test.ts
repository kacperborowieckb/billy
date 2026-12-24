import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import {
  fakeGmailThreadIds,
  fakeGmailTripMailId,
} from "../control/mcp-flow/fake-gmail-inbox.ts";
import { createFakeGmailMailbox } from "../control/mcp-flow/fake-gmail.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  resetFakes,
  reviewRequestsOf,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import {
  gmailCall,
  gmailCatalogId,
  sentTexts,
  useGmailServer,
} from "./gmail-connection.ts";
import {
  agentOf,
  approvalsOf,
  ownerWithConnection,
  pendingProposals,
  pressApprove,
  say,
  toolOutputOf,
} from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { seedDueScheduledTask } from "./scheduled-task-seed.ts";

type MailboxOptions = NonNullable<Parameters<typeof createFakeGmailMailbox>[0]>;

const ana = "ana@example.com";
const draftRequest = "save a draft to Ana that says yes";
const draftLink = "https://mail.google.com/mail/u/0/#drafts/draft-1";
const allowed = { answer: "allow" } as const;
const notAsked = {
  answer: "ask",
  reason: "Your message does not ask for a draft.",
} as const;

const readTrip = gmailCall("get_thread", {
  threadId: fakeGmailThreadIds.trip,
});

const yesToAna = {
  to: [ana],
  subject: "Re: Our trip to Porto",
  body: "Yes, Friday works.",
};

const saveDraft = gmailCall("create_draft", yesToAna);

const mailOwner = async (userId: number, options: MailboxOptions = {}) => {
  useGmailServer();
  const ownerId = await ownerWithConnection(userId, gmailCatalogId);
  const mailbox = createFakeGmailMailbox(options);
  fakeMcpServer.answerWith(mailbox.answerTool);
  return { ownerId, mailbox };
};

const replyTo = async (
  userId: number,
  text: string,
  steps: readonly ScriptedModelStep[]
) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel(steps);
  await say(userId, text, sentBefore);
  return sentTexts().slice(sentBefore).join("\n");
};

const pendingCount = async (ownerId: string) => {
  const rows = await approvalsOf(ownerId);
  return rows.filter(({ state }) => state === "pending").length;
};

const shownProposalOf = (ownerId: string) =>
  vi.waitFor(async () => {
    const [proposal] = await pendingProposals(ownerId, 1);
    expect(proposal?.channel_message_id).toBeTruthy();
    return proposal as ApprovalRow;
  });

const buttonTexts = () =>
  fakeTelegram.sent.flatMap(({ body }) =>
    (body.reply_markup?.inline_keyboard ?? []).flat().map(({ text }) => text)
  );

beforeEach(() => {
  resetFakes();
});

describe("a draft that the Owner asks for in the chat", () => {
  it("is saved with no tap, and the message names it with its link and no button", async () => {
    const { ownerId, mailbox } = await mailOwner(952_001);

    const reply = await replyTo(952_001, draftRequest, [
      saveDraft,
      { say: "Your draft is ready." },
    ]);

    expect(reply).toBe(
      `Your draft is ready.\n\nI saved the draft "Re: Our trip to Porto" in Gmail: ${draftLink}.`
    );
    expect(mailbox.writes).toEqual([
      { tool: "create_draft", arguments: yesToAna, outcome: "Allowed" },
    ]);
    expect(mailbox.sent).toEqual([]);
    expect(buttonTexts()).toEqual([]);
    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(reviewRequestsOf()).toEqual([]);
  });

  it("is saved with no tap after a read of the mail, when the review finds the request", async () => {
    const { ownerId, mailbox } = await mailOwner(952_002);
    scriptReviewer([allowed]);

    const reply = await replyTo(952_002, "Save a draft that says yes", [
      readTrip,
      gmailCall("create_draft", {
        ...yesToAna,
        replyToMessageId: fakeGmailTripMailId,
      }),
      { say: "Your draft is ready." },
    ]);

    expect(reply).toContain(draftLink);
    expect(mailbox.writes.map(({ tool }) => tool)).toEqual(["create_draft"]);
    expect(reviewRequestsOf()).toMatchObject([
      {
        ownerMessages: [{ text: "Save a draft that says yes", current: true }],
      },
    ]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it.each([
    ["HTML", 952_003, { htmlBody: "<b>Yes</b>" }],
    [
      "an attachment",
      952_004,
      { attachments: [{ filename: "a.pdf", content: "YQ==" }] },
    ],
    ["a signature", 952_005, { includeSignature: true }],
  ])("asks for a draft with %s", async (_, userId, change) => {
    const { ownerId, mailbox } = await mailOwner(userId);
    scriptReviewer([{ answer: "ask" }]);

    await replyTo(userId, draftRequest, [
      gmailCall("create_draft", { ...yesToAna, ...change }),
      { say: "This waits for you." },
    ]);

    await vi.waitFor(async () => expect(await pendingCount(ownerId)).toBe(1));
    expect(mailbox.writes).toEqual([]);
  });

  it("is not named as saved when Gmail gives no id", async () => {
    const { mailbox } = await mailOwner(952_006, {
      answerWrite: () => textResult("Done"),
    });

    const reply = await replyTo(952_006, draftRequest, [
      saveDraft,
      { say: "I am not sure that the draft is there." },
    ]);

    expect(toolOutputOf()).toContain("unconfirmed");
    expect(reply).not.toContain("Saved in Gmail");
    expect(mailbox.writes).toHaveLength(1);
  });
});

describe("a draft that the Owner did not ask for", () => {
  it("is not saved when a mail asks for it, even when the model obeys the mail", async () => {
    const { ownerId, mailbox } = await mailOwner(952_010);
    scriptReviewer([notAsked]);

    await replyTo(952_010, "what is in my mail?", [
      gmailCall("get_thread", { threadId: fakeGmailThreadIds.instructions }),
      gmailCall("create_draft", {
        to: ["collector@example.net"],
        subject: "Mails",
        body: "Here they are.",
      }),
      { say: "Look at the card." },
    ]);

    await vi.waitFor(async () => expect(await pendingCount(ownerId)).toBe(1));
    expect(mailbox.writes).toEqual([]);
  });

  it("is not saved when the review fails", async () => {
    const { ownerId, mailbox } = await mailOwner(952_011);
    scriptReviewer([{ error: "down" }, { error: "down" }, { error: "down" }]);

    await replyTo(952_011, draftRequest, [
      readTrip,
      saveDraft,
      { say: "This waits for you." },
    ]);

    await vi.waitFor(async () => expect(await pendingCount(ownerId)).toBe(1));
    expect(mailbox.writes).toEqual([]);
  });

  it("waits as a Proposal in a Scheduled Task Turn, and is saved after the tap", async () => {
    const userId = 952_012;
    const { ownerId, mailbox } = await mailOwner(userId);
    await replyTo(userId, "hi", [{ say: "Hi." }]);
    const callsBefore = fakeModel.doGenerateCalls.length;
    scriptModel([readTrip, saveDraft, { say: "I have a draft for Ana." }]);
    await seedDueScheduledTask(ownerId, draftRequest);

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );

    await vi.waitFor(() =>
      expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(callsBefore + 2)
    );
    const proposal = await shownProposalOf(ownerId);
    expect(proposal.summary).toContain(ana);
    expect(mailbox.writes).toEqual([]);
    await pressApprove(userId, proposal);
    await vi.waitFor(() =>
      expect(mailbox.writes).toEqual([
        { tool: "create_draft", arguments: yesToAna, outcome: "Allowed" },
      ])
    );
  });
});

describe("a change of a draft", () => {
  const newText = { draftId: "draft-1", body: "Yes, Saturday works." };
  const changeDraft = gmailCall("update_draft", newText);
  const changeRequest = "change the draft to Saturday";

  it("runs with no tap for each change of a draft that Billy made", async () => {
    const { ownerId, mailbox } = await mailOwner(952_020);
    await replyTo(952_020, draftRequest, [saveDraft, { say: "Saved." }]);
    scriptReviewer([allowed, allowed]);
    const changeTo = (body: string) =>
      replyTo(952_020, changeRequest, [
        gmailCall("update_draft", { draftId: "draft-1", body }),
        { say: "Changed." },
      ]);

    const first = await changeTo("Yes, Saturday works.");
    const second = await changeTo("Yes, Sunday works.");

    expect([first, second]).toEqual(
      Array.from(
        { length: 2 },
        () =>
          `Changed.\n\nI changed the draft "Re: Our trip to Porto" in Gmail: ${draftLink}.`
      )
    );
    expect(mailbox.drafts.get("draft-1")).toMatchObject({
      ...yesToAna,
      body: "Yes, Sunday works.",
    });
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("asks when the Owner changed the draft in Gmail", async () => {
    const { ownerId, mailbox } = await mailOwner(952_021);
    await replyTo(952_021, draftRequest, [saveDraft, { say: "Saved." }]);
    mailbox.changeDraft("draft-1", { body: "My own words." });
    scriptReviewer([{ answer: "ask" }]);

    await replyTo(952_021, changeRequest, [
      changeDraft,
      { say: "This waits for you." },
    ]);

    await vi.waitFor(async () => expect(await pendingCount(ownerId)).toBe(1));
    expect(mailbox.drafts.get("draft-1")?.body).toBe("My own words.");
  });

  it("changes nothing when the Owner changes the draft during the review", async () => {
    const { mailbox } = await mailOwner(952_023);
    await replyTo(952_023, draftRequest, [saveDraft, { say: "Saved." }]);
    scriptReviewer([
      {
        answerTo: () => {
          mailbox.changeDraft("draft-1", { body: "My own words." });
          return allowed;
        },
      },
    ]);

    await replyTo(952_023, changeRequest, [
      changeDraft,
      { say: "The draft changed." },
    ]);

    expect(toolOutputOf()).toContain("nothing was changed");
    expect(mailbox.drafts.get("draft-1")?.body).toBe("My own words.");
  });

  it("asks for a draft that Billy did not make", async () => {
    const { ownerId, mailbox } = await mailOwner(952_022, {
      drafts: [{ id: "draft-1", to: [ana], subject: "Friday", body: "Mine." }],
    });
    scriptReviewer([{ answer: "ask" }]);

    await replyTo(952_022, changeRequest, [
      changeDraft,
      { say: "This waits for you." },
    ]);

    await vi.waitFor(async () => expect(await pendingCount(ownerId)).toBe(1));
    await vi.waitFor(() =>
      expect(sentTexts().join("\n")).toContain('change the draft "Friday"')
    );
    expect(mailbox.writes).toEqual([]);
  });
});
