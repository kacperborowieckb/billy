import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { eveningsDoNotHelp } from "../control/eval/follow-up-seeds.ts";
import type { SeedLabelledFollowUp } from "../eval/eval-contract.ts";
import { seedLabelledFollowUps } from "../eval/seed-proactive-messages.ts";
import { followUpHabitsHeading } from "../src/night-review/follow-up-habit-words.ts";
import { listMemoryChangesToolName } from "../src/night-review/list-memory-changes-tool-name.ts";
import { ProactiveMessages } from "../src/proactive/proactive-messages.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import {
  fakeMetrics,
  fakeModel,
  fakeOutcomeReviewModel,
  fakeTelegram,
  habitReviewRequestsOf,
  ownerContextBlockOf,
  resetFakes,
  scriptModel,
  scriptOutcomeReview,
} from "./fakes.ts";
import { agentOf, execute, rowsOf, tapApprove } from "./forget-test-agent.ts";
import { longWait, night, says, turnsEnd } from "./nights.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";

const eveningPattern = "t2";

const answers = (answer: Record<string, string>) =>
  scriptOutcomeReview([{ text: JSON.stringify(answer) }]);

const avoidsEvenings = () =>
  answers({ pattern: eveningPattern, habit: "avoid" });

const seed = async (
  ownerId: string,
  followUps: readonly SeedLabelledFollowUp[]
) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(seedLabelledFollowUps(followUps))
  );
};

const ownerWith = async (
  userId: number,
  followUps: readonly SeedLabelledFollowUp[]
) => {
  const ownerId = await ownerInWarsaw(userId);
  await says(userId, "hello");
  await turnsEnd(ownerId);
  await seed(ownerId, followUps);
  return ownerId;
};

const habitsOf = (ownerId: string) =>
  rowsOf<{ habit: string; follow_up_group: string }>(
    ownerId,
    "SELECT habit, follow_up_group FROM follow_up_habits"
  );

const avoidEvening = { habit: "avoid", follow_up_group: "evening" };

const habitChanges = (ownerId: string) =>
  rowsOf(
    ownerId,
    "SELECT change_id FROM night_review_changes WHERE kind = 'habit'"
  );

const habitsStepOf = async (ownerId: string) => {
  const [row] = await rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces WHERE result LIKE 'night_review%' ORDER BY sequence DESC LIMIT 1"
  );
  return (JSON.parse(row?.record ?? "{}") as { reviewSteps: unknown[] })
    .reviewSteps[3];
};

const newerFollowUp: SeedLabelledFollowUp = {
  text: "Did you water the plants?",
  daysAgo: 2,
  localTime: "20:30",
  useful: false,
};

const contextOf = async (userId: number) => {
  await says(userId, "hello again");
  return ownerContextBlockOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);
};

const toolOutputOf = (toolName: string) => {
  const message = fakeModel.doGenerateCalls.at(-1)?.prompt.at(-1);
  const parts = message?.role === "tool" ? message.content : [];
  const [found] = parts.flatMap((part) =>
    part.type === "tool-result" && part.toolName === toolName
      ? [part.output]
      : []
  );
  return found !== undefined && "value" in found ? found.value : undefined;
};

const listed = async (userId: number) => {
  await says(userId, "why do you never write in the evening?", [
    { callTool: listMemoryChangesToolName, input: {} },
    { say: "This." },
  ]);
  return toolOutputOf(listMemoryChangesToolName) as unknown as {
    readonly changes: readonly { undoItemId: string; undo: string }[];
    readonly followUpHabits: readonly { undoItemId: string }[];
  };
};

const undoes = async (userId: number, ownerId: string, itemId: string) => {
  await says(userId, "write in the evening again", [
    { callTool: undoReceiptItemToolName, input: { itemId } },
    { say: "Tap to undo." },
  ]);
  const approval = await vi.waitFor(async () => {
    const [pending] = await rowsOf<{
      pending_approval_id: string;
      channel_message_id: string;
    }>(
      ownerId,
      "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending' AND channel_message_id IS NOT NULL"
    );
    expect(pending).toBeDefined();
    return pending;
  }, longWait);
  scriptModel([{ say: "Ok." }]);
  await tapApprove(userId, {
    pendingApprovalId: approval?.pending_approval_id ?? "",
    messageId: Number(approval?.channel_message_id),
  });
  await vi.waitFor(
    async () => expect(await habitsOf(ownerId)).toEqual([]),
    longWait
  );
  await turnsEnd(ownerId);
};

beforeEach(() => {
  resetFakes();
});

describe("the Follow-up Habits of a night", { timeout: 60_000 }, () => {
  it("learn one habit from a clear pattern, in silence, with the numbers and the messages in one request", async () => {
    const ownerId = await ownerWith(961_010, eveningsDoNotHelp);
    const sent = fakeTelegram.sent.length;
    avoidsEvenings();

    await night(ownerId);

    expect(await habitsOf(ownerId)).toEqual([avoidEvening]);
    expect(fakeTelegram.sent).toHaveLength(sent);
    expect(await habitsStepOf(ownerId)).toEqual({
      step: "habits",
      result: "changed",
      inputs: 24,
      changes: { habit: 1 },
      dropped: 0,
    });
    const metric = fakeMetrics.dataPoints.find(
      ({ blobs }) => blobs?.[0] === "night_review"
    );
    expect(metric?.doubles?.[0]).toBe(1);
    expect(metric?.doubles?.[3]).toBe(0);
    const [request, ...others] = habitReviewRequestsOf();
    expect(others).toEqual([]);
    expect(request?.patterns).toEqual([
      {
        id: "t1",
        group: "morning",
        when: "in the morning (06:00-12:00)",
        usefulPercent: 100,
        clearLabels: 12,
        usefulPercentOfOthers: 0,
        clearLabelsOfOthers: 12,
        allowedHabits: ["prefer"],
      },
      {
        id: eveningPattern,
        group: "evening",
        when: "in the evening (18:00-24:00)",
        usefulPercent: 0,
        clearLabels: 12,
        usefulPercentOfOthers: 100,
        clearLabelsOfOthers: 12,
        allowedHabits: ["avoid", "fewer"],
      },
    ]);
    expect(request?.followUps).toHaveLength(24);
    expect(request?.followUps[0]).toMatchObject({
      partOfDay: "evening",
      label: "not_useful",
      text: expect.stringContaining("Did you call the bank about the card?"),
    });
    expect(fakeOutcomeReviewModel.doGenerateCalls[0]?.tools ?? []).toEqual([]);
  });

  it("make no model call and no habit with a smaller sample, with other kinds of messages, with unclear labels, or with old messages", async () => {
    const ownerId = await ownerWith(961_011, eveningsDoNotHelp);
    const evenings = `(SELECT event_id FROM proactive_messages WHERE outcome_label = 'not_useful' ORDER BY event_id LIMIT 3)`;
    const oneNight = async (change: string, restore: string) => {
      await execute(ownerId, [change]);
      await night(ownerId);
      expect(await habitsStepOf(ownerId)).toMatchObject({
        result: "no_input",
      });
      await execute(ownerId, [restore]);
    };
    await execute(ownerId, [
      `CREATE TABLE test_evenings AS SELECT event_id, sent_at FROM proactive_messages WHERE event_id IN ${evenings}`,
    ]);
    const few = "WHERE event_id IN (SELECT event_id FROM test_evenings)";

    await oneNight(
      `UPDATE proactive_messages SET kind = 'brief' ${few}`,
      `UPDATE proactive_messages SET kind = 'follow_up' ${few}`
    );
    await oneNight(
      `UPDATE proactive_messages SET outcome_label = 'unclear' ${few}`,
      `UPDATE proactive_messages SET outcome_label = 'not_useful' ${few}`
    );
    await oneNight(
      `UPDATE proactive_messages SET sent_at = '${new Date(Date.now() - 57 * 86_400_000).toISOString()}' ${few}`,
      `UPDATE proactive_messages SET sent_at = (SELECT sent_at FROM test_evenings e WHERE e.event_id = proactive_messages.event_id) ${few}`
    );
    await execute(ownerId, ["DROP TABLE test_evenings"]);

    expect(habitReviewRequestsOf()).toEqual([]);
    expect(await habitsOf(ownerId)).toEqual([]);
    await night(ownerId);
    expect(habitReviewRequestsOf()).toHaveLength(1);
  });

  it("change nothing when another cause explains the pattern, and ask again only after a new label", async () => {
    const ownerId = await ownerWith(961_012, eveningsDoNotHelp);
    answers({ habit: "no_change" });

    await night(ownerId);
    expect(await habitsStepOf(ownerId)).toMatchObject({ result: "no_change" });
    await night(ownerId);
    expect(await habitsStepOf(ownerId)).toMatchObject({ result: "no_input" });
    expect(habitReviewRequestsOf()).toHaveLength(1);

    await seed(ownerId, [newerFollowUp]);
    await night(ownerId);
    expect(habitReviewRequestsOf()).toHaveLength(2);
    expect(await habitsOf(ownerId)).toEqual([]);
  });

  it.each([
    [
      961_020,
      "a habit that the numbers refute",
      { pattern: "t2", habit: "prefer" },
    ],
    [961_021, "an unknown pattern", { pattern: "t9", habit: "avoid" }],
    [
      961_022,
      "a habit outside the closed list",
      { pattern: "t2", habit: "never" },
    ],
    [961_023, "no pattern", { habit: "avoid" }],
  ])(
    "%i: refuse %s and keep the input for the next night",
    async (userId, _, answer) => {
      const ownerId = await ownerWith(userId, eveningsDoNotHelp);
      answers(answer);

      await night(ownerId);

      expect(await habitsStepOf(ownerId)).toMatchObject({ result: "failed" });
      expect(await habitsOf(ownerId)).toEqual([]);
      expect(await habitChanges(ownerId)).toEqual([]);
      avoidsEvenings();
      await night(ownerId);
      expect(await habitsOf(ownerId)).toEqual([avoidEvening]);
    }
  );

  it("go away when the pattern no longer holds, with no model call", async () => {
    const ownerId = await ownerWith(961_013, eveningsDoNotHelp);
    avoidsEvenings();
    await night(ownerId);
    const calls = habitReviewRequestsOf().length;

    await night(ownerId);
    expect(await habitsOf(ownerId)).toEqual([avoidEvening]);
    await execute(ownerId, [
      "UPDATE proactive_messages SET outcome_label = 'useful'",
    ]);
    await night(ownerId);

    expect(await habitsOf(ownerId)).toEqual([]);
    expect(habitReviewRequestsOf()).toHaveLength(calls);
    const { changes, followUpHabits } = await listed(961_013);
    expect(followUpHabits).toEqual([]);
    expect(changes).toMatchObject([{ undo: "changed_since" }]);
  });

  it("stand as one line in the Owner Context Block, which changes only with a habit", async () => {
    const ownerId = await ownerWith(961_014, eveningsDoNotHelp);
    const before = await contextOf(961_014);
    expect(before).not.toContain(followUpHabitsHeading);
    avoidsEvenings();

    await night(ownerId);
    const learned = await contextOf(961_014);
    expect(learned).toContain(
      `${followUpHabitsHeading}\n- Avoid follow-ups in the evening (18:00-24:00).`
    );
    await seed(ownerId, [newerFollowUp]);
    await night(ownerId);
    expect(await contextOf(961_014)).toBe(learned);
  });

  it("are listed with their numbers, can be undone, and are not learned again from the same pattern", async () => {
    const ownerId = await ownerWith(961_015, eveningsDoNotHelp);
    avoidsEvenings();
    await night(ownerId);

    const { changes, followUpHabits } = await listed(961_015);
    expect(changes).toMatchObject([
      {
        change: "A Follow-up Habit was learned",
        about: expect.stringContaining("Avoid follow-ups in the evening"),
        noteIds: [],
        undo: "can_be_undone",
      },
    ]);
    expect(followUpHabits).toEqual([
      {
        habit: "Avoid follow-ups in the evening (18:00-24:00)",
        numbers: {
          days: 56,
          usefulPercent: 0,
          clearLabels: 12,
          usefulPercentOfOthers: 100,
          clearLabelsOfOthers: 12,
        },
        undoItemId: changes[0]?.undoItemId,
      },
    ]);

    await undoes(961_015, ownerId, followUpHabits[0]?.undoItemId ?? "");
    await seed(ownerId, [newerFollowUp]);
    await night(ownerId);

    expect(await habitsOf(ownerId)).toEqual([]);
    const lastRequest = habitReviewRequestsOf().at(-1);
    expect(lastRequest?.patterns.map(({ group }) => group)).toEqual([
      "morning",
    ]);
    expect(await listed(961_015)).toMatchObject({
      changes: [{ undo: "undone" }],
      followUpHabits: [],
    });
  });

  it("write nothing when the write of the habit fails", async () => {
    const ownerId = await ownerWith(961_016, eveningsDoNotHelp);
    await execute(ownerId, [
      "CREATE TRIGGER test_refuse BEFORE INSERT ON night_review_changes BEGIN SELECT RAISE(ABORT, 'refused'); END",
    ]);
    avoidsEvenings();

    await night(ownerId);

    expect(await habitsOf(ownerId)).toEqual([]);
    expect(await habitsStepOf(ownerId)).toMatchObject({ result: "failed" });
  });

  it("count a message in the time zone of its send", async () => {
    const ownerId = await ownerInWarsaw(961_017);
    await says(961_017, "hello");
    await turnsEnd(ownerId);
    const agent = await agentOf(ownerId);

    await runInDurableObject(agent, (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* sendEffect() {
          const messages = yield* ProactiveMessages;
          yield* messages.plan("sent-in-warsaw", []);
          yield* messages.recordSent("sent-in-warsaw", "1", 1000);
        })
      )
    );

    expect(
      await rowsOf(
        ownerId,
        "SELECT sent_time_zone FROM proactive_messages WHERE event_id = 'sent-in-warsaw'"
      )
    ).toEqual([{ sent_time_zone: "Europe/Warsaw" }]);
  });
});
