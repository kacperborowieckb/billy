import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  everyStoreText,
  keepNote,
  noteIdOf,
  rowsOf,
  tapApprove,
} from "./forget-test-agent.ts";
import { press, say } from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./routine-flow.ts";
import { seedDueScheduledTask } from "./scheduled-task-seed.ts";
import { ringAlarm, sentTexts } from "./trigger-flow.ts";

const noteText = "Project Falcon budget is 40k";
const firstLine = "Pay the Falcon invoice";
const secondLine = "Ring the Falcon accountant";

const echoedReport = "One offer still waits about the invoice.";

const proposalOf = (name: string) => ({
  callTool: makeProposalToolName,
  input: {
    choices: [
      {
        name,
        actions: [
          {
            tool: schedulesToolName,
            input: {
              op: "set",
              action: { _tag: "SendText", text: name },
              localDueTime: "2099-11-26T09:00",
              ownerAskedForSchedule: false,
            },
          },
        ],
      },
      { name: "No", actions: [] },
    ],
  },
});

const waitForPendingProposals = (ownerId: string, count: number) =>
  vi.waitFor(async () => {
    const rows = await rowsOf(
      ownerId,
      "SELECT pending_approval_id FROM pending_approvals WHERE state = 'pending' AND channel_message_id IS NOT NULL"
    );
    expect(rows).toHaveLength(count);
  });

const forgetNote = async (userId: number, ownerId: string, noteId: string) => {
  scriptModel([
    {
      callTool: forgetPreviewToolName,
      input: { noteIds: [noteId], profileEntryIds: [] },
    },
    { say: "Tap Approve to delete it." },
  ]);
  await say(userId, "forget it", fakeTelegram.sent.length);
  const card = await vi.waitFor(async () => {
    const [row] = await rowsOf<{
      pending_approval_id: string;
      channel_message_id: string;
    }>(
      ownerId,
      "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending' AND channel_message_id IS NOT NULL"
    );
    expect(row).toBeDefined();
    return row as NonNullable<typeof row>;
  });
  await tapApprove(userId, {
    pendingApprovalId: card.pending_approval_id,
    messageId: Number(card.channel_message_id),
  });
  await vi.waitFor(
    () => expect(sentTexts().at(-1)).toContain("I emptied my records"),
    { timeout: 10_000 }
  );
};

const turnContextsListing = (ownerId: string, line: string) =>
  rowsOf(
    ownerId,
    `SELECT event_id FROM conversation_messages WHERE instr(message, '[Turn context]') > 0 AND instr(message, '${line}') > 0`
  );

const storedTexts = async (ownerId: string) => {
  const rows = await everyStoreText(ownerId);
  return rows.join("\n");
};

const tapNo = async (userId: number, ownerId: string) => {
  const [proposal] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending' AND channel_message_id IS NOT NULL"
  );
  await press(
    userId,
    `choose1:${proposal?.pending_approval_id ?? ""}`,
    Number(proposal?.channel_message_id)
  );
  await waitForPendingProposals(ownerId, 0);
};

const answerProposal = (ownerId: string, line: string) =>
  rowsOf(
    ownerId,
    `UPDATE pending_approvals SET state = 'rejected' WHERE state = 'pending' AND instr(proposal, '${line}') > 0`
  );

describe("Forget of the lines of Proposals", () => {
  beforeEach(resetFakes);

  it(
    "keeps no line of a cancelled Proposal in the later Turns that listed it",
    { timeout: 30_000 },
    async () => {
      const ownerId = await ownerInWarsaw(300_814);
      await keepNote(ownerId, noteText, "turn-capture");
      const noteId = await noteIdOf(ownerId, noteText);
      scriptModel([
        { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
        proposalOf(firstLine),
        { say: "I can set a reminder." },
      ]);
      await say(300_814, "what about the budget", fakeTelegram.sent.length);
      await waitForPendingProposals(ownerId, 1);
      scriptModel([proposalOf(secondLine), { say: "Or this one." }]);
      await say(300_814, "how is the weather", fakeTelegram.sent.length);
      await waitForPendingProposals(ownerId, 2);
      scriptModel([{ say: "Sleep well." }]);
      await say(300_814, "good night", fakeTelegram.sent.length);
      expect(await turnContextsListing(ownerId, firstLine)).not.toEqual([]);
      expect(await turnContextsListing(ownerId, secondLine)).not.toEqual([]);

      await forgetNote(300_814, ownerId, noteId);

      const after = await storedTexts(ownerId);
      expect(after).not.toContain(firstLine);
      expect(after).not.toContain(secondLine);
      expect(
        await rowsOf(
          ownerId,
          "SELECT state FROM pending_approvals WHERE state IN ('draft', 'pending')"
        )
      ).toEqual([]);
    }
  );

  it(
    "empties the Write-back of a Scheduled Task that listed a cancelled Proposal",
    { timeout: 30_000 },
    async () => {
      const ownerId = await ownerInWarsaw(3_004_338);
      await keepNote(ownerId, noteText, "turn-capture");
      const noteId = await noteIdOf(ownerId, noteText);
      scriptModel([
        { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
        proposalOf(firstLine),
        { say: "I can set a reminder." },
      ]);
      await say(3_004_338, "what about the budget", fakeTelegram.sent.length);
      await waitForPendingProposals(ownerId, 1);
      await seedDueScheduledTask(ownerId, "Review what waits");
      scriptModel([{ say: echoedReport }]);
      await ringAlarm(ownerId);
      await vi.waitFor(() => expect(sentTexts()).toContain(echoedReport), {
        timeout: 10_000,
      });
      expect(await storedTexts(ownerId)).toContain(echoedReport);

      await forgetNote(3_004_338, ownerId, noteId);

      const after = await storedTexts(ownerId);
      expect(after).not.toContain(firstLine);
      expect(after).not.toContain(echoedReport);
    }
  );

  it(
    "keeps no line of an answered Proposal in the later Turns that listed it",
    { timeout: 30_000 },
    async () => {
      const ownerId = await ownerInWarsaw(300_847);
      await keepNote(ownerId, noteText, "turn-capture");
      const noteId = await noteIdOf(ownerId, noteText);
      scriptModel([
        { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
        proposalOf(firstLine),
        { say: "I can set a reminder." },
      ]);
      await say(300_847, "what about the budget", fakeTelegram.sent.length);
      await waitForPendingProposals(ownerId, 1);
      scriptModel([{ say: "Sleep well." }]);
      await say(300_847, "good night", fakeTelegram.sent.length);
      await tapNo(300_847, ownerId);
      expect(await turnContextsListing(ownerId, firstLine)).not.toEqual([]);

      await forgetNote(300_847, ownerId, noteId);

      expect(await storedTexts(ownerId)).not.toContain(firstLine);
    }
  );

  it(
    "follows an answered Proposal one step and keeps the Turns two steps away",
    { timeout: 30_000 },
    async () => {
      const ownerId = await ownerInWarsaw(300_848);
      await keepNote(ownerId, noteText, "turn-capture");
      const noteId = await noteIdOf(ownerId, noteText);
      scriptModel([
        { callTool: notesToolName, input: { op: "search", query: "Falcon" } },
        proposalOf(firstLine),
        { say: "I can set a reminder." },
      ]);
      await say(300_848, "what about the budget", fakeTelegram.sent.length);
      await waitForPendingProposals(ownerId, 1);
      scriptModel([proposalOf(secondLine), { say: "Or this one." }]);
      await say(300_848, "how is the weather", fakeTelegram.sent.length);
      await waitForPendingProposals(ownerId, 2);
      await answerProposal(ownerId, firstLine);
      scriptModel([{ say: "Sleep well." }]);
      await say(300_848, "good night", fakeTelegram.sent.length);
      await answerProposal(ownerId, secondLine);
      expect(await turnContextsListing(ownerId, secondLine)).not.toEqual([]);

      await forgetNote(300_848, ownerId, noteId);

      expect(await storedTexts(ownerId)).not.toContain(firstLine);
      expect(await turnContextsListing(ownerId, secondLine)).not.toEqual([]);
    }
  );
});
