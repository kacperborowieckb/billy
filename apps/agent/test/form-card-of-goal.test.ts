import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { offeredDates } from "../browser-trial/booking-site/booking-offer.ts";
import { bookingSiteUrl } from "../browser-trial/booking-site/booking-pages.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { messageBackgroundJobToolName } from "../src/background-job/message-background-job-tool-name.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { formCardsText } from "../src/form-send/send-texts.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import { fakeJobModel, holdJobModel, resetJobModel } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { resetLookModel } from "./fake-look-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { scriptModel } from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import {
  agentOf,
  endQuietly,
  keepDetails,
  keepWorking,
  offerForm,
  ownerDetails,
  prepareBooking,
  receivedForms,
  sentTexts,
  shownCards,
  step,
  tap,
  write,
} from "./form-card-flow.ts";
import {
  drafts,
  jobsEnd,
  jobsOf,
  startsJob,
  statusesOf,
} from "./goal-job-flow.ts";
import { ownerWithGoal } from "./goal-looks.ts";
import { startMorning } from "./nights-and-briefs.ts";
import { pauses, resumes } from "./own-work-flow.ts";

useFakeClock();

beforeEach(() => {
  startMorning();
  resetLookModel();
  resetJobModel();
  fakeOwnerBrowser.reset();
});

afterEach(() => {
  resetJobModel();
});

const goal = `book a table for two at ${bookingSiteUrl}`;

const prepareOnFirstDay = () => prepareBooking("19:00", offeredDates()[0]);

const offered = () => [...prepareOnFirstDay(), offerForm(1), keepWorking];

const nextCard = async (count: number) => {
  await advanceUntil(() => expect(shownCards()).toHaveLength(count));
  const card = shownCards().at(-1);
  if (card === undefined) {
    throw new Error("No Form Card was sent");
  }
  return card;
};

const textComes = (part: string) =>
  advanceUntil(() => expect(sentTexts().join("\n")).toContain(part));

const startsFromGoal = async (
  telegramUserId: number,
  steps: readonly ScriptedJobStep[],
  {
    words = goal,
    ...options
  }: Parameters<typeof startsJob>[2] & { readonly words?: string } = {}
) => {
  const ownerId = await ownerWithGoal(telegramUserId, words);
  await keepDetails(ownerId, ownerDetails);
  const cardsBefore = shownCards().length;
  await startsJob(ownerId, steps, options);
  return { ownerId, cardsBefore };
};

const passesWords = async (telegramUserId: number, text: string) => {
  scriptModel([
    {
      callTool: messageBackgroundJobToolName,
      input: { withMessageBefore: false },
    },
    { say: "I look." },
  ]);
  await write(telegramUserId, text);
  await textComes("I look.");
};

const promptsOfJob = () =>
  JSON.stringify(fakeJobModel.doGenerateCalls.map(({ prompt }) => prompt));

describe("A Form Card of a goal", { timeout: 60_000 }, () => {
  it("says for which goal it is, and sends one form after one tap", async () => {
    const { ownerId, cardsBefore } = await startsFromGoal(1_262_001, [
      ...offered(),
      endQuietly(1),
    ]);
    const card = await nextCard(cardsBefore + 1);
    expect(sentTexts().join("\n")).toContain(
      `For your goal "${goal}": ${formCardsText}`
    );
    expect(receivedForms()).toEqual([]);

    await tap(1_262_001, card);
    await textComes("confirmed it");
    await jobsEnd(ownerId);
    expect(await statusesOf(ownerId)).toEqual(["done"]);
    expect(receivedForms()).toHaveLength(1);
  });

  it("does not end before the tap, also when the model has an answer", async () => {
    const { ownerId, cardsBefore } = await startsFromGoal(1_262_002, [
      ...offered().slice(0, -1),
      drafts("the table is ready"),
      keepWorking,
    ]);
    await nextCard(cardsBefore + 1);
    expect(await statusesOf(ownerId)).toEqual(["running"]);
    expect(await rowsOf(ownerId, "SELECT text FROM goal_helps")).toEqual([]);
  });

  it("takes new words of the Owner in the end of the job, and then answers at once", async () => {
    const answer = "Nothing later is free on this day.";
    const { ownerId, cardsBefore } = await startsFromGoal(1_262_003, [
      ...offered(),
      step(finishJobToolName, { result: answer }),
      step(finishJobToolName, { result: answer }),
    ]);
    await nextCard(cardsBefore + 1);
    await passesWords(1_262_003, "one hour later");
    await textComes(answer);
    await jobsEnd(ownerId);
    expect(promptsOfJob()).toContain("no form holds them yet");
    expect(receivedForms()).toEqual([]);
  });

  it("sends no private word of the goal to the browser as the goal of a change", async () => {
    const { cardsBefore } = await startsFromGoal(
      1_262_004,
      [
        ...offered(),
        step(runBrowserTaskToolName, {
          goal: "one hour later",
          locale: "en-GB",
          form: { changes: 1 },
        }),
      ],
      { privateWords: ["Zenobia"], words: `${goal} for Zenobia` }
    );
    await nextCard(cardsBefore + 1);
    await passesWords(1_262_004, "one hour later, Zenobia comes too");
    await advanceUntil(() =>
      expect(promptsOfJob()).toContain(String.raw`Goal: one hour later\nA form`)
    );
    expect(promptsOfJob()).not.toContain("Goal: one hour later, Zenobia");
  });

  it("waits in the Pause of own work and comes after the resume", async () => {
    const { promise: held, resolve: release } =
      Promise.withResolvers<undefined>();
    const { ownerId, cardsBefore } = await startsFromGoal(1_262_005, [
      ...offered().slice(0, -1),
      { waitsFor: held },
      keepWorking,
    ]);
    await advanceUntil(async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT state FROM pending_approvals WHERE state = 'draft'"
        )
      ).toHaveLength(1)
    );
    await pauses(1_262_005);
    const inThePause = shownCards().length;
    release(undefined);
    await advanceUntil(async () =>
      expect(
        await rowsOf(ownerId, "SELECT kind FROM background_job_messages")
      ).toEqual([{ kind: "cards" }])
    );
    expect(shownCards()).toHaveLength(inThePause);
    expect(cardsBefore).toBeLessThanOrEqual(inThePause);

    await resumes(1_262_005);
    await textComes(formCardsText);
    expect(receivedForms()).toEqual([]);
  });

  it("tells the Owner when the job fails after they answered its card", async () => {
    const { ownerId, cardsBefore } = await startsFromGoal(1_262_006, offered());
    await nextCard(cardsBefore + 1);
    const release = holdJobModel();
    await passesWords(1_262_006, "one hour later");
    const [job] = await jobsOf(ownerId);
    const agent = await agentOf(ownerId);
    using jobs = await agent.backgroundJobs();
    await jobs.failBackgroundJob(job?.job_id ?? "");
    release();
    await textComes("I could not finish the work that I started for your goal");
    expect(await statusesOf(ownerId)).toEqual(["failed"]);
  });
});
