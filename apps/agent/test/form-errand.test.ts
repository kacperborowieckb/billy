import { env, introspectWorkflow, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  offeredDates,
  queryOf,
} from "../browser-trial/booking-site/booking-offer.ts";
import { bookingSiteUrl } from "../browser-trial/booking-site/booking-pages.ts";
import type { SiteSwitch } from "../browser-trial/booking-site/booking-record.ts";
import {
  finishJobToolName,
  keepWorkingToolName,
} from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { runBrowserTaskToolName } from "../src/browser-task/browser-task-names.ts";
import { ContactDetails } from "../src/contact-details/contact-details.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const date = offeredDates()[0] ?? "";
const detailsUrl = `${bookingSiteUrl}/details?${queryOf({ date, time: "19:00", people: "2" })}`;
const contactUrl = `${bookingSiteUrl}/contact`;

const submitOfBooking = 7;
const messageField = 3;
const submitOfContact = 4;

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const keptForms = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ report: string }>("SELECT report FROM background_job_forms")
      .toArray()
  );

const step = (callTool: string, input: object): ScriptedJobStep => ({
  callTool,
  input,
});

const errand = (
  startUrl: string,
  form: { readonly text?: string } = {},
  goal = "Bring the form to its last step"
) => step(runBrowserTaskToolName, { goal, startUrl, locale: "en-GB", form });

const bookingFacts = [
  { kind: "time", quote: "Time: 19:00" },
  { kind: "people", quote: "People: 2" },
];

const prepareBooking = (facts: readonly object[] = bookingFacts) =>
  step("prepare_form", { facts, submit: submitOfBooking });

const finishWith = (result: unknown) => step(finishJobToolName, { result });

const startJob = async (
  telegramUserId: number,
  steps: readonly ScriptedJobStep[],
  switches: readonly SiteSwitch[] = []
) => {
  for (const name of switches) {
    fakeOwnerBrowser.bookingSite.turnOn(name);
  }
  scriptJobModel(steps);
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I am on it." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "Do it on the site" })
  );
};

const bookingMessage = [
  "The form at booking.test is ready, and nothing is sent yet:",
  "- Time: 19:00",
  "- People: 2",
  "",
  `To finish, fill in your full name, email address, and phone number, accept "I accept the terms", and tap "Confirm booking": ${detailsUrl}`,
].join("\n");

const sentToSite = () =>
  fakeOwnerBrowser.bookingSite.record.requests.filter(
    ({ method }) => method !== "GET"
  );

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("A form errand of a job", { timeout: 60_000 }, () => {
  it("sends the Owner the message that code wrote about a booking, and keeps nothing of the form after the job", async () => {
    const ownerId = await addOwner(9701);
    await startJob(9701, [
      errand(detailsUrl),
      prepareBooking([...bookingFacts, { kind: "time", quote: "Time: 20:00" }]),
      prepareBooking(),
      finishWith([{ form: 2 }]),
      finishWith([{ form: 1 }]),
    ]);

    await waitFor(() =>
      expect(sentTexts()).toEqual(["I am on it.", bookingMessage])
    );
    expect(fakeTelegram.photos).toEqual([]);
    expect(sentToSite()).toEqual([]);
    expect(await keptForms(ownerId)).toEqual([]);
  });

  it("sends the message also when the result of the job does not place it", async () => {
    await addOwner(9702);
    const text = "Do you have a table with a socket?";
    await startJob(9702, [
      errand(contactUrl, { text }),
      step("prepare_form", {
        facts: [],
        submit: submitOfContact,
        textField: messageField,
      }),
      finishWith("The place answers on weekdays."),
    ]);

    await waitFor(() =>
      expect(sentTexts()).toEqual([
        "I am on it.",
        "The place answers on weekdays.",
        [
          "The form at booking.test is ready, and nothing is sent yet:",
          `- Your text: "${text}"`,
          "",
          `To finish, fill in your full name and email address, and tap "Send message": ${contactUrl}`,
        ].join("\n"),
      ])
    );
    expect(sentToSite()).toEqual([]);
  });

  it("sends the reason, the link, and what is chosen when the site asks for a deposit", async () => {
    await addOwner(9703);
    await startJob(
      9703,
      [
        errand(detailsUrl),
        step("prepare_form", { facts: bookingFacts, submit: 8 }),
        finishWith([{ form: 1 }]),
      ],
      ["deposit"]
    );

    await waitFor(() =>
      expect(sentTexts()).toContain(
        [
          `I stopped at booking.test, because the site asks for a payment. You can go on here: ${detailsUrl}`,
          "",
          "Chosen so far:",
          "- Time: 19:00",
          "- People: 2",
        ].join("\n")
      )
    );
    expect(fakeTelegram.photos).toEqual([]);
  });

  it("gives the browser no Contact Detail and no text for the form", async () => {
    const ownerId = await addOwner(9704);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        ContactDetails.use((details) =>
          details.set({
            name: "name",
            value: "Jan Testowy",
            eventId: "event",
            source: "owner_words",
          })
        )
      )
    );
    const text = "Do you have a table with a socket?";
    await startJob(9704, [
      errand(contactUrl, { text }, `Write for Jan Testowy: ${text}`),
      step("prepare_form", {
        facts: [],
        submit: submitOfContact,
        textField: messageField,
      }),
      finishWith([{ form: 1 }]),
    ]);

    await waitFor(() => expect(sentTexts()).toHaveLength(2));
    const browserPrompts = JSON.stringify(
      fakeJobModel.doGenerateCalls
        .filter(({ tools }) =>
          (tools ?? []).some(({ name }) => name === "prepare_form")
        )
        .map(({ prompt }) => prompt)
    );
    expect(browserPrompts).toContain("[contact detail]");
    expect(browserPrompts).not.toContain("Testowy");
    expect(browserPrompts).not.toContain("socket");
  });

  it("sends the form that is ready also when the job fails after it", async () => {
    await using workflows = await introspectWorkflow(env.BACKGROUND_JOBS);
    await workflows.modifyAll(async (modifier) => {
      await modifier.disableRetryDelays();
    });
    const ownerId = await addOwner(9705);
    await startJob(9705, [
      errand(detailsUrl),
      prepareBooking(),
      step(keepWorkingToolName, { notepad: "The form is ready." }),
      ...Array.from({ length: 4 }, () => ({ say: "No tool." })),
    ]);

    await waitFor(() => expect(sentTexts()).toContain(bookingMessage));
    expect(await keptForms(ownerId)).toEqual([]);
  });
});
