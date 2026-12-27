import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bookingSiteUrl } from "../browser-trial/booking-site/booking-pages.ts";
import { BackgroundJobs } from "../src/background-job/background-jobs.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { messageBackgroundJobToolName } from "../src/background-job/message-background-job-tool-name.ts";
import { severalRunningJobsMessage } from "../src/background-job/message-background-job-tool.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { stopBackgroundJobToolName } from "../src/background-job/stop-background-job-tool-name.ts";
import { otherJobRepliedNote } from "../src/background-job/stop-background-job-tool.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { stoppedFormTextOf } from "../src/form-send/send-texts.ts";
import {
  fakeJobModel,
  jobTurnCalls,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  agentOf,
  bookingFacts,
  cardNumber,
  endQuietly,
  keepWorking,
  offerForm,
  receivedForms,
  rowsOf,
  sentTexts,
  shownCards,
  startFormJob,
  step,
  tap,
  turnOn,
  waitFor,
  waitForJobEnd,
  waitForText,
  write,
} from "./form-card-flow.ts";

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const goal = "Book a table for two";

const linkOfTime = { "18:00": 1, "19:00": 2, "20:00": 3 } as const;

interface Table {
  readonly time: keyof typeof linkOfTime;
  readonly people?: string;
}

const chooseTable = ({
  time,
  people = "2",
}: Table): readonly ScriptedJobStep[] => [
  step("choose_option", { element: 2, option: people }),
  step("click", { element: 3 }),
  step("click", { element: linkOfTime[time] }),
  step("prepare_form", { facts: bookingFacts(time, people), submit: 7 }),
];

const firstOffer: readonly ScriptedJobStep[] = [
  step(runBrowserTaskToolName, {
    goal,
    startUrl: `${bookingSiteUrl}/tables`,
    locale: "en-GB",
    form: {},
  }),
  ...chooseTable({ time: "19:00" }),
  offerForm(1),
  keepWorking,
];

const openTables = step("open_page", { url: `${bookingSiteUrl}/tables` });

const changedOffer = (
  form: number,
  table: Table
): readonly ScriptedJobStep[] => [
  step(runBrowserTaskToolName, {
    goal: "The table of the Owner with the change",
    locale: "en-GB",
    form: { changes: form - 1 },
  }),
  openTables,
  ...chooseTable(table),
  offerForm(form),
  keepWorking,
];

const later = (form: number) => changedOffer(form, { time: "20:00" });

const forThree = (form: number) =>
  changedOffer(form, { time: "20:00", people: "3" });

const startErrand = (
  telegramUserId: number,
  steps: readonly ScriptedJobStep[]
) => startFormJob(telegramUserId, steps, { goal });

const newWordsHeading = "New words of the Owner. The last ready form";

const formHeld = "A form was ready for the person";

const cardStates = async (ownerId: string) => {
  const cards = await rowsOf(
    ownerId,
    "SELECT state FROM pending_approvals ORDER BY created_at, position"
  );
  return cards.map(({ state }) => state);
};

const jobIdsOf = async (ownerId: string) => {
  const jobs = await rowsOf(
    ownerId,
    "SELECT job_id FROM background_jobs ORDER BY started_at"
  );
  return jobs.map(({ job_id }) => String(job_id));
};

const wordsOfJobs = (ownerId: string) =>
  rowsOf(
    ownerId,
    "SELECT job_id, text FROM background_job_steering ORDER BY rowid"
  );

interface WordsToJob {
  readonly text: string;
  readonly answer: string;
  readonly input?: {
    readonly jobId?: string;
    readonly withMessageBefore?: boolean;
  };
  readonly replyTo?: number;
}

const passWords = async (
  telegramUserId: number,
  { text, answer, input = {}, replyTo }: WordsToJob
) => {
  scriptModel([
    {
      callTool: messageBackgroundJobToolName,
      input: { withMessageBefore: false, ...input },
    },
    { say: answer },
  ]);
  await write(telegramUserId, text, replyTo);
  await waitForText(answer);
};

const lastChatPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const lastJobPrompt = () => JSON.stringify(jobTurnCalls().at(-1)?.prompt ?? []);

const twoErrands = async (telegramUserId: number) => {
  const ownerId = await startErrand(telegramUserId, firstOffer);
  const table = await cardNumber(1);
  scriptJobModel(firstOffer);
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I look for a doctor." },
  ]);
  await write(telegramUserId, `And for the doctor: ${goal}`);
  const doctor = await cardNumber(2);
  const [tableJob = "", doctorJob = ""] = await jobIdsOf(ownerId);
  return { ownerId, table, doctor, tableJob, doctorJob };
};

describe("A change in words before the tap", { timeout: 60_000 }, () => {
  it("withdraws the card and gives a new one in the same job after each change, and an old card sends nothing", async () => {
    const ownerId = await startErrand(9901, [
      ...firstOffer,
      ...later(2),
      ...forThree(3),
      endQuietly(3),
    ]);
    const first = await cardNumber(1);

    await passWords(9901, {
      text: "one hour later",
      answer: "I look at 20:00.",
    });
    const second = await cardNumber(2);
    expect(second.text).toContain("Time: 20:00");
    await tap(9901, first);

    await passWords(9901, { text: "three people", answer: "I ask for three." });
    const third = await cardNumber(3);
    expect(third.text).toContain("Time: 20:00");
    expect(third.text).toContain("People: 3");
    await tap(9901, first);
    await tap(9901, second);

    expect(await cardStates(ownerId)).toEqual([
      "withdrawn",
      "withdrawn",
      "pending",
    ]);
    expect(receivedForms()).toEqual([]);
    expect(await jobIdsOf(ownerId)).toHaveLength(1);

    await tap(9901, third);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
    expect(shownCards()).toHaveLength(3);
  });

  it("tells the job which words are new, so that it does not add the same hour twice", async () => {
    await startErrand(9902, [...firstOffer, ...later(2), ...forThree(3)]);
    await cardNumber(1);
    await passWords(9902, { text: "one hour later", answer: "I look." });
    await cardNumber(2);
    await passWords(9902, { text: "three people", answer: "I ask." });
    await cardNumber(3);
    const prompt = lastJobPrompt();
    const newWords = prompt.indexOf(newWordsHeading);
    expect(newWords).toBeGreaterThan(prompt.indexOf("one hour later"));
    expect(prompt.indexOf("three people")).toBeGreaterThan(newWords);
    expect(prompt).toContain("code withdrew its card");
    const lastTask = JSON.stringify(
      fakeJobModel.doGenerateCalls
        .map((call) => call.prompt)
        .findLast((messages) => JSON.stringify(messages).includes(formHeld))
    );
    expect(lastTask).toContain("Goal: three people");
    expect(lastTask).toContain("Time: 20:00; People: 2");
  });

  it("changes no errand when the words fit two of them, and takes the earlier words after the Owner says which one", async () => {
    const { ownerId, doctorJob } = await twoErrands(9903);

    await passWords(9903, {
      text: "one hour later",
      answer: "The table or the doctor?",
    });
    expect(lastChatPrompt()).toContain(severalRunningJobsMessage);
    expect(await cardStates(ownerId)).toEqual(["pending", "pending"]);
    expect(await wordsOfJobs(ownerId)).toEqual([]);

    scriptJobModel(later(2));
    await passWords(9903, {
      text: "the doctor",
      answer: "I look for a later visit.",
      input: { jobId: doctorJob, withMessageBefore: true },
    });
    await cardNumber(3);
    expect(await cardStates(ownerId)).toEqual([
      "pending",
      "withdrawn",
      "pending",
    ]);
    expect(await wordsOfJobs(ownerId)).toEqual([
      { job_id: doctorJob, text: "one hour later" },
      { job_id: doctorJob, text: "the doctor" },
    ]);
    expect(receivedForms()).toEqual([]);
  });

  it("gives a reply only to the errand of the card, also when the model names the other one", async () => {
    const { ownerId, table, tableJob, doctorJob } = await twoErrands(9904);

    await passWords(9904, {
      text: "one hour later",
      answer: "That was the other one.",
      input: { jobId: doctorJob },
      replyTo: table.messageId,
    });
    expect(lastChatPrompt()).toContain(
      `The reply is about: ${tableJob}. Nothing changed.`
    );
    expect(await cardStates(ownerId)).toEqual(["pending", "pending"]);

    scriptJobModel(later(2));
    await passWords(9904, {
      text: "one hour later",
      answer: "I look at 20:00.",
      replyTo: table.messageId,
    });
    await cardNumber(3);
    expect(await cardStates(ownerId)).toEqual([
      "withdrawn",
      "pending",
      "pending",
    ]);
    expect(await wordsOfJobs(ownerId)).toEqual([
      { job_id: tableJob, text: "one hour later" },
    ]);
  });

  it("ends only the errand of the card after a refusal in words", async () => {
    const { ownerId, table, doctorJob } = await twoErrands(9905);
    const refuse = async (
      answer: string,
      input: { readonly jobId?: string }
    ) => {
      scriptModel([
        { callTool: stopBackgroundJobToolName, input },
        { say: answer },
      ]);
      await write(9905, "no, leave it", table.messageId);
      await waitForText(answer);
    };

    await refuse("Which one?", { jobId: doctorJob });
    expect(lastChatPrompt()).toContain(otherJobRepliedNote);
    expect(await cardStates(ownerId)).toEqual(["pending", "pending"]);

    await refuse("Okay, no table.", {});
    expect(
      await rowsOf(
        ownerId,
        "SELECT status FROM background_jobs ORDER BY started_at"
      )
    ).toEqual([{ status: "stopped" }, { status: "running" }]);
    expect(await cardStates(ownerId)).toEqual(["withdrawn", "pending"]);
    await tap(9905, table);
    expect(sentTexts().at(-1)).toBe("Okay, no table.");
    expect(receivedForms()).toEqual([]);
  });

  it("gives one send or one withdrawn card when the tap and the words come together", async () => {
    const { promise: held, resolve: release } =
      Promise.withResolvers<undefined>();
    const ownerId = await startErrand(9906, [
      ...firstOffer,
      { waitsFor: held },
      endQuietly(1),
      ...later(2),
    ]);
    const card = await cardNumber(1);
    scriptModel([
      {
        callTool: messageBackgroundJobToolName,
        input: { withMessageBefore: false },
      },
      { say: "I pass it on." },
    ]);
    await Promise.all([tap(9906, card), write(9906, "one hour later")]);
    await waitForText("I pass it on.");
    const [state] = await waitFor(async () => {
      const states = await cardStates(ownerId);
      expect(["withdrawn", "executed"]).toContain(states[0]);
      return states;
    });
    release(undefined);
    await waitFor(async () => {
      const [job] = await rowsOf(ownerId, "SELECT status FROM background_jobs");
      expect(job?.["status"] === "done" || shownCards().length === 2).toBe(
        true
      );
    });
    expect(receivedForms()).toHaveLength(state === "executed" ? 1 : 0);
  });

  it("does not end the errand when the words come while its last step runs", async () => {
    const { promise: held, resolve: release } =
      Promise.withResolvers<undefined>();
    const ownerId = await startErrand(9907, [
      ...firstOffer.slice(0, -2),
      { waitsFor: held },
      endQuietly(1),
      ...later(2),
    ]);
    await waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT form_number FROM background_job_forms")
      ).toHaveLength(1)
    );
    await passWords(9907, {
      text: "one hour later",
      answer: "I look at 20:00.",
    });
    release(undefined);
    const card = await cardNumber(1);
    expect(card.text).toContain("Time: 20:00");
    expect(await cardStates(ownerId)).toEqual(["pending"]);
    expect(lastJobPrompt()).toContain("one hour later");
  });

  it("shows no card of a step in which new words came", async () => {
    const { promise: held, resolve: release } =
      Promise.withResolvers<undefined>();
    const ownerId = await startErrand(9912, [
      ...firstOffer.slice(0, -1),
      { waitsFor: held },
      keepWorking,
      ...later(2),
    ]);
    await waitFor(async () =>
      expect(await cardStates(ownerId)).toEqual(["draft"])
    );
    await passWords(9912, {
      text: "one hour later",
      answer: "I look at 20:00.",
    });
    release(undefined);
    const card = await cardNumber(1);
    expect(card.text).toContain("Time: 20:00");
    expect(await cardStates(ownerId)).toEqual(["pending"]);
  });

  it("says on a new card that an earlier form is not confirmed", async () => {
    const ownerId = await startErrand(9908, [
      ...firstOffer,
      step(runBrowserTaskToolName, {
        goal,
        locale: "en-GB",
        form: { changes: 1 },
      }),
      ...chooseTable({ time: "20:00" }),
      offerForm(2),
      keepWorking,
      endQuietly(2),
    ]);
    const first = await cardNumber(1);
    turnOn("connection_drops");
    await tap(9908, first);
    await waitForText("I sent it one time");
    const second = await cardNumber(2);
    expect(
      await rowsOf(
        ownerId,
        "SELECT form_number, send_outcome FROM background_job_forms"
      )
    ).toEqual([
      { form_number: 1, send_outcome: "unconfirmed" },
      { form_number: 2, send_outcome: null },
    ]);
    expect(second.text).toContain(
      "I already sent a form to booking.test, and it is not confirmed. A tap now can make a second one."
    );
  });

  it("reads words that come during a tapped send after it, and leaves no card for the old plan", async () => {
    const ownerId = await startErrand(9913, [...firstOffer, ...later(3)]);
    const first = await cardNumber(1);
    turnOn("terms_change");
    fakeOwnerBrowser.loseOpenPages();
    const site = fakeOwnerBrowser.holdNextStart();
    await tap(9913, first);
    await waitFor(() => expect(site.hasArrived()).toBe(true));
    scriptModel([
      {
        callTool: messageBackgroundJobToolName,
        input: { withMessageBefore: false },
      },
      { say: "I look at 20:00." },
    ]);
    await write(9913, "one hour later");
    expect(await wordsOfJobs(ownerId)).toEqual([]);
    site.release();
    await waitForText("I look at 20:00.");
    const last = await cardNumber(3);
    expect(last.text).toContain("Time: 20:00");
    expect(await cardStates(ownerId)).toEqual([
      "failed",
      "withdrawn",
      "pending",
    ]);
    expect(receivedForms()).toEqual([]);
  });

  it("keeps a change that no form holds yet when the next change comes", async () => {
    const { promise: held, resolve: release } =
      Promise.withResolvers<undefined>();
    await startErrand(9914, [
      ...firstOffer,
      { waitsFor: held },
      keepWorking,
      ...forThree(2),
    ]);
    await cardNumber(1);
    await passWords(9914, { text: "one hour later", answer: "I look." });
    await waitFor(() => expect(lastJobPrompt()).toContain("one hour later"));
    await passWords(9914, { text: "three people", answer: "I ask." });
    release(undefined);
    await cardNumber(2);
    const prompt = lastJobPrompt();
    expect(prompt.indexOf("one hour later")).toBeGreaterThan(
      prompt.indexOf(newWordsHeading)
    );
    expect(
      JSON.stringify(fakeJobModel.doGenerateCalls.map((call) => call.prompt))
    ).toContain(String.raw`Goal: one hour later\nthree people`);
  });

  it("takes a second look without the number of the form as a change of the last form", async () => {
    const ownerId = await startErrand(9915, [
      ...firstOffer,
      step(runBrowserTaskToolName, {
        goal: "Reserve the table at eight in the evening",
        locale: "en-GB",
        form: {},
      }),
      openTables,
      ...chooseTable({ time: "20:00" }),
      offerForm(2),
      keepWorking,
    ]);
    await cardNumber(1);
    await passWords(9915, { text: "one hour later", answer: "I look." });
    const second = await cardNumber(2);
    expect(second.text).toContain("Time: 20:00");
    expect(await cardStates(ownerId)).toEqual(["withdrawn", "pending"]);
    expect(
      JSON.stringify(fakeJobModel.doGenerateCalls.map((call) => call.prompt))
    ).toContain("Goal: one hour later");
  });

  it("does not end the errand with a text about the old form while no form holds the new words", async () => {
    const oldPlan = "It is the table for two. Tap the card above.";
    const ownerId = await startErrand(9916, [
      ...firstOffer,
      step(finishJobToolName, { result: oldPlan }),
      ...forThree(2),
    ]);
    await cardNumber(1);
    await passWords(9916, { text: "three people", answer: "I ask." });
    const second = await cardNumber(2);
    expect(second.text).toContain("People: 3");
    expect(await cardStates(ownerId)).toEqual(["withdrawn", "pending"]);
    expect(sentTexts()).not.toContain(oldPlan);
    expect(lastJobPrompt()).toContain("no form holds them yet");
  });

  it("ends the errand with a text after the job was asked one time", async () => {
    const nothingFits = "No table for three is free tomorrow.";
    const ownerId = await startErrand(9917, [
      ...firstOffer,
      step(finishJobToolName, { result: nothingFits }),
      step(finishJobToolName, { result: nothingFits }),
    ]);
    await cardNumber(1);
    await passWords(9917, { text: "three people", answer: "I ask." });
    await waitForText(nothingFits);
    await waitForJobEnd(ownerId);
    expect(shownCards()).toHaveLength(1);
  });

  it("offers the same form again when the words change nothing in it, and says that nothing was sent after a refusal", async () => {
    const ownerId = await startErrand(9909, [
      ...firstOffer,
      offerForm(1),
      keepWorking,
      endQuietly(1),
      endQuietly(1),
    ]);
    await cardNumber(1);
    await passWords(9909, { text: "is it near?", answer: "I ask the job." });
    await cardNumber(2);
    expect(await cardStates(ownerId)).toEqual(["withdrawn", "pending"]);
    await passWords(9909, {
      text: "no, not that",
      answer: "Okay, I leave it.",
    });
    await waitForJobEnd(ownerId);
    await waitForText(stoppedFormTextOf("booking.test"));
    expect(await cardStates(ownerId)).toEqual(["withdrawn", "withdrawn"]);
    expect(receivedForms()).toEqual([]);
  });

  it("does not take a change for a refusal in silence: the job is asked one time and then prepares the form", async () => {
    const ownerId = await startErrand(9918, [
      ...firstOffer,
      endQuietly(1),
      ...later(2),
    ]);
    await cardNumber(1);
    await passWords(9918, { text: "one hour later", answer: "I look." });
    const second = await cardNumber(2);
    expect(second.text).toContain("Time: 20:00");
    expect(await cardStates(ownerId)).toEqual(["withdrawn", "pending"]);
  });

  it("starts at the page of the last form, also when the model gives another page of the site", async () => {
    await startFormJob(
      9919,
      [
        ...firstOffer,
        step(runBrowserTaskToolName, {
          goal: "One hour later",
          startUrl: bookingSiteUrl,
          locale: "en-GB",
          form: { changes: 1 },
        }),
        ...chooseTable({ time: "20:00" }),
        offerForm(2),
        keepWorking,
      ],
      { goal: `${goal} at ${bookingSiteUrl}` }
    );
    await cardNumber(1);
    fakeOwnerBrowser.loseOpenPages();
    await passWords(9919, { text: "one hour later", answer: "I look." });
    const second = await cardNumber(2);
    expect(second.text).toContain("Time: 20:00");
  });

  it("keeps the new words of a message that joins the same Turn", async () => {
    const ownerId = await startErrand(9910, firstOffer);
    await cardNumber(1);
    const [jobId = ""] = await jobIdsOf(ownerId);
    const outcomes = await runInDurableObject(
      await agentOf(ownerId),
      (instance) =>
        instance.runtime.runPromise(
          BackgroundJobs.use(({ steering }) =>
            Effect.all([
              steering.steer(jobId, [{ eventId: "a", text: "later" }]),
              steering.steer(jobId, [{ eventId: "a", text: "later" }]),
              steering.steer(jobId, [
                { eventId: "a", text: "later" },
                { eventId: "b", text: "three people" },
              ]),
            ])
          )
        )
    );
    expect(outcomes).toEqual(["Steered", "AlreadySteered", "Steered"]);
    expect(await wordsOfJobs(ownerId)).toEqual([
      { job_id: jobId, text: "later" },
      { job_id: jobId, text: "three people" },
    ]);
  });

  it("shows on the old card that it is withdrawn", async () => {
    await startErrand(9911, [...firstOffer, ...later(2)]);
    const first = await cardNumber(1);
    await passWords(9911, { text: "one hour later", answer: "I look." });
    await cardNumber(2);
    const edit = fakeTelegram.edits.at(-1);
    expect(edit?.body).toMatchObject({ message_id: first.messageId });
    expect(edit?.body.reply_markup?.inline_keyboard ?? []).toEqual([]);
  });
});
