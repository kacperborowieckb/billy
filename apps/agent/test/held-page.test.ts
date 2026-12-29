import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bookingSiteUrl } from "../browser-trial/booking-site/booking-pages.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { messageBackgroundJobToolName } from "../src/background-job/message-background-job-tool-name.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { stopBackgroundJobToolName } from "../src/background-job/stop-background-job-tool-name.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { ownerComputerStepName } from "../src/browser/owner-computer-forget-step.ts";
import { ForgetSteps } from "../src/forget/forget-steps.ts";
import {
  fakeJobLimits,
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { resetFakes, scriptModel } from "./fakes.ts";
import {
  agentOf,
  bookingCard,
  bookingCardFacts,
  bookingFacts,
  cardNumber,
  endQuietly,
  keepWorking,
  offerForm,
  prepareBooking,
  receivedForms,
  rowsOf,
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

const offered = [...prepareBooking(), offerForm(1), keepWorking];

const lookUp: readonly ScriptedJobStep[] = [
  step(runBrowserTaskToolName, {
    goal: "Look at the opening page",
    startUrl: bookingSiteUrl,
    locale: "en-GB",
  }),
  step("finish", { result: "not_found", quotes: [] }),
  step(finishJobToolName, { result: "I looked." }),
];

const modelCalls = () => fakeJobModel.doGenerateCalls.length;

const machineCosts = (ownerId: string) =>
  rowsOf(
    ownerId,
    "SELECT event_id, cost_usd FROM model_usage WHERE task = 'browser_task' ORDER BY sequence"
  );

const oneOpenPage = () =>
  expect(fakeOwnerBrowser).toMatchObject({ starts: 1, running: 1 });

const noMachineRuns = () =>
  waitFor(() => expect(fakeOwnerBrowser.running).toBe(0));

describe("The page of a prepared form", { timeout: 60_000 }, () => {
  it("stays open for the tap, which sends from it, and ends after the send with its whole time in Usage", async () => {
    fakeOwnerBrowser.hourCostUsd = 3600;
    fakeJobLimits.jobCostCapUsd = Number.POSITIVE_INFINITY;
    const ownerId = await startFormJob(9951, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    oneOpenPage();
    expect(await machineCosts(ownerId)).toEqual([]);
    const callsBeforeTap = modelCalls();

    const sending = fakeOwnerBrowser.holdNextSend("before_the_click");
    await tap(9951, card);
    await waitFor(() => expect(sending.hasArrived()).toBe(true));
    expect(modelCalls()).toBe(callsBeforeTap);
    sending.release();

    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    await noMachineRuns();
    expect(fakeOwnerBrowser.starts).toBe(1);
    expect(receivedForms()).toHaveLength(1);
    expect(await machineCosts(ownerId)).toHaveLength(1);
  });

  it("lets code repeat the path with no model call when the page is gone before the tap", async () => {
    const ownerId = await startFormJob(9952, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    fakeOwnerBrowser.loseOpenPages();
    const callsBeforeTap = modelCalls();

    const sending = fakeOwnerBrowser.holdNextSend("before_the_click");
    await tap(9952, card);
    await waitFor(() => expect(sending.hasArrived()).toBe(true));
    expect(modelCalls()).toBe(callsBeforeTap);
    sending.release();

    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    await noMachineRuns();
    expect(fakeOwnerBrowser).toMatchObject({ starts: 2, mostRunning: 1 });
    expect(receivedForms()).toHaveLength(1);
  });

  it("closes for a second look-up, which does not wait for the tap, and the card still works", async () => {
    const ownerId = await startFormJob(9953, offered);
    const card = await cardNumber(1);
    oneOpenPage();
    scriptJobModel(lookUp);
    scriptModel([
      { callTool: startBackgroundJobToolName, input: {} },
      { say: "I look." },
    ]);
    await write(9953, "Look at the opening page too");
    await waitForText("I looked.");
    await noMachineRuns();
    expect(fakeOwnerBrowser).toMatchObject({ starts: 2, mostRunning: 1 });

    scriptJobModel([endQuietly(1)]);
    await tap(9953, card);
    await waitForText("confirmed it");
    await noMachineRuns();
    expect(fakeOwnerBrowser).toMatchObject({ starts: 3, mostRunning: 1 });
    expect(receivedForms()).toHaveLength(1);
    await waitForJobEnd(ownerId, 2);
  });

  it("compares again on the open page, and shows a new card for a change", async () => {
    const ownerId = await startFormJob(9954, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    turnOn("price_changes");
    await tap(9954, card);
    const price = "Price: 90 zł for each person";
    const second = await cardNumber(2);
    expect(second.text).toBe(bookingCard({ price }));
    expect(second.text).not.toContain(bookingCardFacts.price);
    expect(fakeOwnerBrowser.starts).toBe(1);
    expect(receivedForms()).toEqual([]);
    await tap(9954, card);
    await tap(9954, second);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it("takes a change in words, and the withdrawn card sends nothing from it", async () => {
    const ownerId = await startFormJob(
      9955,
      [
        step(runBrowserTaskToolName, {
          goal: "Bring the form to its last step",
          startUrl: `${bookingSiteUrl}/tables`,
          locale: "en-GB",
          form: {},
        }),
        step("choose_option", { element: 2, option: "2" }),
        step("click", { element: 3 }),
        step("click", { element: 2 }),
        step("prepare_form", { facts: bookingFacts("19:00"), submit: 7 }),
        offerForm(1),
        keepWorking,
        step(runBrowserTaskToolName, {
          goal: "One hour later",
          locale: "en-GB",
          form: { changes: 1 },
        }),
        step("go_back", {}),
        step("click", { element: 3 }),
        step("prepare_form", { facts: bookingFacts("20:00"), submit: 7 }),
        offerForm(2),
        keepWorking,
        endQuietly(2),
      ],
      { goal: "Book a table" }
    );
    const first = await cardNumber(1);
    scriptModel([
      {
        callTool: messageBackgroundJobToolName,
        input: { withMessageBefore: false },
      },
      { say: "I look at 20:00." },
    ]);
    await write(9955, "one hour later");
    const second = await cardNumber(2);
    expect(second.text).toContain("Time: 20:00");
    oneOpenPage();

    await tap(9955, first);
    expect(receivedForms()).toEqual([]);
    oneOpenPage();

    await tap(9955, second);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    await noMachineRuns();
    expect(fakeOwnerBrowser.starts).toBe(1);
    expect(receivedForms().map(({ values }) => values["time"])).toEqual([
      "20:00",
    ]);
  });

  it("closes at a Stop", async () => {
    fakeOwnerBrowser.hourCostUsd = 3600;
    const ownerId = await startFormJob(9956, offered);
    await cardNumber(1);
    oneOpenPage();
    scriptModel([
      { callTool: stopBackgroundJobToolName, input: {} },
      { say: "It is stopped." },
    ]);
    await write(9956, "Stop the job");
    await waitForText("It is stopped.");
    await noMachineRuns();
    expect(await machineCosts(ownerId)).toHaveLength(1);
  });

  it("closes at a Forget", async () => {
    const ownerId = await startFormJob(9957, offered);
    await cardNumber(1);
    oneOpenPage();
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        ForgetSteps.pipe(
          Effect.map(({ steps }) =>
            steps.find(({ name }) => name === ownerComputerStepName)
          ),
          Effect.flatMap((forget) => forget?.run("forget-1") ?? Effect.void)
        )
      )
    );
    expect(fakeOwnerBrowser.running).toBe(0);
  });

  it("closes when its job is lost", async () => {
    const ownerId = await startFormJob(9958, offered);
    await cardNumber(1);
    oneOpenPage();
    await rowsOf(ownerId, "UPDATE background_jobs SET status = 'failed'");
    await noMachineRuns();
  });

  it("is only a faster way: the card works after a restart", async () => {
    const ownerId = await startFormJob(9959, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    await runInDurableObject(await agentOf(ownerId), (_, state) =>
      state.abort("deploy")
    ).catch(() => "restarted");
    await runDurableObjectAlarm(await agentOf(ownerId));
    await tap(9959, card);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it("does not stay open while the sending of forms is off", async () => {
    fakeOwnerBrowser.maySendForms = false;
    await startFormJob(9960, [
      ...prepareBooking(),
      offerForm(1),
      endQuietly(1),
    ]);
    await waitForText('tap "Confirm booking"');
    await noMachineRuns();
  });
});
