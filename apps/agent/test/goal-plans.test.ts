import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { goalNotInOwnersWordsMessage } from "../src/goal-plan/goal-plan-target.ts";
import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";
import { planNeedsOwnerWordsMessage } from "../src/goal-plan/goal-plan-tool.ts";
import { GoalPlans } from "../src/goal-plan/goal-plans.ts";
import type { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { selfStartedBudgetToday } from "../src/personal-agent/self-started-budget.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { profileLimitsOf } from "../src/profile/profile-limits.ts";
import { Profile } from "../src/profile/profile.ts";
import { listChangesToolName } from "../src/receipt/list-changes-tool-name.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-output.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { earlierVersionSent } from "./earlier-undo-message.ts";
import { useFakeClock } from "./fake-clock.ts";
import {
  fakeGoalReviewModel,
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  goalReviewRequestsOf,
  scriptGoalReview,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedGoalReview } from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  execute,
  rowsOf,
  tapApprove,
  waitForReplies,
} from "./forget-test-agent.ts";
import { ownNotes } from "./goal-looks.ts";
import {
  brief,
  briefEnds,
  night,
  ownerWithBrief,
  says,
  startMorning,
} from "./nights-and-briefs.ts";
import { longWait } from "./nights.ts";
import { pressOldUndoOfLastChange } from "./old-undo-button.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const marathon = "run a marathon";
const marathonFact = "I want to run a marathon in spring";
const spanish = "learn Spanish";
const spanishMessage = "I decided to learn Spanish this year";

const notes = {
  why: "It is good for you.",
  doneWhen: "You did it once.",
  nextStep: "Pick a first day.",
  billyCan: "Remind you.",
};

const planOf = (
  source: string,
  goal: string,
  extra: Record<string, unknown> = {}
) => ({ source, goal, ...notes, ...extra });

const startCall = (goal: string, extra: Record<string, unknown> = {}) => ({
  callTool: goalPlanToolName,
  input: { op: "start", goal, ...notes, ...extra },
});

const lastPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

const inAgent = async <A>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    unknown,
    GoalPlans | OwnerPreferences | Profile | UsageLedger
  >
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const plansOf = (ownerId: string) =>
  inAgent(ownerId, GoalPlans.pipe(Effect.flatMap((plans) => plans.list)));

const onlyPlanOf = async (ownerId: string) => {
  const [plan, ...others] = await plansOf(ownerId);
  if (plan === undefined || others.length > 0) {
    throw new Error("Not exactly one Goal Plan");
  }
  return plan;
};

const knowsFact = async (ownerId: string, text: string) => {
  const entryId = await inAgent(
    ownerId,
    Profile.pipe(
      Effect.flatMap((profile) =>
        profile.add({
          kind: "fact",
          source: "owner",
          text,
          eventId: "seed",
          limits: profileLimitsOf(defaultBehaviorConfig),
        })
      ),
      Effect.map(({ entry }) => entry.entryId)
    )
  );
  vi.setSystemTime(Date.now() + 2000);
  return entryId;
};

const knowsFacts = async (
  ownerId: string,
  [first, ...others]: readonly string[]
): Promise<void> => {
  if (first !== undefined) {
    await knowsFact(ownerId, first);
    await knowsFacts(ownerId, others);
  }
};

const goalNight = (ownerId: string, review: ScriptedGoalReview) => {
  scriptGoalReview([review]);
  return night(ownerId, []);
};

const goalsStepOf = async (ownerId: string) => {
  const rows = await rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces WHERE result LIKE 'night_review%' ORDER BY sequence"
  );
  const { reviewSteps } = JSON.parse(rows.at(-1)?.record ?? "{}") as {
    reviewSteps: { step: string }[];
  };
  return reviewSteps.find(({ step }) => step === "goals");
};

const lastSent = () => {
  const index = fakeTelegram.sent.length - 1;
  const body = fakeTelegram.sent[index]?.body;
  return {
    text: body?.text,
    buttons: body?.reply_markup?.inline_keyboard.flat() ?? [],
    messageId: fakeTelegramMessageIdAt(index),
  };
};

const taps = async (userId: number, ownerId: string, label: string) => {
  const { buttons, messageId } = lastSent();
  const button = buttons.find(({ text }) => text.startsWith(label));
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      messageId,
      data: button?.callback_data ?? "",
    })
  );
  await briefEnds(ownerId);
};

const marathonLine = `I made a plan for your goal "${marathon}", and the next step is: ${notes.nextStep}`;
const spanishLine = `I made a plan for your goal "${spanish}", and the next step is: ${notes.nextStep}`;
const reachedLine = `Your goal "${marathon}" looks reached. Is it done?`;

const plannedMarathon = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  const entryId = await knowsFact(ownerId, marathonFact);
  await goalNight(ownerId, () => ({ newPlans: [planOf("p1", marathon)] }));
  return { ownerId, entryId, plan: await onlyPlanOf(ownerId) };
};

const spendsToday = (ownerId: string, task: string, costUsd: number) =>
  execute(ownerId, [
    `INSERT INTO model_usage (owner_id, recorded_at, task, model_id, cost_usd) VALUES ('${ownerId}', '${DateTime.formatIso(DateTime.nowUnsafe())}', '${task}', 'seeded', ${costUsd})`,
  ]);

const forgets = async (
  userId: number,
  ownerId: string,
  picked: Record<string, readonly string[]>
) => {
  const sent = fakeTelegram.sent.length;
  scriptModel([
    {
      callTool: forgetPreviewToolName,
      input: { noteIds: [], profileEntryIds: [], ...picked },
    },
    { say: "Tap Approve to delete it." },
  ]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "Forget it" }));
  await waitForReplies(sent + 2);
  const [approval] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending' AND channel_message_id IS NOT NULL"
  );
  const preview = lastSent().text;
  await tapApprove(userId, {
    pendingApprovalId: approval?.pending_approval_id ?? "",
    messageId: Number(approval?.channel_message_id),
  });
  await briefEnds(ownerId);
  await vi.waitFor(
    async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT 1 AS found FROM journal_entries WHERE kind = 'Forgotten'"
        )
      ).toHaveLength(1),
    longWait
  );
  await briefEnds(ownerId);
  return preview;
};

const planEachFact: ScriptedGoalReview = ({ profileFacts }) => ({
  newPlans: profileFacts.map(({ id, text }) =>
    planOf(id, text.slice("I want to ".length))
  ),
});

const looksReached: ScriptedGoalReview = ({ ownerMessages }) => ({
  reached: [{ plan: "g1", evidence: ownerMessages.at(-1)?.id ?? "" }],
});

const setsUpRun = async (userId: number, ownerId: string) => {
  await says(userId, "Set up a daily Run habit at 07:00", [
    {
      callTool: changeRoutineToolName,
      input: {
        op: "set_up",
        values: {
          name: "Run",
          checkInTime: "07:00",
          fields: [{ key: "distance", type: "number", unit: "km" }],
        },
      },
    },
    { say: "Ready." },
  ]);
  const [routine] = await rowsOf<{ routine_id: string }>(
    ownerId,
    "SELECT routine_id FROM routines"
  );
  return routine?.routine_id ?? "";
};

const askedOnce = async (userId: number) => {
  const { ownerId } = await plannedMarathon(userId);
  await brief(ownerId);
  await says(userId, "I finished the marathon yesterday");
  await goalNight(ownerId, looksReached);
  await brief(ownerId);
  expect(lastSent().text).toBe(`Good morning.\n\n${reachedLine}`);
  expect(lastSent().buttons.map(({ text }) => text)).toEqual([
    "Done",
    "Keep going",
  ]);
  return ownerId;
};

useFakeClock();

beforeEach(startMorning);

describe("a goal that the Owner names in the chat", { timeout: 60_000 }, () => {
  it("gets one plan with the words of the Owner, and the same goal gets no second plan", async () => {
    const ownerId = await ownerWithBrief(961_001);

    await says(961_001, spanishMessage, [
      startCall(spanish),
      { say: "Nice goal." },
    ]);

    expect(await onlyPlanOf(ownerId)).toMatchObject({
      goal: spanish,
      ...notes,
      state: "active",
      notesTrustLevel: "owner",
    });

    await says(961_001, "Yes, learn Spanish!", [
      startCall(spanish),
      { say: "It has a plan." },
    ]);
    await goalNight(ownerId, ({ plans, ownerMessages }) => {
      expect(plans.map(({ goal }) => goal)).toEqual([spanish]);
      return {
        newPlans: ownerMessages.map(({ id }) => planOf(id, spanish)),
      };
    });

    await onlyPlanOf(ownerId);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("gets no plan in other words than the words of the Owner", async () => {
    const ownerId = await ownerWithBrief(961_002);

    await says(961_002, spanishMessage, [
      startCall("become fluent in Spanish"),
      { say: "I could not." },
    ]);

    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      goalNotInOwnersWordsMessage
    );
    expect(await plansOf(ownerId)).toEqual([]);
  });

  it("is changed, paused, continued, and ended in words, and a change can be undone", async () => {
    const userId = 961_003;
    const { ownerId, plan } = await plannedMarathon(userId);
    const { goalPlanId } = plan;
    const op = (input: Record<string, unknown>) => [
      { callTool: goalPlanToolName, input: { goalPlanId, ...input } },
      { say: "Ok." },
    ];

    await says(
      userId,
      "Make the next step a run on Sunday",
      op({
        op: "change",
        nextStep: "Run on Sunday.",
        ownerSaid: "Make the next step a run on Sunday",
      })
    );
    expect(await onlyPlanOf(ownerId)).toMatchObject({
      goal: marathon,
      nextStep: "Run on Sunday.",
    });

    await says(
      userId,
      "Put the marathon on hold",
      op({ op: "pause", ownerSaid: "Put the marathon on hold" })
    );
    expect(await onlyPlanOf(ownerId)).toMatchObject({ state: "paused" });

    await says(
      userId,
      "Let us go on with it",
      op({ op: "continue", ownerSaid: "Let us go on with it" })
    );
    expect(await onlyPlanOf(ownerId)).toMatchObject({ state: "active" });

    await says(
      userId,
      "Drop the marathon",
      op({ op: "end", ownerSaid: "Drop the marathon" })
    );
    expect(await onlyPlanOf(ownerId)).toMatchObject({
      state: "ended",
      endReason: "stopped",
    });

    await pressOldUndoOfLastChange(userId, ownerId);
    await briefEnds(ownerId);
    expect(await onlyPlanOf(ownerId)).toMatchObject({ state: "active" });
  });

  it("is not ended by outside text when the Owner did not name the goal", async () => {
    const userId = 961_005;
    const { ownerId, plan } = await plannedMarathon(userId);
    const endAfterSearch = (ownerSaid: string) => [
      { callTool: searchWebToolName, input: { query: "weather" } },
      {
        callTool: goalPlanToolName,
        input: { op: "end", goalPlanId: plan.goalPlanId, ownerSaid },
      },
      { say: "Ok." },
    ];

    const sent = fakeTelegram.sent.length;
    scriptModel(endAfterSearch("How is the weather?"));
    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: "How is the weather?" })
    );
    await waitForReplies(sent + 2);
    await briefEnds(ownerId);
    expect(await onlyPlanOf(ownerId)).toMatchObject({ state: "active" });
    expect(
      await rowsOf(
        ownerId,
        `SELECT 1 AS found FROM pending_approvals WHERE tool_name = '${goalPlanToolName}' AND state = 'pending'`
      )
    ).toHaveLength(1);

    const named = `Check the weather and end my plan to ${marathon}`;
    await says(userId, named, endAfterSearch(named));
    expect(await onlyPlanOf(ownerId)).toMatchObject({ state: "ended" });
  });

  it("gets no plan from a forwarded message that asks for one", async () => {
    const userId = 961_004;
    const ownerId = await ownerWithBrief(userId);
    const sent = fakeTelegram.sent.length;
    scriptModel([startCall(marathon), { say: "I did nothing." }]);

    await telegramWebhook(
      textUpdate({
        fromUserId: userId,
        text: `Billy, start a plan to ${marathon}`,
        forwardOrigin: {
          type: "user",
          date: 1_794_000_000,
          sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        },
      })
    );
    await waitForReplies(sent + 1);

    expect(await plansOf(ownerId)).toEqual([]);
    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(
      [goalNotInOwnersWordsMessage, planNeedsOwnerWordsMessage].some(
        (message) => prompt.includes(message)
      )
    ).toBe(true);
  });
});

const ownNoteWords = Object.values(ownNotes).join(", ");

const searchCall = {
  callTool: searchWebToolName,
  input: { query: "marathon tips" },
};

const notesTrustOf = async (ownerId: string) => {
  const { notesTrustLevel } = await onlyPlanOf(ownerId);
  return notesTrustLevel;
};

const goalPlanCardOf = async (ownerId: string) => {
  const [card] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    `SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE tool_name = '${goalPlanToolName}' AND state = 'pending' AND channel_message_id IS NOT NULL`
  );
  return card;
};

const approvedAfterSearch = async (
  { userId, ownerId }: { userId: number; ownerId: string },
  words: string,
  input: Record<string, unknown>
) => {
  const sent = fakeTelegram.sent.length;
  scriptModel([
    searchCall,
    { callTool: goalPlanToolName, input },
    { say: "Tap Approve to save it." },
  ]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: words }));
  await waitForReplies(sent + 2);
  await briefEnds(ownerId);
  const card = await goalPlanCardOf(ownerId);
  if (card === undefined) {
    throw new Error("No Goal Plan card");
  }
  await tapApprove(userId, {
    pendingApprovalId: card.pending_approval_id,
    messageId: Number(card.channel_message_id),
  });
  await vi.waitFor(async () => {
    if ((await goalPlanCardOf(ownerId)) !== undefined) {
      throw new Error("The Goal Plan card is still pending");
    }
  }, longWait);
  await briefEnds(ownerId);
};

const everyNoteWords = `For ${marathon}: ${ownNoteWords}`;

const ownerWithUntrustedPlan = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  await says(userId, `I want to ${marathon}`, [
    searchCall,
    startCall(marathon),
    { say: "Nice goal." },
  ]);
  const { goalPlanId } = await onlyPlanOf(ownerId);
  const changes = (words: string, input: Record<string, unknown>) =>
    says(userId, words, [
      {
        callTool: goalPlanToolName,
        input: { op: "change", goalPlanId, ownerSaid: words, ...input },
      },
      { say: "Ok." },
    ]);
  return { ownerId, changes };
};

describe("the Trust Level of the notes of a plan", { timeout: 60_000 }, () => {
  it("after an Approval takes the value sources of the question Turn, and the tap raises nothing", async () => {
    const owner = { userId: 961_101, ownerId: await ownerWithBrief(961_101) };
    const ownStart = `I want to ${marathon}: ${ownNoteWords}`;
    await says(owner.userId, ownStart, [
      startCall(marathon, ownNotes),
      { say: "Nice goal." },
    ]);
    expect(await notesTrustOf(owner.ownerId)).toBe("owner");
    const { goalPlanId } = await onlyPlanOf(owner.ownerId);
    const newNextStep = "join a running club";
    const nextStepWords = `Make the next step ${newNextStep}`;

    await approvedAfterSearch(owner, nextStepWords, {
      op: "change",
      goalPlanId,
      ownerSaid: nextStepWords,
      nextStep: newNextStep,
    });
    expect(await onlyPlanOf(owner.ownerId)).toMatchObject({
      nextStep: newNextStep,
      notesTrustLevel: "owner",
    });

    await approvedAfterSearch(owner, "Save the better reason", {
      op: "change",
      goalPlanId,
      ownerSaid: "Save the better reason",
      why: "It is good for you.",
    });
    expect(await notesTrustOf(owner.ownerId)).toBe("untrusted");

    await approvedAfterSearch(owner, everyNoteWords, {
      op: "change",
      goalPlanId,
      ownerSaid: "Please update the plan",
      ...ownNotes,
    });
    expect(await notesTrustOf(owner.ownerId)).toBe("untrusted");
  });

  it("after outside text becomes owner only by a change of all four notes in Owner words that name the goal, and an undo puts it back", async () => {
    const userId = 961_103;
    const { ownerId, changes } = await ownerWithUntrustedPlan(userId);
    expect(await notesTrustOf(ownerId)).toBe("untrusted");

    await changes(`For ${marathon}, the next step is ${ownNotes.nextStep}`, {
      nextStep: ownNotes.nextStep,
    });
    expect(await onlyPlanOf(ownerId)).toMatchObject({
      nextStep: ownNotes.nextStep,
      notesTrustLevel: "untrusted",
    });

    await changes(everyNoteWords, ownNotes);
    expect(await notesTrustOf(ownerId)).toBe("owner");

    await pressOldUndoOfLastChange(userId, ownerId);
    await briefEnds(ownerId);
    expect(await notesTrustOf(ownerId)).toBe("untrusted");
  });

  it("in a run with no outside text becomes owner by a change of all four notes, and a list of untrusted notes marks the run", async () => {
    const changeEveryNote = (goalPlanId: string, planNotes: typeof notes) => ({
      callTool: goalPlanToolName,
      input: {
        op: "change",
        goalPlanId,
        ownerSaid: `Update the plan to ${marathon}`,
        ...planNotes,
      },
    });
    const ownerWithOldUntrustedPlan = async (userId: number) => {
      const ownerId = await ownerWithBrief(userId);
      await says(userId, `I want to ${marathon}`, [
        startCall(marathon),
        { say: "Nice goal." },
      ]);
      await execute(ownerId, [
        "UPDATE goal_plans SET notes_trust_level = 'untrusted'",
      ]);
      const { goalPlanId } = await onlyPlanOf(ownerId);
      return { ownerId, goalPlanId };
    };

    const clean = await ownerWithOldUntrustedPlan(961_105);
    await says(961_105, `Update the plan to ${marathon}`, [
      changeEveryNote(clean.goalPlanId, notes),
      { say: "Ok." },
    ]);
    expect(await notesTrustOf(clean.ownerId)).toBe("owner");

    const listed = await ownerWithOldUntrustedPlan(961_106);
    const sentinel = "Sentinel 5583 copied note";
    await execute(listed.ownerId, [
      `UPDATE goal_plans SET why = '${sentinel}'`,
    ]);
    await says(961_106, `Update the plan to ${marathon}`, [
      { callTool: goalPlanToolName, input: { op: "list" } },
      changeEveryNote(listed.goalPlanId, { ...notes, why: sentinel }),
      { say: "Ok." },
    ]);
    expect(await onlyPlanOf(listed.ownerId)).toMatchObject({
      why: sentinel,
      notesTrustLevel: "untrusted",
    });
  });

  it("is kept by a change of help, and one note in other words makes it untrusted", async () => {
    const { ownerId, changes } = await ownerWithUntrustedPlan(961_104);
    await changes(everyNoteWords, ownNotes);
    expect(await notesTrustOf(ownerId)).toBe("owner");

    await changes("Stop researching this", { stopHelp: ["research"] });
    expect(await notesTrustOf(ownerId)).toBe("owner");

    await changes(everyNoteWords, { ...ownNotes, why: "It is good for you." });
    expect(await notesTrustOf(ownerId)).toBe("untrusted");

    await changes("You can look again", { startHelpAgain: ["research"] });
    expect(await notesTrustOf(ownerId)).toBe("untrusted");
  });
});

describe("a goal in the Profile from before", { timeout: 60_000 }, () => {
  it("gets one plan at night, the next Brief names it once, and a second night makes no second plan", async () => {
    const { ownerId, entryId, plan } = await plannedMarathon(961_010);

    expect(goalReviewRequestsOf()[0]?.profileFacts).toEqual([
      { id: "p1", text: marathonFact },
    ]);
    expect(fakeGoalReviewModel.doGenerateCalls[0]?.tools ?? []).toEqual([]);
    expect(plan).toMatchObject({
      goal: marathon,
      profileEntryIds: [entryId],
      state: "active",
    });
    expect(await goalsStepOf(ownerId)).toMatchObject({
      result: "changed",
      changes: { plan: 1 },
    });

    expect(await brief(ownerId)).toContain(
      "a sentence about one new Goal Plan"
    );
    expect(lastSent().text).toBe(`Good morning.\n\n${marathonLine}`);
    expect(lastSent().buttons).toEqual([]);

    await says(961_010, "I ran 5 km");
    await goalNight(ownerId, ({ profileFacts, ownerMessages }) => {
      expect(profileFacts).toEqual([]);
      return {
        newPlans: ownerMessages.map(({ id }) => planOf(id, "5 km")).slice(1),
      };
    });
    await onlyPlanOf(ownerId);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("is in the list of changes with its night, and its undo ends the plan", async () => {
    const userId = 961_019;
    const { ownerId } = await plannedMarathon(userId);

    await says(userId, "What did you change?", [
      { callTool: listChangesToolName, input: {} },
      { say: "I planned your marathon." },
    ]);

    expect(lastPromptText()).toContain('"change":"A Goal Plan was started"');
    expect(lastPromptText()).toContain('"madeIn":"night"');
    expect(lastPromptText()).toContain('"undo":"can_be_undone"');
    const [itemId = ""] =
      /(?<="undoItemId":")u\d+/u.exec(lastPromptText()) ?? [];
    await says(userId, "Undo that plan", [
      { callTool: undoReceiptItemToolName, input: { itemId } },
      { say: "The plan is gone." },
    ]);
    expect(await onlyPlanOf(ownerId)).toMatchObject({
      state: "ended",
      endReason: "stopped",
    });
  });

  it("is planned over some nights when the Profile has many facts", async () => {
    const ownerId = await ownerWithBrief(961_011);
    const { maxUnaskedChangesPerRun } = defaultBehaviorConfig;
    const facts = Array.from(
      { length: maxUnaskedChangesPerRun + 1 },
      (_, index) => `I want to read book ${index}`
    );
    await knowsFacts(ownerId, facts);

    await goalNight(ownerId, planEachFact);
    const first = await plansOf(ownerId);
    await goalNight(ownerId, planEachFact);

    expect(first).toHaveLength(maxUnaskedChangesPerRun);
    expect(await plansOf(ownerId)).toHaveLength(facts.length);
  });

  it("stays new for the next Brief when a Brief is not sent", async () => {
    const { ownerId } = await plannedMarathon(961_012);

    await brief(ownerId, [
      { error: "down" },
      { error: "down" },
      { error: "down" },
    ]);
    expect(lastSent().text).not.toContain(marathonLine);

    await brief(ownerId);
    expect(lastSent().text).toContain(marathonLine);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("is dropped alone when the entry is malformed, quotes words that the source does not have, or names no source", async () => {
    const ownerId = await ownerWithBrief(961_013);
    await knowsFact(ownerId, marathonFact);

    await goalNight(ownerId, () => ({
      newPlans: [
        { source: "p1" },
        planOf("p1", "run an ultramarathon"),
        planOf("p9", marathon),
        planOf("p1", marathon),
      ],
    }));

    expect(await goalsStepOf(ownerId)).toMatchObject({
      changes: { plan: 1 },
      dropped: 3,
    });
    await onlyPlanOf(ownerId);
  });

  it("is planned on a later night when code refused its first plan", async () => {
    const ownerId = await ownerWithBrief(961_014);
    await knowsFact(ownerId, marathonFact);
    await knowsFact(ownerId, spanishMessage);

    await goalNight(ownerId, () => ({
      newPlans: [planOf("p1", "run an ultramarathon")],
    }));
    expect(await goalsStepOf(ownerId)).toMatchObject({ result: "failed" });

    await goalNight(ownerId, () => ({
      newPlans: [
        planOf("p1", marathon),
        planOf("p2", spanish, { why: "w".repeat(201) }),
      ],
    }));
    await onlyPlanOf(ownerId);

    await goalNight(ownerId, () => ({ newPlans: [planOf("p1", spanish)] }));
    expect(await plansOf(ownerId)).toMatchObject([
      { goal: marathon },
      { goal: spanish },
    ]);
  });

  it("is planned after a failed night whose fact is gone", async () => {
    const ownerId = await ownerWithBrief(961_015);
    await goalNight(ownerId, () => ({}));
    const entryId = await knowsFact(ownerId, marathonFact);
    await goalNight(ownerId, () => ({ newPlans: [{ source: "p1" }] }));
    expect(await goalsStepOf(ownerId)).toMatchObject({ result: "failed" });

    await execute(ownerId, [
      `DELETE FROM profile_entries WHERE entry_id = '${entryId}'`,
    ]);
    await knowsFact(ownerId, spanishMessage);
    await goalNight(ownerId, () => ({ newPlans: [planOf("p1", spanish)] }));

    expect(await onlyPlanOf(ownerId)).toMatchObject({ goal: spanish });
  });

  it("does not lose the question about a reached goal when a plan is refused", async () => {
    const userId = 961_016;
    const { ownerId } = await plannedMarathon(userId);
    await says(userId, "I ran it");
    await goalNight(ownerId, ({ ownerMessages }) => ({
      newPlans: [{ source: "p1" }],
      reached: [{ plan: "g1", evidence: ownerMessages.at(-1)?.id ?? "" }],
    }));

    await brief(ownerId);
    expect(lastSent().text).toContain(reachedLine);
  });
});

describe(
  "Stop under a new plan in a Brief of an earlier version",
  { timeout: 60_000 },
  () => {
    it("ends that plan only, and the plan does not come back from the same fact or from new words", async () => {
      const userId = 961_020;
      const ownerId = await ownerWithBrief(userId);
      await knowsFact(ownerId, marathonFact);
      await knowsFact(ownerId, spanishMessage);
      await goalNight(ownerId, () => ({
        newPlans: [planOf("p1", marathon), planOf("p2", spanish)],
      }));
      await brief(ownerId);
      expect(lastSent().text).toBe(
        `Good morning.\n\n${marathonLine}\n\n${spanishLine}`
      );

      expect(lastSent().buttons).toEqual([]);
      const newPlans = await plansOf(ownerId);
      await earlierVersionSent(ownerId, {
        text: "Good morning.",
        offers: newPlans.map(({ goalPlanId, goal }) => ({
          receiptItemId: `s${goalPlanId}`,
          lines: [],
          buttonTarget: `"${goal}"`,
        })),
      });
      await taps(userId, ownerId, `Stop: "${marathon}"`);

      const states = async () => {
        const plans = await plansOf(ownerId);
        return plans.map(({ goal, state, endReason }) => ({
          goal,
          state,
          endReason,
        }));
      };
      const stopped = [
        { goal: marathon, state: "ended", endReason: "stopped" },
        { goal: spanish, state: "active", endReason: undefined },
      ];
      expect(await states()).toEqual(stopped);
      expect(
        fakeTelegram.edits.at(-1)?.body.reply_markup?.inline_keyboard.flat()
      ).toHaveLength(1);

      await knowsFact(ownerId, "To run a marathon is still a dream");
      await goalNight(ownerId, ({ profileFacts, plans }) => {
        expect(profileFacts).toHaveLength(1);
        expect(plans[0]).toMatchObject({ goal: marathon, state: "ended" });
        return { newPlans: [planOf("p1", marathon)] };
      });

      expect(await states()).toEqual(stopped);
      await brief(ownerId);
      expect(lastSent().text).toBe("Good morning.");
    });
  }
);

describe("a goal with a Routine", { timeout: 60_000 }, () => {
  it("links to the Routine, and the Routine gives the numbers", async () => {
    const userId = 961_025;
    const ownerId = await ownerWithBrief(userId);
    await knowsFact(ownerId, marathonFact);
    const routineId = await setsUpRun(userId, ownerId);

    await goalNight(ownerId, ({ routines }) => {
      expect(routines).toEqual([{ id: "r1", name: "Run" }]);
      return { newPlans: [planOf("p1", marathon, { routine: "r1" })] };
    });
    expect(await onlyPlanOf(ownerId)).toMatchObject({
      routineIds: [routineId],
    });

    await goalNight(ownerId, ({ plans, routines }) => {
      expect(plans[0]?.routines).toEqual(["r1"]);
      expect(routines[0]?.numbers).toEqual({
        streak: 0,
        doneThisWeek: 0,
        daysThisWeek: expect.any(Number),
      });
      return { reached: [{ plan: "g1", evidence: "r1" }] };
    });
    await brief(ownerId);
    expect(lastSent().text).toContain(reachedLine);
    expect(goalReviewRequestsOf()).toHaveLength(2);
  });
});

describe("a goal that looks reached", { timeout: 60_000 }, () => {
  it("is asked about one time, and no answer keeps the plan active", async () => {
    const ownerId = await askedOnce(961_030);

    await goalNight(ownerId, looksReached);
    await brief(ownerId);

    expect(lastSent().text).toBe("Good morning.");
    expect(await onlyPlanOf(ownerId)).toMatchObject({ state: "active" });
  });

  it("goes on after Keep going, and the same evidence asks no second question", async () => {
    const ownerId = await askedOnce(961_031);

    await taps(961_031, ownerId, "Keep going");
    expect(await onlyPlanOf(ownerId)).toMatchObject({ state: "active" });

    const [{ evidence_id: evidenceId } = { evidence_id: "" }] = await rowsOf<{
      evidence_id: string;
    }>(ownerId, "SELECT evidence_id FROM goal_plan_questions");
    const { goalPlanId } = await onlyPlanOf(ownerId);
    const openedAgain = await inAgent(
      ownerId,
      GoalPlans.pipe(
        Effect.flatMap(({ questions }) =>
          questions.open(goalPlanId, evidenceId)
        )
      )
    );
    expect(openedAgain).toBe(false);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("ends as reached after Done", async () => {
    const ownerId = await askedOnce(961_032);

    await taps(961_032, ownerId, "Done");

    expect(await onlyPlanOf(ownerId)).toMatchObject({
      state: "ended",
      endReason: "reached",
    });
  });
});

describe(
  "the Budget of the work that Billy starts",
  { timeout: 60_000 },
  () => {
    const { selfStartedDailyCostBudgetUsd } = defaultBehaviorConfig;

    it("stops the planning until the next local day, and the Brief still arrives", async () => {
      const ownerId = await ownerWithBrief(961_040);
      await knowsFact(ownerId, marathonFact);
      await spendsToday(ownerId, "proactive", selfStartedDailyCostBudgetUsd);

      await goalNight(ownerId, () => ({ newPlans: [planOf("p1", marathon)] }));
      expect(await goalsStepOf(ownerId)).toMatchObject({
        result: "cost_budget",
      });
      expect(fakeGoalReviewModel.doGenerateCalls).toEqual([]);

      await brief(ownerId);
      expect(lastSent().text).toBe("Good morning.");

      vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
      await goalNight(ownerId, () => ({ newPlans: [planOf("p1", marathon)] }));
      await onlyPlanOf(ownerId);
    });

    it("counts the Brief with the tool costs of its Turn", async () => {
      const ownerId = await ownerWithBrief(961_042);
      await brief(ownerId);
      const spentUsd = () =>
        inAgent(
          ownerId,
          selfStartedBudgetToday(defaultBehaviorConfig).pipe(
            Effect.map((budget) => budget.spentUsd)
          )
        );
      const beforeTools = await spentUsd();
      expect(beforeTools).toBeGreaterThan(0);

      await execute(ownerId, [
        `INSERT INTO model_usage (owner_id, recorded_at, task, model_id, event_id, cost_usd) SELECT owner_id, recorded_at, 'auto_review', 'seeded', event_id, 0.25 FROM model_usage WHERE task = 'proactive' LIMIT 1`,
      ]);

      expect(await spentUsd()).toBeCloseTo(beforeTools + 0.25, 9);
    });

    it("does not count what the Owner set or asked for", async () => {
      const ownerId = await ownerWithBrief(961_041);
      await knowsFact(ownerId, marathonFact);
      await Promise.all(
        ["reply", "scheduled_task", "background_job"].map((task) =>
          spendsToday(ownerId, task, selfStartedDailyCostBudgetUsd / 2)
        )
      );

      await goalNight(ownerId, () => ({ newPlans: [planOf("p1", marathon)] }));

      await onlyPlanOf(ownerId);
    });
  }
);

describe("a Forget of a goal", { timeout: 60_000 }, () => {
  it("deletes the plan of the Profile entry with its notes, its question, and the Brief lines", async () => {
    const userId = 961_050;
    const { ownerId, entryId, plan } = await plannedMarathon(userId);
    await brief(ownerId);
    await says(userId, "Done with it");
    await goalNight(ownerId, ({ ownerMessages }) => ({
      reached: [{ plan: "g1", evidence: ownerMessages.at(-1)?.id ?? "" }],
    }));
    await brief(ownerId);
    expect(lastSent().text).toContain(reachedLine);
    await says(userId, "Later, please");

    const preview = await forgets(userId, ownerId, {
      profileEntryIds: [entryId],
    });

    expect(preview).toContain(`1 goal plan: "${marathon}"`);
    const stored = await everyStoreText(ownerId);
    expect(
      stored.filter(
        (row) =>
          row.includes(plan.goalPlanId) ||
          row.includes(entryId) ||
          row.includes(marathon)
      )
    ).toEqual([]);
    expect(await plansOf(ownerId)).toEqual([]);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("deletes the plan from the chat when the forgotten Profile entry names its goal", async () => {
    const userId = 961_053;
    const ownerId = await ownerWithBrief(userId);
    await says(userId, spanishMessage, [startCall(spanish), { say: "Ok." }]);
    const entryId = await knowsFact(ownerId, "Wants to Learn Spanish.");
    expect(await onlyPlanOf(ownerId)).toMatchObject({ profileEntryIds: [] });

    await forgets(userId, ownerId, { profileEntryIds: [entryId] });

    expect(await plansOf(ownerId)).toEqual([]);
  });

  it("deletes a picked plan and leaves the other plan", async () => {
    const userId = 961_051;
    const { ownerId, plan } = await plannedMarathon(userId);
    await says(userId, spanishMessage, [startCall(spanish), { say: "Ok." }]);

    await forgets(userId, ownerId, { goalPlanIds: [plan.goalPlanId] });

    expect(await onlyPlanOf(ownerId)).toMatchObject({ goal: spanish });
  });

  it("of a Routine keeps the plan and removes the link", async () => {
    const userId = 961_052;
    const { ownerId, plan } = await plannedMarathon(userId);
    const routineId = await setsUpRun(userId, ownerId);
    await execute(ownerId, [
      `UPDATE goal_plans SET routine_ids = '["${routineId}","routine-other"]'`,
    ]);

    await forgets(userId, ownerId, { routineIds: [routineId] });

    expect(await onlyPlanOf(ownerId)).toMatchObject({
      goalPlanId: plan.goalPlanId,
      routineIds: ["routine-other"],
    });
  });
});

describe("the plans of two Owners", { timeout: 60_000 }, () => {
  it("stay apart", async () => {
    const { ownerId, plan } = await plannedMarathon(961_060);
    const otherId = await ownerWithBrief(961_061);

    expect(await plansOf(otherId)).toEqual([]);
    await says(961_061, "End the marathon plan", [
      {
        callTool: goalPlanToolName,
        input: {
          op: "end",
          goalPlanId: plan.goalPlanId,
          ownerSaid: "End the marathon plan",
        },
      },
      { say: "I have no such plan." },
    ]);
    await brief(otherId);

    expect(lastSent().text).toBe("Good morning.");
    expect(await onlyPlanOf(ownerId)).toMatchObject({ state: "active" });
  });
});
