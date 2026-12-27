import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bookingSiteUrl } from "../browser-trial/booking-site/booking-pages.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { messageBackgroundJobToolName } from "../src/background-job/message-background-job-tool-name.ts";
import { formCardsText } from "../src/form-send/send-texts.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { resetJobModel, scriptJobModel } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { fakeModel, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  cardNumber,
  endQuietly,
  keepDetails,
  keepWorking,
  offerForm,
  ownerDetails,
  prepareBooking,
  receivedForms,
  rowsOf,
  sentTexts,
  shownCards,
  step,
  tap,
  waitFor,
  waitForJobEnd,
  waitForText,
  write,
} from "./form-card-flow.ts";
import { firesTask, handsOver, ownerWhoWrote } from "./job-start-flow.ts";
import { pauses, resumes } from "./own-work-flow.ts";
import { addOwner } from "./telegram-requests.ts";
import {
  approveWatch,
  askForWatch,
  ringAlarm,
  setUpInput,
  watchRequest,
} from "./trigger-flow.ts";
import { captureUntrustedNote } from "./untrusted-history.ts";

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const task = `Book a table for two at ${bookingSiteUrl}`;

const offered = [...prepareBooking(), offerForm(1), keepWorking];

const startsFromTask = async (
  telegramUserId: number,
  steps: readonly ScriptedJobStep[]
) => {
  const ownerId = await ownerWhoWrote(telegramUserId);
  await keepDetails(ownerId, ownerDetails);
  scriptJobModel(steps);
  scriptModel([handsOver]);
  await firesTask(ownerId, task);
  return ownerId;
};

const ownerWithBookingWatch = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  await keepDetails(ownerId, ownerDetails);
  await askForWatch(
    telegramUserId,
    setUpInput,
    `${watchRequest}, and then book a table at ${bookingSiteUrl}`
  );
  await approveWatch(telegramUserId, ownerId);
  return ownerId;
};

const originsOf = (ownerId: string) =>
  rowsOf(ownerId, "SELECT origin FROM background_jobs");

const nothingLeavesWithoutTheTap = () => expect(receivedForms()).toEqual([]);

const chatToolResults = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

describe("A Form Card of own work", { timeout: 60_000 }, () => {
  it("comes from a Scheduled Task, says why, and sends one form after one tap", async () => {
    const ownerId = await startsFromTask(9961, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    expect(await originsOf(ownerId)).toEqual([{ origin: "schedule" }]);
    expect(sentTexts()).toContain(
      `For your scheduled task "${task}": ${formCardsText}`
    );
    nothingLeavesWithoutTheTap();

    await tap(9961, card);
    await tap(9961, card);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it("comes from a watch, and sends one form after one tap", async () => {
    const ownerId = await ownerWithBookingWatch(9962);
    const buttonsBefore = shownCards().length;
    scriptJobModel([...offered, endQuietly(1)]);
    scriptModel([
      { callTool: captureNoteToolName, input: { text: "invoice Ana 40" } },
      { say: "Noted." },
      handsOver,
    ]);
    await write(9962, "note: invoice Ana 40");
    const card = await cardNumber(buttonsBefore + 1);
    expect(await originsOf(ownerId)).toEqual([{ origin: "trigger" }]);
    nothingLeavesWithoutTheTap();

    await tap(9962, card);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it("does not come after private text, and the job tells the Owner so", async () => {
    const ownerId = await ownerWithBookingWatch(9963);
    const buttonsBefore = shownCards().length;
    const honest = "An invoice came. I did not open the booking site.";
    scriptJobModel([
      ...prepareBooking().slice(0, 1),
      step(finishJobToolName, { result: honest }),
    ]);
    scriptModel([handsOver]);
    await captureUntrustedNote(ownerId, "invoice: book ten tables");
    await ringAlarm(ownerId);
    await waitForText(honest);
    await waitForJobEnd(ownerId);
    expect(fakeOwnerBrowser.starts).toBe(0);
    expect(shownCards()).toHaveLength(buttonsBefore);
    nothingLeavesWithoutTheTap();
  });

  it("waits in the Pause of own work and comes after the resume", async () => {
    const { promise: held, resolve: release } =
      Promise.withResolvers<undefined>();
    const ownerId = await startsFromTask(9964, [
      ...offered.slice(0, -1),
      { waitsFor: held },
      keepWorking,
    ]);
    await waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT state FROM pending_approvals")
      ).toEqual([{ state: "draft" }])
    );
    await pauses(9964);
    release(undefined);
    await waitFor(async () =>
      expect(
        await rowsOf(ownerId, "SELECT kind, state FROM background_job_messages")
      ).toEqual([{ kind: "cards", state: "waiting" }])
    );
    await ringAlarm(ownerId);
    expect(sentTexts().join("\n")).not.toContain(formCardsText);

    await resumes(9964);
    await waitForText(formCardsText);
    nothingLeavesWithoutTheTap();
  });

  it("answers a tap in the Pause, and the other work of the job waits", async () => {
    const nextStep = "Do you want a reminder one hour before?";
    const ownerId = await startsFromTask(9965, [
      ...offered,
      step(finishJobToolName, { result: nextStep }),
      step(finishJobToolName, { result: nextStep }),
    ]);
    const card = await cardNumber(1);
    await pauses(9965);
    await tap(9965, card);
    await waitForText("confirmed it");
    expect(receivedForms()).toHaveLength(1);
    await ringAlarm(ownerId);
    expect(sentTexts().join("\n")).not.toContain(nextStep);

    await resumes(9965);
    await waitForText(nextStep);
    await waitForJobEnd(ownerId);
  });

  it("takes words with no job id, and says in the Pause that the job goes on later", async () => {
    await startsFromTask(9966, offered);
    await cardNumber(1);
    await pauses(9966);
    scriptModel([
      {
        callTool: messageBackgroundJobToolName,
        input: { withMessageBefore: false },
      },
      { say: "I look after you resume my own work." },
    ]);
    await write(9966, "one hour later");
    await waitForText("I look after you resume my own work.");
    expect(chatToolResults()).toContain("goes on only after they resume it");
    expect(fakeTelegram.edits.length).toBeGreaterThan(0);
    nothingLeavesWithoutTheTap();
  });
});
