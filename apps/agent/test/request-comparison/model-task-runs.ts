import type { ModelMessage } from "ai";
import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { expect, vi } from "vitest";

import { seedProactiveMessages } from "../../eval/seed-proactive-messages.ts";
import { defaultBehaviorConfig } from "../../src/behavior/behavior-config.ts";
import { runBrowserTaskToolName } from "../../src/browser-task/browser-task-names.ts";
import { startPartToolName } from "../../src/job-part/part-values.ts";
import { notesToolName } from "../../src/notes/notes-tool-names.ts";
import { offerVoicesToolName } from "../../src/onboarding/offer-voices-tool-name.ts";
import { Schedules } from "../../src/schedule/schedules.ts";
import { learnStyleToolName } from "../../src/style-writer/learn-style-tool-name.ts";
import {
  callPages,
  distanceSource,
  ownerWithRuns,
  pageInput,
} from "../billy-page-flow.ts";
import { advanceUntil } from "../fake-clock.ts";
import {
  resetJobModel,
  scriptJobModel,
  scriptPart,
} from "../fake-job-model.ts";
import { resetLookModel } from "../fake-look-model.ts";
import { fakeOwnerBrowser } from "../fake-owner-browser.ts";
import {
  fakeBurstWait,
  fakeTelegram,
  fakeTool,
  holdModel,
  resetFakes,
  scriptGoalReview,
  scriptModel,
  scriptOutcomeReview,
  scriptReviewer,
  scriptStyleWriter,
} from "../fakes.ts";
import { inAgent } from "../first-look-steps.ts";
import {
  agentOf,
  keepNote,
  rowsOf,
  waitForReplies,
} from "../forget-test-agent.ts";
import {
  cardNumber,
  keepWorking as keepWorkingOnForm,
  offerForm,
  prepareBooking,
  startFormJob,
} from "../form-card-flow.ts";
import {
  brings,
  look,
  otherTopic,
  ownerWithGoal,
  picks,
} from "../goal-looks.ts";
import {
  finishPart,
  searchesWeb,
  startsAJob,
  startsPart,
} from "../job-part-flow.ts";
import {
  finishJob,
  firesTask,
  flatsUrl,
  keepWorking,
  ownerWhoWrote,
  sentTexts,
  waitFor,
} from "../job-start-flow.ts";
import { messageOfTokens } from "../message-of-tokens.ts";
import {
  brief,
  fireDue,
  night,
  ownerWithBrief,
  says,
  startMorning,
} from "../nights-and-briefs.ts";
import { ownerInWarsaw } from "../owner-with-data.ts";
import { quietHoursAndBriefLaterToday } from "../quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "../telegram-requests.ts";
import { startWatch } from "../trigger-flow.ts";

interface ModelTaskRun {
  readonly name: string;
  readonly runForOwner: (userId: number) => Promise<string>;
}

const readsNotes = {
  callTool: notesToolName,
  input: { op: "search", query: "flat" },
};

const inboxIsEmpty = (ownerId: string) =>
  waitFor(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

export const compactedChat = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  scriptModel([
    { say: "First answer" },
    { say: "Second answer" },
    { say: "Third answer" },
    { say: "Fourth answer" },
    { say: "They talked about A.", outputTokens: 300 },
    readsNotes,
    { say: "Fifth answer" },
  ]);
  const releaseModel = holdModel(4);
  const chat = async ([tokens, ...later]: readonly number[], replies = 1) => {
    if (tokens === undefined) {
      return;
    }
    await telegramWebhook(
      textUpdate({
        fromUserId: userId,
        text: messageOfTokens(`message ${replies}`, tokens),
      })
    );
    await waitForReplies(replies);
    await chat(later, replies + 1);
  };
  await chat([10_000, 10_000, 9000, 2000]);
  releaseModel();
  await waitFor(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM conversation_messages WHERE kind = 'summary'"
      )
    ).toHaveLength(1)
  );
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "Any flat?" }));
  await waitForReplies(5);
  await inboxIsEmpty(ownerId);
  return ownerId;
};

const earlierThinkingAndRemovedInput: readonly ModelMessage[] = [
  {
    role: "assistant",
    content: [
      { type: "reasoning", text: "The Owner looks for a flat." },
      {
        type: "tool-call",
        toolCallId: "earlier-call",
        toolName: notesToolName,
        input: { op: "search", removed: "[Input removed from the history]" },
      },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: "earlier-call",
        toolName: notesToolName,
        output: { type: "json", value: { notes: [] } },
      },
    ],
  },
];

const chatAfterThinking = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await runInDurableObject(await agentOf(ownerId), async (instance, state) => {
    await instance.runtime.runPromise(Effect.void);
    for (const message of earlierThinkingAndRemovedInput) {
      state.storage.sql.exec(
        "INSERT INTO conversation_messages (event_id, kind, message, trust_level, recorded_at) VALUES ('earlier-turn', 'step', ?, 'owner', ?)",
        JSON.stringify(message),
        new Date().toISOString()
      );
    }
  });
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "thanks" }));
  await waitForReplies(1);
  await inboxIsEmpty(ownerId);
  return ownerId;
};

const voiceCardWithText = async (userId: number) => {
  const ownerId = await addOwner(userId);
  scriptModel([
    {
      callTools: [{ tool: offerVoicesToolName, input: {} }],
      say: "Sure, I can keep that for you.",
    },
    { say: "" },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "can you keep notes?" })
  );
  await waitForReplies(2);
  await inboxIsEmpty(ownerId);
  return ownerId;
};

const scheduledTask = async (userId: number) => {
  const ownerId = await ownerWhoWrote(userId);
  scriptModel([readsNotes, { say: "No flat yet." }]);
  await firesTask(ownerId, "Look in my Notes for a flat");
  await waitForReplies(1);
  await inboxIsEmpty(ownerId);
  return ownerId;
};

const firedTrigger = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await inAgent(ownerId, quietHoursAndBriefLaterToday("Europe/Warsaw"));
  await startWatch(userId, ownerId);
  const sent = fakeTelegram.sent.length;
  scriptModel([
    {
      callTool: notesToolName,
      input: { op: "add", text: "invoice from Globex" },
    },
    { say: "Noted." },
    readsNotes,
    { say: "Globex sent an invoice." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "note: invoice from Globex" })
  );
  await waitForReplies(sent + 2);
  await inboxIsEmpty(ownerId);
  return ownerId;
};

const jobWithPartAndBrowser = async (userId: number) => {
  const ownerId = await ownerWhoWrote(userId);
  const cafe = "a quiet cafe in Gdańsk";
  scriptJobModel([
    {
      callTool: runBrowserTaskToolName,
      input: { goal: "find a flat", startUrl: flatsUrl, locale: "en-GB" },
    },
    {
      callTool: "finish",
      input: {
        result: "found",
        quotes: ["Flat by the park: 2 rooms, 2800 zł"],
      },
    },
    startsPart(cafe),
    keepWorking("The search runs."),
    finishJob("Cafe Fale is quiet."),
  ]);
  scriptPart(cafe, [searchesWeb(cafe), finishPart("Cafe Fale")]);
  await startsAJob(userId, `Find ${cafe}, and look at ${flatsUrl}`);
  await waitFor(() =>
    expect(sentTexts().join("\n")).toContain("Cafe Fale is quiet.")
  );
  return ownerId;
};

const jobWithTextBetweenSteps = async (userId: number) => {
  const ownerId = await ownerWhoWrote(userId);
  const flats = "the larger of the two made-up flats";
  scriptJobModel([
    {
      callTool: startPartToolName,
      input: { brief: flats },
      thinking: "A Part can compare the flats.",
      text: "I start a Part.",
    },
    { say: "The Part runs now." },
    keepWorking("The Part compares the flats."),
    finishJob("The second flat is larger."),
  ]);
  scriptPart(flats, [
    {
      callTool: "no_such_tool",
      input: { flat: 1 },
      thinking: "I need the size of each flat.",
      text: "I compare the sizes.",
    },
    { say: "The second flat has more space." },
    finishPart("The second flat"),
  ]);
  await startsAJob(userId, `Find ${flats}`);
  await waitFor(() =>
    expect(sentTexts().join("\n")).toContain("The second flat is larger.")
  );
  return ownerId;
};

export const jobThatPreparesAForm = async (userId: number) => {
  const ownerId = await startFormJob(userId, [
    ...prepareBooking(),
    offerForm(1),
    keepWorkingOnForm,
  ]);
  await cardNumber(1);
  return ownerId;
};

const learnedStyle = async (userId: number) => {
  const ownerId = await addOwner(userId);
  scriptModel([
    { callTool: learnStyleToolName, input: {} },
    { say: "Fewer jokes now." },
  ]);
  scriptStyleWriter([
    { changes: [{ action: "add", text: "No jokes", source: "agent" }] },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "stop with the jokes" })
  );
  await waitForReplies(1);
  await inboxIsEmpty(ownerId);
  return ownerId;
};

const madePage = async (userId: number) => {
  const { ownerId, runId } = await ownerWithRuns(userId);
  await callPages(userId, pageInput([distanceSource(runId)]));
  await inboxIsEmpty(ownerId);
  return ownerId;
};

export const reviewedCall = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  fakeTool.namesItsChange = true;
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  scriptModel([
    { callTool: fakeTool.name, input: { word: "Dinner at Osteria" } },
    { say: "Tap Approve." },
  ]);
  scriptReviewer([{ answer: "ask" }]);
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "Dinner at Osteria on Friday.",
      forwardOrigin: {
        type: "user",
        sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        date: 1_794_000_000,
      },
    })
  );
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "Remind me about this dinner" })
  );
  await waitForReplies(2);
  await inboxIsEmpty(ownerId);
  return ownerId;
};

export const sentPhoto = async (userId: number) => {
  const ownerId = await addOwner(userId);
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((input) =>
      Promise.resolve(
        String(input instanceof Request ? input.url : input).includes(
          "/getFile"
        )
          ? Response.json({ ok: true, result: { file_path: "documents/f" } })
          : new Response(new Uint8Array([1, 2, 3]))
      )
    );
  try {
    const { message, ...update } = textUpdate({ fromUserId: userId, text: "" });
    const { text: _noText, ...photoMessage } = message;
    await telegramWebhook({
      ...update,
      message: {
        ...photoMessage,
        photo: [{ file_id: "photo-1", width: 8, height: 8, file_size: 3 }],
        caption: "what is this?",
      },
    });
    await waitForReplies(1);
    await inboxIsEmpty(ownerId);
  } finally {
    network.mockRestore();
  }
  return ownerId;
};

const proactiveBrief = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  await brief(ownerId, [readsNotes, { say: "Good morning." }]);
  return ownerId;
};

export const nightReview = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  await says(userId, "I decided to learn Spanish this year");
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      seedProactiveMessages([
        {
          kind: "follow_up",
          text: "Did you send the contract?",
          sentHoursAgo: 40,
          outcome: "ignored",
        },
      ])
    )
  );
  scriptOutcomeReview([{ message: "p1", label: "not_useful" }]);
  scriptGoalReview([() => ({})]);
  await night(ownerId, []);
  return ownerId;
};

const quietLook = async (userId: number) => {
  const ownerId = await ownerWithGoal(userId);
  await look(ownerId, "first", [
    picks(),
    otherTopic,
    readsNotes,
    brings("i found a plan for week one"),
  ]);
  return ownerId;
};

const checkedReminder = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  await keepNote(ownerId, "Call the dentist at 555 0100", "dentist-note");
  const { reminderCheckLeadMillis } = defaultBehaviorConfig;
  const dueAt = DateTime.makeUnsafe(Date.now() + 60 * 60 * 1000);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Schedules.pipe(
        Effect.flatMap((schedules) =>
          schedules.set({
            action: { _tag: "SendText", text: "Call the dentist" },
            setBy: "owner",
            dueAt,
            sourceEventId: crypto.randomUUID(),
          })
        )
      )
    )
  );
  vi.setSystemTime(DateTime.toEpochMillis(dueAt) - reminderCheckLeadMillis + 1);
  await fireDue(ownerId);
  await advanceUntil(async () => {
    const [check] = await rowsOf<{ result: string }>(
      ownerId,
      "SELECT result FROM reminder_checks"
    );
    expect(check?.result).toMatch(/^(?!checking)/u);
  });
  return ownerId;
};

export const startsClean = () => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
};

export const startsMorningClean = () => {
  startMorning();
  resetJobModel();
  resetLookModel();
};

export const runsAtRealTime: readonly ModelTaskRun[] = [
  { name: "a chat with a Compaction", runForOwner: compactedChat },
  {
    name: "a chat after a Turn with thinking and a removed input",
    runForOwner: chatAfterThinking,
  },
  {
    name: "a chat with a text beside the voice card",
    runForOwner: voiceCardWithText,
  },
  { name: "a Scheduled Task", runForOwner: scheduledTask },
  { name: "a Trigger Turn", runForOwner: firedTrigger },
  {
    name: "a Background Job with a Part and a Browser Task",
    runForOwner: jobWithPartAndBrowser,
  },
  {
    name: "a Background Job with text between its steps",
    runForOwner: jobWithTextBetweenSteps,
  },
  {
    name: "a Background Job that prepares a form",
    runForOwner: jobThatPreparesAForm,
  },
  { name: "a style signal", runForOwner: learnedStyle },
  { name: "a Billy Page", runForOwner: madePage },
  { name: "a call that Auto-review reads", runForOwner: reviewedCall },
  { name: "a photo", runForOwner: sentPhoto },
];

export const runsInFakeTime: readonly ModelTaskRun[] = [
  { name: "a Proactive Turn", runForOwner: proactiveBrief },
  { name: "a Night Review", runForOwner: nightReview },
  { name: "a Quiet Look", runForOwner: quietLook },
  { name: "a Reminder check", runForOwner: checkedReminder },
];
