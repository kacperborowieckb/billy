import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { expect, vi } from "vitest";

import {
  dateLineOf,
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
import type { ContactDetailName } from "../src/contact-details/contact-detail-names.ts";
import { ContactDetails } from "../src/contact-details/contact-details.ts";
import { offerFormToolName } from "../src/form-send/form-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { scriptJobModel } from "./fake-job-model.ts";
import type { ScriptedJobStep } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { fakeTelegram, fakeTelegramMessageIdAt, scriptModel } from "./fakes.ts";
import { recordedCardOfPress } from "./open-card.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

export const date = offeredDates()[0] ?? "";

export const detailsUrlAt = (time: string, day = date) =>
  `${bookingSiteUrl}/details?${queryOf({ date: day, time, people: "2" })}`;

export const contactUrl = `${bookingSiteUrl}/contact`;

export const ownerDetails: Readonly<
  Partial<Record<ContactDetailName, string>>
> = {
  name: "Jan Testowy",
  email: "jan@example.test",
  phone: "+48 600 100 200",
};

export const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

export const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 25_000, interval: 50 });

export const rowsOf = async (ownerId: string, query: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec(query).toArray()
  );

export const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

export const step = (callTool: string, input: object): ScriptedJobStep => ({
  callTool,
  input,
});

export const keepWorking = step(keepWorkingToolName, { notepad: "It waits." });

export const offerForm = (form: number, more: object = {}) =>
  step(offerFormToolName, { form, ...more });

export const endQuietly = (form: number) =>
  step(finishJobToolName, { result: [{ form }] });

export const bookingFacts = (time: string, people = "2", day = date) => [
  { kind: "date", quote: dateLineOf(day) },
  { kind: "time", quote: `Time: ${time}` },
  { kind: "people", quote: `People: ${people}` },
  { kind: "place", quote: "Place: Under the Oak, 5 Long Street" },
  { kind: "price", quote: "Price: 40 zł for each person" },
];

export const prepareBooking = (
  time = "19:00",
  day = date
): readonly ScriptedJobStep[] => [
  step(runBrowserTaskToolName, {
    goal: "Bring the form to its last step",
    startUrl: detailsUrlAt(time, day),
    locale: "en-GB",
    form: {},
  }),
  step("prepare_form", { facts: bookingFacts(time, "2", day), submit: 7 }),
];

const timesUrl = `${bookingSiteUrl}/times?${new URLSearchParams({ date, people: "2" }).toString()}`;

export const prepareTwoOptions = (
  first: { readonly link: number; readonly time: string },
  second: { readonly link: number; readonly time: string }
): readonly ScriptedJobStep[] => [
  step(runBrowserTaskToolName, {
    goal: "Bring the form to its last step",
    startUrl: timesUrl,
    locale: "en-GB",
    form: {},
  }),
  step("click", { element: first.link }),
  step("prepare_form", {
    facts: bookingFacts(first.time),
    submit: 7,
    anotherOption: true,
  }),
  step("go_back", {}),
  step("click", { element: second.link }),
  step("prepare_form", { facts: bookingFacts(second.time), submit: 7 }),
];

export const prepareMessage = (text: string): readonly ScriptedJobStep[] => [
  step(runBrowserTaskToolName, {
    goal: "Bring the form to its last step",
    startUrl: contactUrl,
    locale: "en-GB",
    form: { text },
  }),
  step("prepare_form", { facts: [], submit: 4, textField: 3 }),
];

export const turnOn = (...names: readonly SiteSwitch[]) => {
  for (const name of names) {
    fakeOwnerBrowser.bookingSite.turnOn(name);
  }
};

export const receivedForms = () => fakeOwnerBrowser.bookingSite.record.forms;

export const keepDetails = async (
  ownerId: string,
  details: Readonly<Partial<Record<ContactDetailName, string>>>
) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    await instance.runtime.runPromise(
      ContactDetails.use((kept) =>
        Effect.forEach(
          Object.entries(details),
          ([name, value]) =>
            kept.set({
              name: name as ContactDetailName,
              value,
              eventId: "event",
              source: "owner_words",
            }),
          { discard: true }
        )
      )
    );
  });

export const startFormJob = async (
  telegramUserId: number,
  steps: readonly ScriptedJobStep[],
  {
    details = ownerDetails,
    prepare = () => Promise.resolve(),
    goal = "Do it on the site",
  }: {
    readonly details?: Readonly<Partial<Record<ContactDetailName, string>>>;
    readonly prepare?: (ownerId: string) => Promise<unknown>;
    readonly goal?: string;
  } = {}
) => {
  const ownerId = await addOwner(telegramUserId);
  await keepDetails(ownerId, details);
  await prepare(ownerId);
  scriptJobModel(steps);
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I am on it." },
  ]);
  await telegramWebhook(textUpdate({ fromUserId: telegramUserId, text: goal }));
  return ownerId;
};

export const shownCards = () =>
  fakeTelegram.sent.flatMap(({ body }, index) => {
    const buttons = (body.reply_markup?.inline_keyboard.flat() ?? []).filter(
      ({ callback_data, web_app }) =>
        web_app === undefined && !callback_data.startsWith("undo:")
    );
    return buttons.length === 0
      ? []
      : [
          {
            text: body.text,
            telegramUserId: body.chat_id,
            messageId: fakeTelegramMessageIdAt(index),
            buttons,
          },
        ];
  });

export const openShownCard = async (
  card: ReturnType<typeof shownCards>[number] | undefined
) => {
  if (card === undefined) {
    throw new Error("No Form Card was sent");
  }
  await recordedCardOfPress(
    card.telegramUserId,
    card.buttons[0]?.callback_data
  );
  return card;
};

export const cardNumber = async (count: number) => {
  const cards = await waitFor(() => {
    const shown = shownCards();
    expect(shown).toHaveLength(count);
    return shown;
  });
  return openShownCard(cards.at(-1));
};

export const tap = async (
  telegramUserId: number,
  { buttons, messageId }: Awaited<ReturnType<typeof cardNumber>>,
  label = "Send it"
) => {
  const button = buttons.find(({ text }) => text === label);
  if (button === undefined) {
    throw new Error(`The card has only ${buttons.map(({ text }) => text)}`);
  }
  await telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: button.callback_data,
      messageId,
    })
  );
};

export const waitForText = (part: string) =>
  waitFor(() => {
    const found = sentTexts().find((text) => text.includes(part));
    expect(found).toBeDefined();
    return found ?? "";
  });

export const waitForJobEnd = (ownerId: string, jobCount = 1) =>
  waitFor(async () => {
    const jobs = await rowsOf(ownerId, "SELECT status FROM background_jobs");
    expect(jobs).toEqual(
      Array.from({ length: jobCount }, () => ({ status: "done" }))
    );
  });

export const bookingCardFacts = {
  time: "Time: 19:00",
  place: "Place: Under the Oak, 5 Long Street",
  price: "Price: 40 zł for each person",
  terms: "Terms: You can cancel free of charge until 24 hours before.",
};

export const bookingCard = (changed: Partial<typeof bookingCardFacts> = {}) => {
  const { time, place, price, terms } = { ...bookingCardFacts, ...changed };
  return [
    "Send this to booking.test?",
    `- ${dateLineOf(date)}`,
    `- ${time}`,
    "- People: 2",
    `- ${place}`,
    `- ${price}`,
    `- ${terms}`,
    "",
    "booking.test gets:",
    "- Your full name: Jan Testowy",
    "- Your email address: jan@example.test",
    "- Your phone number: +48 600 100 200",
    "",
    'Your tap accepts "I accept the terms".',
  ].join("\n");
};

export const write = (
  telegramUserId: number,
  text: string,
  replyToMessageId?: number
) =>
  telegramWebhook(
    textUpdate({
      fromUserId: telegramUserId,
      text,
      ...(replyToMessageId === undefined ? {} : { replyToMessageId }),
    })
  );
