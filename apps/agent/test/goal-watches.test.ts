import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { goalsToolName } from "../src/goal-plan/goals-tool-names.ts";
import {
  closedWatchPressNotice,
  fullWatchPressNotice,
} from "../src/personal-agent/watch-suggestion-press.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import { resetJobModel } from "./fake-job-model.ts";
import { resetLookModel } from "./fake-look-model.ts";
import { fakeBrowser, fakeModel, fakeTelegram, scriptModel } from "./fakes.ts";
import {
  everyStoreText,
  execute,
  rowsOf,
  tapApprove,
} from "./forget-test-agent.ts";
import { answerText, foundUrl } from "./goal-job-flow.ts";
import {
  daysPass,
  forgetsGoal,
  goal,
  labelsOfLast,
  lastSent,
  ownerWithGoal,
  planRow,
  taps,
} from "./goal-looks.ts";
import {
  finishFieldsOfLastCall,
  firstCheckEnds,
  hourPasses,
  jobSuggests,
  laterJobSuggests,
  placesOnPage,
  seedPageWatches,
  statesOf,
  suggestedInBrief,
  suggestionsOf,
  suggestionText,
  watchesOf,
  watchLabel,
} from "./goal-watch-flow.ts";
import {
  brief,
  briefEnds,
  fireDue,
  says,
  startMorning,
} from "./nights-and-briefs.ts";
import { pressOldButton } from "./old-undo-button.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const lastNotice = () => fakeTelegram.pressAnswers.at(-1)?.text;

const editsGoal = async (
  userId: number,
  ownerId: string,
  edit: Record<string, unknown>
) => {
  const plan = await planRow(ownerId);
  const words = `About the marathon: ${Object.values(edit).join(" ")}`;
  scriptModel([
    {
      callTool: goalsToolName,
      input: { goalPlanId: plan?.goal_plan_id, ownerSaid: words, ...edit },
    },
    { say: "Ok." },
  ]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: words }));
  await briefEnds(ownerId);
  const [approval] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending' AND channel_message_id IS NOT NULL"
  );
  if (approval !== undefined) {
    await tapApprove(userId, {
      pendingApprovalId: approval.pending_approval_id,
      messageId: Number(approval.channel_message_id),
    });
    await briefEnds(ownerId);
  }
};

const sentTextsSince = (index: number) =>
  fakeTelegram.sent.slice(index).map(({ body }) => body.text ?? "");

useFakeClock();

beforeEach(() => {
  startMorning();
  resetLookModel();
  resetJobModel();
  fakeBrowser.reset();
});

afterEach(() => {
  resetJobModel();
});

const dayText = (millis: number) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).formatToParts(millis);
  const partOf = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${partOf("weekday")} ${partOf("day")} ${partOf("month")}`;
};

describe("a watch that Billy suggests for a goal", { timeout: 60_000 }, () => {
  it("comes in the Brief, checks nothing before Start, and is then a normal watch of 30 days", async () => {
    const userId = 1_019_001;
    const lastDay = dayText(Date.now() + 30 * 24 * 60 * 60 * 1000);
    const ownerId = await ownerWithGoal(userId);
    await jobSuggests(ownerId);
    expect(await statesOf(ownerId)).toEqual(["proposed"]);
    await daysPass(ownerId, 2);

    await brief(ownerId);
    const inBrief = lastSent();
    expect(inBrief.text).toContain(answerText);
    expect(inBrief.text).toContain(suggestionText);
    expect(labelsOfLast()).toEqual([
      "Show me",
      "Not now",
      "Start",
      "Details",
      "No",
    ]);

    const readsBefore = fakeBrowser.reads.length;
    await fireDue(ownerId);
    expect(fakeBrowser.reads).toHaveLength(readsBefore);

    await taps(userId, ownerId, { label: "Details", on: inBrief });
    const details = lastSent().text;
    expect(details).toContain(foundUrl);
    expect(details).toContain("about every hour");
    expect(details).toContain(`Until: ${lastDay}`);
    expect(await statesOf(ownerId)).toEqual(["proposed"]);

    const [suggested] = await watchesOf(ownerId);
    await taps(userId, ownerId, { label: "Start", on: inBrief });
    expect(lastSent().text).toBe(
      `I watch "${watchLabel}" now, until ${lastDay}.`
    );
    expect(labelsOfLast()).toEqual([]);
    await firstCheckEnds(ownerId);
    expect(await watchesOf(ownerId)).toMatchObject([
      {
        trigger_id: suggested?.trigger_id,
        state: "active",
        trust_level: "untrusted",
        goal,
        read: suggested?.read,
        ends_at: suggested?.ends_at,
      },
    ]);

    placesOnPage(4);
    const sent = fakeTelegram.sent.length;
    await hourPasses(fakeBrowser.reads.length + 1);
    await advanceUntil(() =>
      expect(fakeTelegram.sent.length).toBeGreaterThan(sent)
    );

    await pressOldButton(userId, `x${suggested?.trigger_id}`);
    await briefEnds(ownerId);
    expect(await statesOf(ownerId)).toEqual(["stopped"]);
  });

  it("can be paused, listed, and stopped in words after Start, and not before", async () => {
    const userId = 1_019_002;
    const ownerId = await ownerWithGoal(userId);
    await suggestedInBrief(ownerId);
    const inBrief = lastSent();
    const [watch] = await watchesOf(ownerId);
    const stops = () =>
      says(userId, "Stop that watch", [
        {
          callTool: triggerToolName,
          input: { op: "stop", watchId: watch?.trigger_id },
        },
        { say: "Done." },
      ]);

    await stops();
    expect(await statesOf(ownerId)).toEqual(["proposed"]);
    await taps(userId, ownerId, { label: "Start", on: inBrief });
    await says(userId, "Pause that watch", [
      {
        callTool: triggerToolName,
        input: { op: "pause", watchId: watch?.trigger_id },
      },
      { callTool: triggerToolName, input: { op: "list" } },
      { say: "Paused." },
    ]);
    expect(await statesOf(ownerId)).toEqual(["paused"]);
    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      watchLabel
    );
    await stops();
    expect(await statesOf(ownerId)).toEqual(["stopped"]);
  });

  it("starts once and says it once when the press comes twice", async () => {
    const userId = 1_019_003;
    const ownerId = await ownerWithGoal(userId);
    await suggestedInBrief(ownerId);
    const inBrief = lastSent();
    const sent = fakeTelegram.sent.length;

    await taps(userId, ownerId, { label: "Start", on: inBrief });
    await execute(ownerId, [
      "UPDATE inbox_events SET state = 'pending' WHERE rowid = (SELECT max(rowid) FROM inbox_events WHERE kind = 'UndoPressed')",
    ]);
    await fireDue(ownerId);
    await advanceUntil(async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([])
    );

    expect(
      sentTextsSince(sent).filter((text) => text.startsWith("I watch"))
    ).toHaveLength(1);
    expect(await statesOf(ownerId)).toEqual(["active"]);
  });
});

describe("no watch is suggested", { timeout: 60_000 }, () => {
  it.each([
    ["a page that the job did not read", { url: "https://found.example/2" }],
    ["a check that fails on the page", { script: "async function run() {}" }],
    ["a link in its name", { label: "See https://bad.example" }],
  ])("for %s, and the answer still comes", async (why, change) => {
    const ownerId = await ownerWithGoal(1_019_100 + why.length);
    await jobSuggests(ownerId, change);

    expect(await watchesOf(ownerId)).toEqual([]);
    expect(await suggestionsOf(ownerId)).toEqual([]);
    await brief(ownerId);
    expect(lastSent().text).toContain(answerText);
    expect(labelsOfLast()).toEqual(["Show me", "Not now"]);
  });

  it("for a page that the Owner has a stopped watch for", async () => {
    const ownerId = await ownerWithGoal(1_019_024);
    await seedPageWatches(ownerId, 1, {
      url: `${foundUrl}/#top`,
      state: "stopped",
    });
    await jobSuggests(ownerId);
    expect(finishFieldsOfLastCall()).toContain("watch");
    expect(await watchesOf(ownerId)).toEqual([]);
  });

  it("in the 7 days after one with the answer No", async () => {
    const userId = 1_019_026;
    const ownerId = await ownerWithGoal(userId);
    await suggestedInBrief(ownerId);
    const inBrief = lastSent();
    await taps(userId, ownerId, { label: "Show me", on: inBrief });
    await taps(userId, ownerId, { label: "No", on: inBrief });
    expect(await statesOf(ownerId)).toEqual([]);

    await laterJobSuggests(ownerId, { days: 5 });
    expect(finishFieldsOfLastCall()).not.toContain("watch");
    expect(await suggestionsOf(ownerId)).toHaveLength(1);
    await brief(ownerId);
    await taps(userId, ownerId, { label: "Show me" });

    await laterJobSuggests(ownerId, {
      days: 3,
      change: { label: "Run places", when: "a place is free" },
    });
    expect(finishFieldsOfLastCall()).toContain("watch");
    expect(await suggestionsOf(ownerId)).toHaveLength(2);
    expect(await statesOf(ownerId)).toEqual(["proposed"]);
  });
});

describe("a suggestion starts nothing", { timeout: 60_000 }, () => {
  it("after its day is over", async () => {
    const userId = 1_019_031;
    const ownerId = await ownerWithGoal(userId);
    await suggestedInBrief(ownerId);
    const inBrief = lastSent();
    await daysPass(ownerId, 1);

    await taps(userId, ownerId, { label: "Start", on: inBrief });
    expect(lastNotice()).toBe(closedWatchPressNotice);
    expect(await watchesOf(ownerId)).toEqual([]);
  });

  it("when 10 page watches run, and starts after one of them stops", async () => {
    const userId = 1_019_032;
    const ownerId = await ownerWithGoal(userId);
    await suggestedInBrief(ownerId);
    const inBrief = lastSent();
    await seedPageWatches(ownerId, 10);

    await taps(userId, ownerId, { label: "Start", on: inBrief });
    expect(lastNotice()).toBe(fullWatchPressNotice);
    expect(await statesOf(ownerId)).toEqual(["proposed"]);

    await execute(ownerId, [
      "UPDATE triggers SET state = 'stopped' WHERE trigger_id = 'watch-seeded-3'",
    ]);
    await taps(userId, ownerId, { label: "Start", on: inBrief });
    expect(await statesOf(ownerId)).toEqual(["active"]);
  });

  it.each([
    ["pause", {}],
    ["change", { webSearch: "refused" }],
  ] as const)("after the Owner says %s (%o)", async (op, change) => {
    const userId = 1_019_040 + op.length + Object.keys(change).join("").length;
    const ownerId = await ownerWithGoal(userId);
    await suggestedInBrief(ownerId);
    const inBrief = lastSent();
    await editsGoal(userId, ownerId, { op, ...change });
    expect(await watchesOf(ownerId)).toEqual([]);

    await taps(userId, ownerId, { label: "Start", on: inBrief });
    expect(lastNotice()).toBe(closedWatchPressNotice);
    expect(await watchesOf(ownerId)).toEqual([]);
  });
});

describe("the Forget of a suggested watch", { timeout: 60_000 }, () => {
  it("goes with the goal, and the preview names it", async () => {
    const userId = 1_019_051;
    const ownerId = await ownerWithGoal(userId);
    await suggestedInBrief(ownerId);
    const inBrief = lastSent();
    await taps(userId, ownerId, { label: "Show me", on: inBrief });
    await taps(userId, ownerId, { label: "Details", on: inBrief });
    await taps(userId, ownerId, { label: "Start", on: inBrief });
    await firstCheckEnds(ownerId);
    const [watch] = await watchesOf(ownerId);

    const { goalPlanId, preview } = await forgetsGoal(userId, ownerId);

    expect(preview).toContain(`1 watch: "${watchLabel}"`);
    const stored = await everyStoreText(ownerId);
    expect(
      stored.filter((row) =>
        [goalPlanId, watchLabel].some((words) => row.includes(words))
      )
    ).toEqual([]);
    const rowsOfWatch = stored.filter(
      (row) =>
        row.includes(watch?.trigger_id ?? "") && !row.startsWith("model_usage")
    );
    expect(rowsOfWatch).toEqual([]);
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM quiet_looks WHERE watch_suggested_at IS NOT NULL"
      )
    ).toHaveLength(1);
  });
});

describe("a started watch", { timeout: 60_000 }, () => {
  it("stays a watch of the Owner when the goal ends", async () => {
    const userId = 1_019_061;
    const ownerId = await ownerWithGoal(userId);
    await suggestedInBrief(ownerId);
    await taps(userId, ownerId, { label: "Start" });
    await editsGoal(userId, ownerId, { op: "end" });
    expect(await statesOf(ownerId)).toEqual(["active"]);
  });
});
