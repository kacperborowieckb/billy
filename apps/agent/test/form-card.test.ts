import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dateLineOf } from "../browser-trial/booking-site/booking-offer.ts";
import type { SiteSwitch } from "../browser-trial/booking-site/booking-record.ts";
import { backgroundJobsToolName } from "../src/background-job/background-jobs-tool-names.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { offerFormToolName } from "../src/form-send/form-tool-names.ts";
import { resetJobModel } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { resetFakes, scriptModel } from "./fakes.ts";
import {
  agentOf,
  bookingCard,
  bookingCardFacts,
  date,
  cardNumber,
  detailsUrlAt,
  endQuietly,
  keepWorking,
  offerForm,
  prepareBooking,
  prepareMessage,
  prepareTwoOptions,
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

const offered = [...prepareBooking(), offerForm(1), keepWorking];

const cardsText = "This is ready. Nothing is sent before you tap.";

const twoOptionsCard = [
  "Which one do I send to booking.test?",
  `- ${dateLineOf(date)}`,
  "- People: 2",
  "- Place: Under the Oak, 5 Long Street",
  "- Price: 40 zł for each person",
  "- Terms: You can cancel free of charge until 24 hours before.",
  "",
  "19:00:",
  "- Time: 19:00",
  "",
  "20:00:",
  "- Time: 20:00",
  "",
  "booking.test gets:",
  "- Your full name: Jan Testowy",
  "- Your email address: jan@example.test",
  "- Your phone number: +48 600 100 200",
  "",
  'Your tap accepts "I accept the terms".',
].join("\n");

const restart = async (ownerId: string, release: () => void) => {
  await runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.abort("deploy")
  ).catch(() => "restarted");
  release();
  await runDurableObjectAlarm(await agentOf(ownerId));
};

describe("A Form Card of a job", { timeout: 60_000 }, () => {
  it("shows all that goes out, sends it once after a double tap, and gives the answer of the site one time", async () => {
    const ownerId = await startFormJob(9801, [...offered, endQuietly(1)]);

    const card = await cardNumber(1);
    expect(receivedForms()).toEqual([]);
    await Promise.all([tap(9801, card), tap(9801, card)]);

    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
    expect(receivedForms()[0]?.values).toMatchObject({
      name: "Jan Testowy",
      email: "jan@example.test",
      phone: "+48 600 100 200",
    });
    expect(sentTexts()).toEqual([
      "I am on it.",
      cardsText,
      bookingCard(),
      expect.stringMatching(
        /^I sent it, and booking\.test confirmed it: ".*"\.$/u
      ),
    ]);
  });

  it("sends only the option that the Owner taps", async () => {
    const ownerId = await startFormJob(9802, [
      ...prepareTwoOptions(
        { link: 2, time: "19:00" },
        { link: 3, time: "20:00" }
      ),
      offerForm(1),
      keepWorking,
      endQuietly(1),
    ]);
    const card = await cardNumber(1);
    expect(card.text).toBe(twoOptionsCard);
    expect(card.buttons.map(({ text }) => text)).toEqual(["19:00", "20:00"]);
    await Promise.all([tap(9802, card, "20:00"), tap(9802, card, "19:00")]);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
    expect(receivedForms()[0]?.values).toMatchObject({ time: "20:00" });
  });

  it.each<{
    name: string;
    switches: readonly SiteSwitch[];
    user: number;
    stateLine: string;
  }>([
    {
      name: "adds the state to a text beside a form that the site did not confirm",
      switches: ["no_confirmation"],
      user: 9819,
      stateLine:
        "\n\nThe form at booking.test: sent one time, but it is not confirmed.",
    },
    {
      name: "lets the next step stand alone after a confirmed form",
      switches: [],
      user: 9820,
      stateLine: "",
    },
  ])("$name", async ({ switches, user, stateLine }) => {
    turnOn(...switches);
    const text = step(finishJobToolName, {
      result: "Do you want a reminder for the table?",
    });
    const ownerId = await startFormJob(user, [...offered, text, text]);
    await tap(user, await cardNumber(1));
    await waitForText("a reminder for the table");
    await waitForJobEnd(ownerId);
    expect(sentTexts().at(-1)).toBe(
      `Do you want a reminder for the table?${stateLine}`
    );
  });

  it("sends a contact form with the full text of the Owner", async () => {
    const text = "Do you have a table with a socket?";
    const ownerId = await startFormJob(9803, [
      ...prepareMessage(text),
      offerForm(1),
      keepWorking,
      endQuietly(1),
    ]);
    const card = await cardNumber(1);
    expect(card.text).toContain(`Your text: "${text}"`);
    await tap(9803, card);
    await waitFor(() => expect(receivedForms()).toHaveLength(1));
    expect(receivedForms()[0]?.values["message"]).toBe(text);
    await waitForJobEnd(ownerId);
  });

  it.each<
    [SiteSwitch, number, { fact: keyof typeof bookingCardFacts; now: string }]
  >([
    ["time_changes", 9804, { fact: "time", now: "Time: 19:30" }],
    [
      "price_changes",
      9805,
      { fact: "price", now: "Price: 90 zł for each person" },
    ],
    [
      "place_changes",
      9806,
      { fact: "place", now: "Place: Under the Oak, 9 Harbour Road" },
    ],
    [
      "terms_change",
      9807,
      { fact: "terms", now: "Terms: You pay the full price when you cancel." },
    ],
  ])(
    "sends nothing and shows a new card when %s",
    async (change, user, { fact, now }) => {
      const ownerId = await startFormJob(user, [...offered, endQuietly(1)]);
      const card = await cardNumber(1);
      turnOn(change);
      await tap(user, card);
      const second = await cardNumber(2);
      expect(sentTexts().slice(-2)).toEqual([
        `Nothing was sent, because booking.test changed the form: "${bookingCardFacts[fact]}" is now "${now}".`,
        bookingCard({ [fact]: now }),
      ]);
      expect(receivedForms()).toEqual([]);
      await tap(user, card);
      await tap(user, second);
      await waitForText("confirmed it");
      await waitForJobEnd(ownerId);
      expect(receivedForms()).toHaveLength(1);
    }
  );

  it("does not click again when the connection drops after the click", async () => {
    const ownerId = await startFormJob(9808, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    turnOn("connection_drops");
    await tap(9808, card);
    expect(await waitForText("I sent it one time")).toBe(
      "I sent it one time, but booking.test did not confirm it, so I do not know if it worked. Look for a mail or a message from the place, or ask there, before you send it again."
    );
    await tap(9808, card);
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it("offers the form again when a restart comes before the send started", async () => {
    const ownerId = await startFormJob(9809, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    const typing = fakeOwnerBrowser.holdNext("Type");
    await tap(9809, card);
    await waitFor(() => expect(typing.hasArrived()).toBe(true));
    await restart(ownerId, typing.release);
    const second = await cardNumber(2);
    expect(sentTexts().slice(-2)).toEqual([
      "Nothing was sent to booking.test, because I was interrupted.",
      bookingCard(),
    ]);
    expect(receivedForms()).toEqual([]);
    await tap(9809, second);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it.each([
    ["before_the_click", 9810, 0],
    ["after_the_click", 9811, 1],
  ] as const)(
    "clicks no second time when a restart comes %s",
    async (when, user, received) => {
      const ownerId = await startFormJob(user, [...offered, endQuietly(1)]);
      const card = await cardNumber(1);
      const sending = fakeOwnerBrowser.holdNextSend(when);
      await tap(user, card);
      await waitFor(() => expect(sending.hasArrived()).toBe(true));
      await restart(ownerId, sending.release);
      await waitForText("I do not know if it worked");
      await tap(user, card);
      await waitForJobEnd(ownerId);
      expect(receivedForms()).toHaveLength(received);
      expect(shownCards()).toHaveLength(1);
    }
  );

  it("makes no card and gives the link while the setting is off", async () => {
    fakeOwnerBrowser.maySendForms = false;
    const ownerId = await startFormJob(9813, [
      ...prepareBooking(),
      offerForm(1),
      endQuietly(1),
    ]);
    await waitForText(`tap "Confirm booking": ${detailsUrlAt("19:00")}`);
    expect(shownCards()).toEqual([]);
    expect(receivedForms()).toEqual([]);
    await waitForJobEnd(ownerId);
  });

  it("sends nothing when the setting goes off before the tap", async () => {
    const ownerId = await startFormJob(9814, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    fakeOwnerBrowser.maySendForms = false;
    await tap(9814, card);
    await waitForText("the sending of forms is off");
    expect(receivedForms()).toEqual([]);
    await waitForJobEnd(ownerId);
  });

  it("sends nothing when the model writes the input of a tapped card", async () => {
    const ownerId = await startFormJob(9815, [
      ...prepareBooking(),
      step(offerFormToolName, {
        form: 1,
        option: 0,
        details: [],
        until: "2100-01-01T00:00:00.000Z",
      }),
      keepWorking,
    ]);
    const card = await cardNumber(1);
    expect(card.text).toBe(bookingCard());
    await write(9815, "Yes, send it");
    expect(receivedForms()).toEqual([]);
    expect(
      await rowsOf(ownerId, "SELECT send_started_at FROM background_job_forms")
    ).toEqual([{ send_started_at: null }]);
  });

  it("tells the Owner when the card expires, and sends nothing", async () => {
    const ownerId = await startFormJob(9816, [...offered, endQuietly(1)]);
    const card = await cardNumber(1);
    await runInDurableObject(await agentOf(ownerId), (instance, state) => {
      state.storage.sql.exec(
        "UPDATE pending_approvals SET expires_at = '2026-01-01T00:00:00.000Z'"
      );
      return instance.fireDueSchedules();
    });
    await waitForText(
      "I did not send the form to booking.test, because you did not tap in time."
    );
    await tap(9816, card);
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toEqual([]);
  });

  it("closes the card when the Owner stops the job", async () => {
    const ownerId = await startFormJob(9817, offered);
    const card = await cardNumber(1);
    scriptModel([
      { callTool: backgroundJobsToolName, input: { op: "stop" } },
      { say: "It is stopped." },
    ]);
    await write(9817, "Stop the job");
    await waitForText("It is stopped.");
    await tap(9817, card);
    expect(
      await rowsOf(ownerId, "SELECT state FROM pending_approvals")
    ).toEqual([{ state: "withdrawn" }]);
    expect(receivedForms()).toEqual([]);
  });
});
