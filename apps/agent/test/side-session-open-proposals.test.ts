import { runInDurableObject } from "cloudflare:test";
import { DateTime } from "effect";
import type { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import type { Journal } from "../src/journal/journal.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { runBlockLabel } from "../src/personal-agent/context-labels.ts";
import { openProposalsRule } from "../src/personal-agent/open-proposals-rule.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import type { Schedules } from "../src/schedule/schedules.ts";
import {
  contextBlockOf,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { noteIdOf } from "./forget-test-agent.ts";
import { agentOf, say } from "./mcp-approval-flow.ts";
import { choice, offerOf } from "./proposal-offers.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { ownerInWarsaw, sqlIn, timeZone } from "./routine-flow.ts";
import { seedDueScheduledTask } from "./scheduled-task-seed.ts";
import { capture, startWatch } from "./trigger-flow.ts";

const noteText = "Send the tax form";

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, Journal | OwnerPreferences | Schedules>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const proposalsOf = (ownerId: string) =>
  sqlIn<{ pending_approval_id: string }>(
    ownerId,
    "SELECT pending_approval_id FROM pending_approvals WHERE state = 'pending' AND channel_message_id IS NOT NULL"
  );

const offerClose = async (userId: number, ownerId: string) => {
  scriptModel([
    {
      callTool: captureNoteToolName,
      input: { text: noteText, openLoop: { kind: "task" } },
    },
    { say: "Kept." },
  ]);
  await say(userId, "keep: send the tax form", fakeTelegram.sent.length);
  const noteId = await noteIdOf(ownerId, noteText);
  scriptModel([
    offerOf(
      choice("Drop it", {
        tool: closeOpenLoopToolName,
        input: { noteId, reason: "dropped" },
      })
    ),
    { say: "I can drop it, tap the button." },
  ]);
  await say(userId, "the tax form is old", fakeTelegram.sent.length);
  const [proposal] = await vi.waitFor(async () => {
    const rows = await proposalsOf(ownerId);
    expect(rows).toHaveLength(1);
    return rows;
  });
  return proposal?.pending_approval_id ?? "";
};

const ownerWithOfferedClose = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await inAgent(ownerId, quietHoursAndBriefLaterToday(timeZone));
  return { ownerId, pendingApprovalId: await offerClose(userId, ownerId) };
};

const lastRunBlock = () =>
  contextBlockOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? [], runBlockLabel);

const proposalLine = (pendingApprovalId: string) =>
  new RegExp(
    `- ${pendingApprovalId} \\(your Proposal\\): [^\\n]*${noteText}`,
    "u"
  );

const fireDueSchedules = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );

const makeBriefDue = async (ownerId: string) => {
  await sqlIn(
    ownerId,
    "UPDATE schedules SET next_due_at = ? WHERE text = ?",
    DateTime.formatIso(DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })),
    briefPrompt
  );
};

const makeScheduledTaskDue = (ownerId: string) =>
  seedDueScheduledTask(ownerId, "Review my Open Loops");

const runBlockOfSideSession = async (ownerId: string) => {
  scriptModel([{ say: "The close of the tax form waits for your tap." }]);
  const sentBefore = fakeTelegram.sent.length;
  await fireDueSchedules(ownerId);
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    { timeout: 10_000 }
  );
  return lastRunBlock();
};

beforeEach(resetFakes);

describe("a Side Session with an open Proposal", { timeout: 30_000 }, () => {
  it.each([
    { name: "a Proactive Turn", userId: 300_433, makeDue: makeBriefDue },
    {
      name: "a Scheduled Task Turn",
      userId: 300_434,
      makeDue: makeScheduledTaskDue,
    },
  ])(
    "gives $name the code line of the Proposal and the rule",
    async ({ userId, makeDue }) => {
      const { ownerId, pendingApprovalId } =
        await ownerWithOfferedClose(userId);
      await makeDue(ownerId);

      const runBlock = await runBlockOfSideSession(ownerId);

      expect(runBlock).toContain(openProposalsRule);
      expect(runBlock).toMatch(proposalLine(pendingApprovalId));
      expect(await proposalsOf(ownerId)).toHaveLength(1);
      expect(
        fakeModel.doGenerateCalls.at(-1)?.tools?.map(({ name }) => name)
      ).toContain(makeProposalToolName);
    }
  );

  it("gives a Trigger Turn the code line of the Proposal and the rule", async () => {
    const ownerId = await ownerInWarsaw(300_436);
    await capture(300_436, "invoice from Acme", []);
    await startWatch(300_436, ownerId);
    const pendingApprovalId = await offerClose(300_436, ownerId);

    await capture(300_436, "invoice from Globex", ["Globex sent an invoice."]);

    expect(lastRunBlock()).toContain(openProposalsRule);
    expect(lastRunBlock()).toMatch(proposalLine(pendingApprovalId));
  });

  it("gives no rule and no line when no Proposal waits", async () => {
    const ownerId = await ownerInWarsaw(300_435);
    await inAgent(ownerId, quietHoursAndBriefLaterToday(timeZone));
    await makeScheduledTaskDue(ownerId);

    const runBlock = await runBlockOfSideSession(ownerId);

    expect(runBlock).not.toContain(openProposalsRule);
    expect(runBlock).not.toContain("(your Proposal");
  });
});
