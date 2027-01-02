import { abortAllDurableObjects } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { smsCode } from "../browser-trial/booking-site/booking-site.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { feedbackSavedText } from "../src/feedback/feedback-text.ts";
import { fakeJobModel, resetJobModel } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import {
  fakeModel,
  fakeTelegram,
  ownerTextsOf,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { everyStoreText } from "./forget-test-agent.ts";
import {
  cardNumber,
  detailsUrlAt,
  endQuietly,
  keepWorking,
  offerForm,
  prepareBooking,
  receivedForms,
  rowsOf,
  sentTexts,
  startFormJob,
  step,
  tap,
  turnOn,
  waitForJobEnd,
  waitForText,
  write,
} from "./form-card-flow.ts";

const url = detailsUrlAt("19:00");

const askText =
  "I sent it, and booking.test sent you a code to confirm it. Type the code here in the next 15 minutes, and I enter it.";

const confirmedText =
  'booking.test took the code and confirmed it: "Your table is booked. Confirmation number: OAK-1001".';

const wrongText =
  "booking.test did not accept that code. Look at the newest message from it, and type the code here in the next 15 minutes.";

const wrongAgainText = `The site did not accept this code either, so the form at booking.test is not confirmed. You can do it yourself: ${url}`;

const lateText = `The code did not come in time, so the form at booking.test is not confirmed. You can do it yourself: ${url}`;

const lostText = `The page closed before I could enter the code, so the form at booking.test is not confirmed. You can do it yourself: ${url}`;

const logged: string[] = [];

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
      logged.push(JSON.stringify(parts));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const modelRequests = () =>
  JSON.stringify([fakeModel.doGenerateCalls, fakeJobModel.doGenerateCalls]);

const expectCodeNowhere = async (ownerId: string, ...codes: string[]) => {
  const places = [
    ...(await everyStoreText(ownerId)),
    ...logged,
    modelRequests(),
    ...sentTexts(),
  ];
  for (const code of codes) {
    expect(places.filter((text) => text.includes(code))).toEqual([]);
  }
};

const codeRequests = () =>
  fakeOwnerBrowser.bookingSite.record.requests.filter(
    ({ method, values }) => method !== "GET" && values["code"] !== undefined
  );

const formRequests = () =>
  fakeOwnerBrowser.bookingSite.record.requests.filter(
    ({ method, values }) => method !== "GET" && values["code"] === undefined
  );

const startCodeWait = async (telegramUserId: number) => {
  const ownerId = await startFormJob(telegramUserId, [
    ...prepareBooking(),
    offerForm(1),
    keepWorking,
    endQuietly(1),
  ]);
  const card = await cardNumber(1);
  turnOn("sms_code");
  await tap(telegramUserId, card);
  await waitForText("sent you a code");
  return ownerId;
};

const formTexts = () => {
  const texts = sentTexts();
  return texts.slice(
    texts.findIndex((text) => text.includes("sent you a code"))
  );
};

describe("The code that a site sends for a form", { timeout: 60_000 }, () => {
  it("is asked for after the tap, entered by code, and kept nowhere", async () => {
    const ownerId = await startCodeWait(9861);
    const turnsBefore = fakeModel.doGenerateCalls.length;
    expect(await rowsOf(ownerId, "SELECT status FROM background_jobs")).toEqual(
      [{ status: "running" }]
    );

    await write(9861, smsCode);

    await waitForText("took the code");
    await waitForJobEnd(ownerId);
    expect(formTexts()).toEqual([askText, confirmedText]);
    expect(receivedForms().map(({ outcome }) => outcome)).toEqual(["accepted"]);
    expect(formRequests()).toHaveLength(1);
    expect(codeRequests().map(({ host }) => host)).toEqual(["booking.test"]);
    expect(fakeModel.doGenerateCalls).toHaveLength(turnsBefore);
    await expectCodeNowhere(ownerId, smsCode);
    const journal = await rowsOf(
      ownerId,
      "SELECT record FROM journal_entries WHERE kind = 'FormCodeEnded'"
    );
    expect(journal.map(({ record }) => JSON.parse(String(record)))).toEqual([
      expect.objectContaining({ host: "booking.test", outcome: "confirmed" }),
    ]);
  });

  it("takes the code out of a message with other words, and the chat answers the rest", async () => {
    const ownerId = await startCodeWait(9862);
    scriptModel([{ say: "Yes, bring the dog." }]);

    await write(
      9862,
      `The code is ${smsCode.slice(0, 3)} ${smsCode.slice(3)}. Can I bring my dog?`
    );

    await waitForText("took the code");
    await waitForText("bring the dog");
    await waitForJobEnd(ownerId);
    const asked = fakeModel.doGenerateCalls.at(-1);
    expect(asked && ownerTextsOf(asked.prompt).at(-1)).toContain(
      "The code is [code for booking.test, already taken from this message]. Can I bring my dog?"
    );
    await expectCodeNowhere(ownerId, smsCode, "482 913");
  });

  it("asks one new question after a wrong code, and sends the form one time", async () => {
    const ownerId = await startCodeWait(9863);

    await write(9863, "737373");
    await waitForText("did not accept that code");
    await write(9863, smsCode);

    await waitForText("took the code");
    await waitForJobEnd(ownerId);
    expect(formTexts()).toEqual([askText, wrongText, confirmedText]);
    expect(formRequests()).toHaveLength(1);
    expect(codeRequests()).toHaveLength(2);
    await expectCodeNowhere(ownerId, smsCode, "737373");
  });

  it("ends after a second wrong code", async () => {
    const ownerId = await startCodeWait(9864);

    await write(9864, "737373");
    await waitForText("did not accept that code");
    await write(9864, "747474");

    await waitForText("did not accept this code either");
    await waitForJobEnd(ownerId);
    expect(formTexts()).toEqual([askText, wrongText, wrongAgainText]);
    expect(formRequests()).toHaveLength(1);
    expect(receivedForms().map(({ outcome }) => outcome)).toEqual([
      "waits_for_code",
    ]);
    await expectCodeNowhere(ownerId, "737373", "747474");
  });

  it("says that the form is not confirmed when no code comes in time, and does not use a late one", async () => {
    fakeOwnerBrowser.pageHoldMillis = 3000;
    const ownerId = await startCodeWait(9865);

    await waitForText("did not come in time");
    await waitForJobEnd(ownerId);
    expect(formTexts().slice(1)).toEqual([lateText]);
    await write(9865, smsCode);

    await waitForText("came too late");
    scriptModel([{ say: "It is too late for that." }]);
    await write(9865, `${smsCode} - can I still bring my dog?`);
    await waitForText("too late for that");
    expect(codeRequests()).toEqual([]);
    expect(formRequests()).toHaveLength(1);
    await expectCodeNowhere(ownerId, smsCode);
  });

  it("says that the form is not confirmed when the page is lost before the code comes", async () => {
    const ownerId = await startCodeWait(9866);
    await abortAllDurableObjects();

    await write(9866, smsCode);

    await waitForText("The page closed");
    await waitForJobEnd(ownerId);
    expect(formTexts()).toEqual([askText, lostText]);
    expect(codeRequests()).toEqual([]);
    expect(formRequests()).toHaveLength(1);
    await expectCodeNowhere(ownerId, smsCode);
  });

  it("says that it could not enter the code when the browser is gone", async () => {
    const ownerId = await startCodeWait(9867);
    fakeOwnerBrowser.loseOpenPages();

    await write(9867, smsCode);

    await waitForText("could not enter the code");
    await waitForJobEnd(ownerId);
    expect(formRequests()).toHaveLength(1);
    await expectCodeNowhere(ownerId, smsCode);
  });

  it("leaves a number that can be the code out of the model request, and keeps waiting", async () => {
    const ownerId = await startCodeWait(9868);
    scriptModel([{ say: "Send it alone, please." }]);

    await write(9868, `Is ${smsCode} the bus or is it 737373?`);

    await waitForText("Send it alone");
    const asked = fakeModel.doGenerateCalls.at(-1);
    expect(asked && ownerTextsOf(asked.prompt).at(-1)).toContain(
      "number left out, because it can be the code for booking.test"
    );
    expect(codeRequests()).toEqual([]);
    await expectCodeNowhere(ownerId, smsCode, "737373");
    await write(9868, smsCode);
    await waitForText("took the code");
    await waitForJobEnd(ownerId);
  });

  it("does not use or keep a code in the words of a feedback", async () => {
    const ownerId = await startCodeWait(9879);

    await write(9879, `/feedback it asked for ${smsCode} twice`);

    await waitForText(feedbackSavedText);
    const feedback = await rowsOf(ownerId, "SELECT words FROM feedback");
    expect(feedback).toEqual([
      { words: expect.stringMatching(/^it asked for .*left out.* twice$/u) },
    ]);
    expect(codeRequests()).toEqual([]);
    await expectCodeNowhere(ownerId, smsCode);
    await write(9879, smsCode);
    await waitForText("took the code");
    await waitForJobEnd(ownerId);
  });

  it("answers a message with an ordinary number as always, and still waits", async () => {
    const ownerId = await startCodeWait(9869);
    scriptModel([{ say: "It is noted." }]);

    await write(9869, "Remind me at 18:30 to buy 12 eggs for 40 zł");

    await waitForText("It is noted.");
    const asked = fakeModel.doGenerateCalls.at(-1);
    expect(asked && ownerTextsOf(asked.prompt).at(-1)).toContain(
      "Remind me at 18:30 to buy 12 eggs for 40 zł"
    );
    expect(await rowsOf(ownerId, "SELECT status FROM background_jobs")).toEqual(
      [{ status: "running" }]
    );
    await write(9869, smsCode);
    await waitForText("took the code");
    await waitForJobEnd(ownerId);
  });

  it("refuses to end the job while the code waits, and never shows it to the job", async () => {
    const ownerId = await startFormJob(9870, [
      ...prepareBooking(),
      offerForm(1),
      keepWorking,
      step(finishJobToolName, { result: "Ready." }),
      endQuietly(1),
      endQuietly(1),
    ]);
    const card = await cardNumber(1);
    turnOn("sms_code");
    await tap(9870, card);
    await waitForText("sent you a code");
    await write(9870, `kod ${smsCode}`);
    await waitForText("took the code");
    await waitForJobEnd(ownerId);
    expect(fakeTelegram.sent.length).toBeGreaterThan(0);
    await expectCodeNowhere(ownerId, smsCode);
  });

  it("leaves a message with a number alone when no form waits for a code", async () => {
    const ownerId = await startFormJob(9871, [
      ...prepareBooking(),
      offerForm(1),
      keepWorking,
    ]);
    await cardNumber(1);
    scriptModel([{ say: "What is it?" }]);
    await write(9871, smsCode);
    await waitForText("What is it?");
    expect(modelRequests()).toContain(smsCode);
    expect(
      await rowsOf(ownerId, "SELECT * FROM background_job_form_codes")
    ).toEqual([]);
  });
});
