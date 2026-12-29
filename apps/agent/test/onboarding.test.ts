import { env } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { telegramIdentity } from "../src/channels/telegram/telegram-identity.ts";
import type { AddInviteResponse } from "../src/edge/operator-contract.ts";
import {
  firstLookFailureText,
  firstLookPromise,
} from "../src/first-look/first-look-text.ts";
import { goalPlanToolName } from "../src/goal-plan/goal-plan-tool-name.ts";
import { Journal } from "../src/journal/journal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { endOnboardingToolName } from "../src/onboarding/end-onboarding-tool.ts";
import { onboardingQuestion } from "../src/onboarding/onboarding-question.ts";
import { voiceCard } from "../src/onboarding/voice-card.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import {
  failModel,
  fakeMcpServer,
  fakeModel,
  fakeOperatorClients,
  fakeTelegram,
  instructionsAndContextOf,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import {
  connect,
  endedLooksOf,
  inAgent,
  makeTheLookDue,
  rowsOf,
} from "./first-look-steps.ts";
import { agentOf, journalOf, newTelegramUserId } from "./mcp-oauth-flow.ts";
import { brief } from "./nights-and-briefs.ts";
import {
  addOwner,
  pressUpdate,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const manyTurns = { timeout: 60_000 };

const dayDump =
  "i want to run a marathon, gym 3x a week, and call mum about her visit";

const startGoal = {
  tool: goalPlanToolName,
  input: {
    op: "start",
    goal: "run a marathon",
    why: "It is good for you.",
    doneWhen: "You ran one.",
    nextStep: "Pick a race.",
    billyCan: "Remind you.",
  },
};

const setUpTimedThings = [
  {
    tool: changeRoutineToolName,
    input: {
      op: "set_up",
      values: {
        name: "Gym",
        checkInTime: "18:00",
        rhythm: { weekdays: ["Monday", "Wednesday", "Friday"] },
      },
    },
  },
  {
    tool: schedulesToolName,
    input: {
      op: "set",
      action: { _tag: "SendText", text: "Call mum" },
      localDueTime: "2099-01-02T09:00",
    },
  },
];

const endCall = { callTool: endOnboardingToolName, input: {} };

const setUpReply =
  'marathon saved, gym mon wed fri at 18:00, i remind you to "Call mum" on 2099-01-02 at 09:00. it\'s 11:00 for you, i stay quiet 22 to 8, summary at 8. tell me if any of it is off';

const answered: readonly ScriptedModelStep[] = [
  { callTools: [startGoal, ...setUpTimedThings] },
  endCall,
  { say: setUpReply },
];

const connectTextOf = (name: string) => `Connect ${name}\n${firstLookPromise}`;

const googleClient = {
  issuer: "https://accounts.google.com",
  client_id: "operator-client-77aa",
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const cardCount = () =>
  sentTexts().filter((text) => text === voiceCard.cardText).length;

const lastInstructions = () =>
  instructionsAndContextOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const settled = async (ownerId: string) => {
  await advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );
};

interface NewOwner {
  readonly userId: number;
  readonly ownerId: string;
}

const tapLetsGo = async (timeZone?: string): Promise<NewOwner> => {
  const userId = newTelegramUserId();
  const response = await sendToEdge(
    new Request("https://agent.test/operator/invites", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.OPERATOR_TOKEN}` },
      body: JSON.stringify({ friendLabel: "Robin", inviterName: "Alex" }),
    })
  );
  const { link } = await response.json<AddInviteResponse>();
  const code = new URL(link).searchParams.get("start") ?? "";
  await telegramWebhook(
    pressUpdate({ fromUserId: userId, data: `join:${code}`, messageId: 9001 })
  );
  await advanceUntil(() => expect(fakeTelegram.sent).toHaveLength(1));
  const owner = await env.DIRECTORY.prepare(
    "SELECT owner_id FROM channel_identities WHERE channel_identity = ?"
  )
    .bind(telegramIdentity(userId))
    .first<{ owner_id: string }>();
  const ownerId = owner?.owner_id ?? "";
  if (timeZone !== undefined) {
    const agent = await agentOf(ownerId);
    using timeZones = await agent.timeZones();
    await timeZones.guess(timeZone);
  }
  await settled(ownerId);
  return { userId, ownerId };
};

const ownerSays = async (
  { userId, ownerId }: NewOwner,
  text: string,
  steps: readonly ScriptedModelStep[]
) => {
  const sent = fakeTelegram.sent.length;
  scriptModel(steps);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text, messageId: 7000 + sent })
  );
  await advanceUntil(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sent)
  );
  await settled(ownerId);
  await passTime(2000);
};

const setUpOwner = async () => {
  const owner = await tapLetsGo("Europe/Warsaw");
  await ownerSays(owner, dayDump, answered);
  return owner;
};

const setUpRowsOf = async (ownerId: string) => ({
  goals: await rowsOf(ownerId, "SELECT goal, state FROM goal_plans"),
  routines: await rowsOf(ownerId, "SELECT name, state FROM routines"),
  reminders: await rowsOf(
    ownerId,
    "SELECT text, state FROM schedules WHERE action = 'send_text'"
  ),
  approvals: await rowsOf(ownerId, "SELECT state FROM pending_approvals"),
});

const kindsOf = async (ownerId: string, kinds: readonly string[]) => {
  const records = await journalOf(ownerId);
  return records.map(({ _tag }) => _tag).filter((tag) => kinds.includes(tag));
};

const onboardingRecordsOf = (ownerId: string) =>
  kindsOf(ownerId, ["OnboardingQuestionAsked", "OnboardingEnded"]);

const lookEnded = (ownerId: string) =>
  advanceUntil(async () => expect(await endedLooksOf(ownerId)).toHaveLength(1));

const search = {
  callTool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "search",
    arguments: { query: "pages" },
  },
};

const report = "Your Trip plan says Lisbon in May.";

useFakeClock();

beforeEach(() => {
  resetFakes();
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = new Request(input, init);
    return request.url.endsWith("/getMe")
      ? Promise.resolve(
          Response.json({ ok: true, result: { username: "billy_test_bot" } })
        )
      : fakeTelegram.fetch(request);
  });
});

describe("the tap on Let's go", manyTurns, () => {
  it("gives only the open question, with no model call", async () => {
    const { ownerId } = await tapLetsGo("Europe/Warsaw");
    await passTime(3000);

    expect(sentTexts()).toEqual([onboardingQuestion]);
    expect(fakeModel.doGenerateCalls).toEqual([]);
    expect(await onboardingRecordsOf(ownerId)).toEqual([
      "OnboardingQuestionAsked",
    ]);
  });
});

describe("the answer to the open question", manyTurns, () => {
  it("sets up a goal, a Routine, and a Reminder with no tap, then sends the reply and the Connect buttons", async () => {
    fakeOperatorClients.secret = JSON.stringify({
      google_calendar: googleClient,
      gmail: googleClient,
    });
    const owner = await tapLetsGo("Europe/Warsaw");

    await ownerSays(owner, dayDump, answered);

    expect(await setUpRowsOf(owner.ownerId)).toEqual({
      goals: [{ goal: "run a marathon", state: "active" }],
      routines: [{ name: "Gym", state: "active" }],
      reminders: [{ text: "Call mum", state: "active" }],
      approvals: [],
    });
    expect(sentTexts()).toEqual([
      onboardingQuestion,
      setUpReply,
      connectTextOf("Google Calendar"),
      expect.stringMatching(/^Before you connect Gmail: /u),
      connectTextOf("Gmail"),
      connectTextOf("Notion"),
    ]);
    expect(fakeMcpServer.calls).toEqual([]);
    expect(await onboardingRecordsOf(owner.ownerId)).toEqual([
      "OnboardingQuestionAsked",
      "OnboardingEnded",
    ]);
  });

  it("tells the model the local time, the Quiet Hours, and the Brief time that code assumed", async () => {
    await setUpOwner();

    expect(lastInstructions()).toMatch(
      /it is 1[12]:\d{2} for them now, you stay quiet from 22:00 to 08:00, and a short morning summary comes at \d{2}:\d{2}/u
    );
  });

  it("gives no button for a service that the Instance has not set up", async () => {
    await setUpOwner();

    expect(sentTexts().slice(2)).toEqual([connectTextOf("Notion")]);
  });

  it("asks for the city when no zone is known, and still ends with the next message", async () => {
    const owner = await tapLetsGo();
    await ownerSays(owner, dayDump, [
      { callTools: [startGoal] },
      { say: "saved the marathon, which city are you in?" },
    ]);
    expect(lastInstructions()).toContain("one short question for their city");

    await ownerSays(owner, "Warsaw", [
      {
        callTool: settingsToolName,
        input: { op: "time_zone", timeZone: "Europe/Warsaw" },
      },
      { callTools: setUpTimedThings },
      endCall,
      { say: `Europe/Warsaw it is. ${setUpReply}` },
    ]);

    expect(await setUpRowsOf(owner.ownerId)).toMatchObject({
      goals: [{ goal: "run a marathon", state: "active" }],
      approvals: [],
    });
    expect(sentTexts()).toEqual([
      onboardingQuestion,
      "saved the marathon, which city are you in?",
      `Europe/Warsaw it is. ${setUpReply}`,
      connectTextOf("Notion"),
    ]);
  });
});

describe("a first message that is a task", manyTurns, () => {
  const keepIt = {
    callTool: notesToolName,
    input: { op: "add", text: "The gate code is 4711" },
  };

  it("is done first, and the question is asked one more time and then never again", async () => {
    const owner = await tapLetsGo("Europe/Warsaw");
    await ownerSays(owner, "keep this: the gate code is 4711", [
      keepIt,
      { say: "kept. and what else should i take off your plate?" },
    ]);
    expect(lastInstructions()).toContain(
      "end the same reply with the opening question one more time"
    );
    expect(sentTexts()).toHaveLength(2);

    await ownerSays(owner, "what is the gate code?", [{ say: "4711" }]);
    expect(lastInstructions()).toContain("never ask it again");
    expect(sentTexts().slice(2)).toEqual(["4711", connectTextOf("Notion")]);

    await ownerSays(owner, "thanks", [{ say: "any time" }]);
    expect(lastInstructions()).not.toContain("Onboarding: this is");
    expect(await onboardingRecordsOf(owner.ownerId)).toEqual([
      "OnboardingQuestionAsked",
      "OnboardingQuestionAsked",
      "OnboardingEnded",
    ]);
  });

  it("is not needed for a skip, which ends the questions and still gives the buttons and the voice card", async () => {
    const owner = await tapLetsGo("Europe/Warsaw");
    await ownerSays(owner, "skip", [endCall, { say: "sure, defaults it is" }]);
    await ownerSays(owner, "hi", [{ say: "hey" }]);

    expect(lastInstructions()).not.toContain("Onboarding: this is");
    expect(sentTexts()).toEqual([
      onboardingQuestion,
      "sure, defaults it is",
      connectTextOf("Notion"),
      "hey",
      voiceCard.cardText,
    ]);
  });
});

describe("the voice card", manyTurns, () => {
  it("comes one time, after the reply to the next message, when nothing is connected", async () => {
    const owner = await setUpOwner();
    expect(cardCount()).toBe(0);

    await ownerSays(owner, "nice", [{ say: "right?" }]);
    expect(sentTexts().slice(-2)).toEqual(["right?", voiceCard.cardText]);

    await ownerSays(owner, "bye", [{ say: "later" }]);
    expect(cardCount()).toBe(1);
  });

  it("waits for the first look when a service was connected", async () => {
    const owner = await setUpOwner();
    await connect(owner.ownerId, testMcpCatalogId);
    await ownerSays(owner, "connected it", [{ say: "looking" }]);
    expect(cardCount()).toBe(0);
    scriptModel([search, { say: report }]);

    await makeTheLookDue(owner.ownerId);
    await lookEnded(owner.ownerId);
    await settled(owner.ownerId);

    expect(sentTexts().slice(-2)).toEqual([report, voiceCard.cardText]);
    await ownerSays(owner, "ok", [{ say: "good" }]);
    expect(cardCount()).toBe(1);
  });

  it("sets the voice with a tap", async () => {
    const owner = await setUpOwner();
    await ownerSays(owner, "nice", [{ say: "right?" }]);
    const witty = fakeTelegram.sent
      .at(-1)
      ?.body.reply_markup?.inline_keyboard.flat()
      .find(({ text }) => text === "Witty");
    scriptModel([{ say: "ok" }]);

    await telegramWebhook(
      pressUpdate({
        fromUserId: owner.userId,
        data: witty?.callback_data ?? "",
        messageId: 9000 + fakeTelegram.sent.length,
      })
    );

    await advanceUntil(async () =>
      expect(
        await rowsOf(
          owner.ownerId,
          "SELECT value FROM owner_preferences WHERE key = 'identity_preset'"
        )
      ).toEqual([{ value: '"witty"' }])
    );
  });

  it.each([
    {
      outcome: "failed",
      arrange: () => Promise.resolve(failModel(3)),
      lastTexts: [firstLookFailureText(["Test server"]), voiceCard.cardText],
    },
    {
      outcome: "cost_limit",
      arrange: async (ownerId: string) => {
        const agent = await agentOf(ownerId);
        await agent.setCostLimit("daily", 0);
      },
      lastTexts: [
        expect.stringContaining("I did not take a first look"),
        voiceCard.cardText,
      ],
    },
    {
      outcome: "no_service_left",
      arrange: async (ownerId: string) => {
        const agent = await agentOf(ownerId);
        await agent.receiveMcpConnectionState(
          testMcpCatalogId,
          "needs_sign_in"
        );
      },
      lastTexts: [voiceCard.cardText],
    },
  ])(
    "comes one time after a first look that ended with $outcome",
    async ({ outcome, arrange, lastTexts }) => {
      const { ownerId } = await setUpOwner();
      await connect(ownerId, testMcpCatalogId);
      await arrange(ownerId);

      await makeTheLookDue(ownerId);
      await lookEnded(ownerId);
      await settled(ownerId);

      expect(await endedLooksOf(ownerId)).toMatchObject([{ outcome }]);
      expect(sentTexts().slice(-lastTexts.length)).toEqual(lastTexts);
      expect(cardCount()).toBe(1);
    }
  );

  it("comes with the next reply when Telegram refused the first look and the card", async () => {
    const owner = await setUpOwner();
    await connect(owner.ownerId, testMcpCatalogId);
    scriptModel([search, { say: report }]);
    fakeTelegram.answerWith("refuse");
    await makeTheLookDue(owner.ownerId);
    await lookEnded(owner.ownerId);
    await settled(owner.ownerId);
    fakeTelegram.answerWith("confirm");
    expect(await endedLooksOf(owner.ownerId)).toMatchObject([
      { outcome: "not_delivered" },
    ]);

    await ownerSays(owner, "hello?", [{ say: "here" }]);

    expect(sentTexts().slice(-2)).toEqual(["here", voiceCard.cardText]);
  });
});

const existingOwner = async () => {
  const userId = newTelegramUserId();
  const owner = { userId, ownerId: await addOwner(userId) };
  await ownerSays(owner, "I live in Warsaw", [
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
    { say: "Europe/Warsaw it is" },
  ]);
  return owner;
};

describe("an Owner from before the new first chat", manyTurns, () => {
  it("gets no question, no button, and no voice card, also after a first look", async () => {
    const owner = await existingOwner();
    await inAgent(
      owner.ownerId,
      Journal.pipe(
        Effect.flatMap((journal) =>
          journal.append({
            _tag: "OnboardingTopicEnded",
            eventId: "event-old",
            topic: "rhythm",
            outcome: "answered",
          })
        )
      )
    );
    await ownerSays(owner, "hi", [{ say: "hey" }]);
    expect(lastInstructions()).not.toContain("Onboarding: this is");
    await connect(owner.ownerId, testMcpCatalogId);
    scriptModel([search, { say: report }]);
    await makeTheLookDue(owner.ownerId);
    await lookEnded(owner.ownerId);
    await settled(owner.ownerId);
    await ownerSays(owner, "thanks", [{ say: "sure" }]);

    expect(sentTexts()).toEqual([
      "Europe/Warsaw it is",
      "hey",
      "Connected Test server",
      report,
      "sure",
    ]);
    expect(await onboardingRecordsOf(owner.ownerId)).toEqual([]);
  });
});

describe("the Brief of a new Owner", manyTurns, () => {
  it("has no setup question while the onboarding is open", async () => {
    const { ownerId } = await tapLetsGo("Europe/Warsaw");

    const prompt = await brief(ownerId);

    expect(prompt).not.toContain("Onboarding: this is");
    expect(prompt).not.toContain(endOnboardingToolName);
    expect(sentTexts()).toEqual([onboardingQuestion, "Good morning."]);
  });
});
