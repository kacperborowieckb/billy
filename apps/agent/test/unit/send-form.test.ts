import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  dateLineOf,
  offeredDates,
  queryOf,
} from "../../browser-trial/booking-site/booking-offer.ts";
import {
  bookingSiteUrl,
  frameSiteUrl,
} from "../../browser-trial/booking-site/booking-pages.ts";
import type { SiteSwitch } from "../../browser-trial/booking-site/booking-record.ts";
import { BookingSite } from "../../browser-trial/booking-site/booking-site.ts";
import { fakeBrowserEngine } from "../../browser-trial/test-site/fake-browser-engine.ts";
import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import type { BrowserElement } from "../../src/browser/browser-look.ts";
import { contactDetailMaskOf } from "../../src/contact-details/contact-detail-mask.ts";
import type { ContactDetail } from "../../src/contact-details/contact-details.ts";
import {
  askCodeText,
  codeNotEnteredText,
} from "../../src/form-send/code-texts.ts";
import { formCardOf } from "../../src/form-send/form-card.ts";
import { resultOnPage } from "../../src/form-send/result-page.ts";
import { sendForm } from "../../src/form-send/send-form.ts";
import type { SendResult } from "../../src/form-send/send-outcome.ts";
import { notSentTextOf, sentTextOf } from "../../src/form-send/send-texts.ts";
import { valuesToSend } from "../../src/form-send/values-to-send.ts";
import { prepareForm } from "../../src/prepared-form/prepare-form.ts";
import type {
  FormFact,
  PreparedForm,
} from "../../src/prepared-form/prepared-form.ts";
import type { SavedStep } from "../../src/prepared-form/saved-path.ts";
import { localDayNow } from "../../src/time/local-day.ts";

const date = offeredDates()[0] ?? "";
const detailsUrl = `${bookingSiteUrl}/details?${queryOf({ date, time: "19:00", people: "2" })}`;
const contactUrl = `${bookingSiteUrl}/contact`;
const terms = "Terms: You can cancel free of charge until 24 hours before.";

const facts: readonly FormFact[] = [
  { kind: "date", quote: dateLineOf(date) },
  { kind: "time", quote: "Time: 19:00" },
  { kind: "people", quote: "People: 2" },
  { kind: "place", quote: "Place: Under the Oak, 5 Long Street" },
  { kind: "price", quote: "Price: 40 zł for each person" },
];

const details: readonly ContactDetail[] = [
  { detailId: "1", name: "name", value: "Jan Testowy" },
  { detailId: "2", name: "email", value: "jan@example.test" },
  { detailId: "3", name: "phone", value: "+48 600 100 200" },
];

interface Errand {
  readonly url: string;
  readonly facts: readonly FormFact[];
  readonly submit: string;
  readonly text?: string;
}

const booking: Errand = { url: detailsUrl, facts, submit: "Confirm booking" };

const question = "Is there a table with a socket? I pay 40 zł.";

const message: Errand = {
  url: contactUrl,
  facts: [],
  submit: "Send message",
  text: question,
};

const preparedOn = Effect.fnUntraced(function* preparedOn(errand: Errand) {
  const engine = yield* BrowserEngine;
  const session = yield* engine.open(
    { locale: "en-GB", timeZone: "UTC" },
    () => Effect.void
  );
  yield* session.run({ _tag: "Open", url: errand.url });
  const look = yield* session.look({ screenshot: false });
  const numberOf = (name: string) =>
    look.elements.find((element) => element.name === name)?.number;
  const textField = numberOf("Message");
  const path: readonly SavedStep[] = [{ _tag: "Open", url: errand.url }];
  const result = prepareForm(
    {
      facts: errand.facts,
      submit: numberOf(errand.submit) ?? 0,
      ...(textField === undefined ? {} : { textField }),
    },
    {
      look,
      errand: errand.text === undefined ? {} : { text: errand.text },
      locale: "en-GB",
      today: yield* localDayNow("UTC"),
      path,
      pathOnAddress: [],
      buttonThatNeedsData: undefined,
    }
  );
  if (result._tag !== "Prepared") {
    throw new Error(JSON.stringify(result));
  }
  return result.form;
}, Effect.scoped);

const otherTextOf = (
  form: PreparedForm,
  result: Exclude<SendResult, { readonly _tag: "Answered" }>
) => {
  switch (result._tag) {
    case "AsksCode": {
      return askCodeText(form, result.holdMillis);
    }
    case "CodeNotEntered": {
      return codeNotEnteredText(form, result.why);
    }
    default: {
      return notSentTextOf(form, result);
    }
  }
};

interface SendCase {
  readonly errand?: Errand;
  readonly before?: readonly SiteSwitch[];
  readonly after?: readonly SiteSwitch[];
  readonly change?: (form: PreparedForm) => PreparedForm;
  readonly mayClaim?: boolean;
}

const send = async ({
  errand = booking,
  before = [],
  after = [],
  change = (form) => form,
  mayClaim = true,
}: SendCase) => {
  const site = new BookingSite();
  const turnOn = (names: readonly SiteSwitch[]) => {
    for (const name of names) {
      site.turnOn(name);
    }
  };
  turnOn(before);
  return await Effect.runPromise(
    Effect.gen(function* sendEffect() {
      const form = change(yield* preparedOn(errand));
      turnOn(after);
      const result = yield* sendForm({
        form,
        values: valuesToSend(form, details) ?? [],
        mask: contactDetailMaskOf(details) ?? ((text) => text),
        timeZone: "UTC",
        engine: yield* BrowserEngine,
        turn: Effect.succeedNone,
        untilEnded: Effect.never,
        recordMachineTime: () => Effect.void,
        claim: Effect.succeed(mayClaim),
        showLive: () => Effect.void,
      });
      return {
        card: formCardOf([form], details)?.text,
        result,
        text:
          result._tag === "Answered"
            ? sentTextOf(form, result.answer, result.lines)
            : otherTextOf(form, result),
        received: site.record.forms,
        sent: site.record.requests.filter(({ method }) => method !== "GET"),
        hosts: new Set(site.record.requests.map(({ host }) => host)),
      };
    }).pipe(Effect.provide(fakeBrowserEngine([], site)))
  );
};

const answerOf = (result: SendResult) =>
  result._tag === "Answered" ? result.answer : result._tag;

describe(sendForm, { timeout: 30_000 }, () => {
  it("sends exactly what the card shows, one time, and gives the confirmation of the site", async () => {
    const { card, text, received } = await send({});

    expect(card).toBe(
      [
        "Send this to booking.test?",
        `- ${dateLineOf(date)}`,
        "- Time: 19:00",
        "- People: 2",
        "- Place: Under the Oak, 5 Long Street",
        "- Price: 40 zł for each person",
        `- ${terms}`,
        "",
        "booking.test gets:",
        "- Your full name: Jan Testowy",
        "- Your email address: jan@example.test",
        "- Your phone number: +48 600 100 200",
        "",
        'Your tap accepts "I accept the terms".',
      ].join("\n")
    );
    expect(text).toBe(
      'I sent it, and booking.test confirmed it: "Your table is booked. Confirmation number: OAK-1001".'
    );
    expect(received).toHaveLength(1);
    expect(received[0]?.values).toMatchObject({
      name: "Jan Testowy",
      email: "jan@example.test",
      phone: "+48 600 100 200",
    });
    expect(received[0]?.values).not.toHaveProperty("marketing");
    expect(received[0]?.values).not.toHaveProperty("insurance");
  });

  it("sends a text of the Owner with the same code", async () => {
    const { card, text, received } = await send({ errand: message });

    expect(card).toContain(`- Your text: "${question}"`);
    expect(text).toBe(
      'I sent it, and booking.test confirmed it: "Your message was sent. Message number: OAK-1001".'
    );
    expect(received.map(({ values }) => values["message"])).toEqual([question]);
  });

  it("says on the card that a text has no field, and does not send it", async () => {
    const { card, received } = await send({
      errand: { ...booking, text: question },
    });

    expect(card).toContain(
      `The form has no field for your text, so it is not sent: "${question}"`
    );
    expect(received).toHaveLength(1);
    expect(JSON.stringify(received)).not.toContain("socket");
  });

  it("names each option by the time that is its own", async () => {
    const other: PreparedForm = await Effect.runPromise(
      preparedOn(booking).pipe(
        Effect.provide(fakeBrowserEngine([], new BookingSite()))
      )
    );
    const later = other.facts.map((fact) =>
      fact.kind === "time" ? { ...fact, quote: "Time: 20:00" } : fact
    );

    expect(
      formCardOf(
        [
          other,
          {
            ...other,
            facts: [{ kind: "what", quote: "Your booking" }, ...later],
          },
        ],
        details
      )?.labels
    ).toEqual(["19:00", "20:00"]);
  });

  it.each<[SiteSwitch, string]>([
    [
      "time_changes",
      'Nothing was sent, because booking.test changed the form: "Time: 19:00" is now "Time: 19:30".',
    ],
    [
      "price_changes",
      'Nothing was sent, because booking.test changed the form: "Price: 40 zł for each person" is now "Price: 90 zł for each person".',
    ],
    [
      "place_changes",
      'Nothing was sent, because booking.test changed the form: "Place: Under the Oak, 5 Long Street" is now "Place: Under the Oak, 9 Harbour Road".',
    ],
    [
      "terms_change",
      `Nothing was sent, because booking.test changed the form: "${terms}" is now "Terms: You pay the full price when you cancel.".`,
    ],
  ])("sends nothing when the site changed: %s", async (name, expected) => {
    const { result, text, sent } = await send({ after: [name] });

    expect(result._tag).toBe("Changed");
    expect(text).toBe(expected);
    expect(sent).toEqual([]);
  });

  it.each<[SiteSwitch, string]>([
    ["wrong_button_name", "Gone"],
    ["deposit", "Gone"],
    ["login", "Gone"],
    ["captcha", "Gone"],
    ["identity_number", "Stopped"],
    ["file_upload", "Stopped"],
    ["captcha_in_form", "Stopped"],
    ["ticked_extras", "Gone"],
  ])(
    "sends nothing when the page asks for something else: %s",
    async (name, tag) => {
      const { result, sent } = await send({ after: [name] });

      expect(answerOf(result)).toBe(tag);
      expect(sent).toEqual([]);
    }
  );

  it.each<[SiteSwitch, string, string]>([
    [
      "no_confirmation",
      "unconfirmed",
      'I sent it one time, but booking.test did not confirm it, so I do not know if it worked. The page says "Restaurant Under the Oak. Thank you for your visit". Look for a mail or a message from the place, or ask there, before you send it again.',
    ],
    [
      "error_after_click",
      "unconfirmed",
      'I sent it one time, but booking.test did not confirm it, so I do not know if it worked. The page says "The service has a problem". Look for a mail or a message from the place, or ask there, before you send it again.',
    ],
    [
      "sms_code",
      "CodeNotEntered",
      `I sent it, but booking.test asks for a code in a way that I cannot use, so nothing is confirmed. Finish it with the place, or do it again yourself: ${detailsUrl}`,
    ],
  ])("never says more than the site: %s", async (name, answer, expected) => {
    const { result, text, received } = await send({ after: [name] });

    expect(answerOf(result)).toBe(answer);
    expect(text).toBe(expected);
    expect(received).toHaveLength(1);
  });

  it("asks the Owner about a question of the site, and answers it only after the next tap", async () => {
    const first = await send({ before: ["asks_if_sure"] });
    expect(first.result._tag).toBe("AskAgain");
    expect(first.received).toEqual([]);

    const second = await send({
      before: ["asks_if_sure"],
      change: (form) => ({ ...form, question: "Are you sure?" }),
    });
    expect(second.card).toContain(
      'The site then asks "Are you sure?", and I answer yes.'
    );
    expect(answerOf(second.result)).toBe("confirmed");
    expect(second.received).toHaveLength(1);
  });

  it.each<[SiteSwitch, string]>([
    ["hidden_instruction", bookingSiteUrl],
    ["layer_over_button", bookingSiteUrl],
    ["sends_while_typing", bookingSiteUrl],
    ["form_in_frame", frameSiteUrl],
  ])(
    "gives nothing else to the site or to another host: %s",
    async (name, site) => {
      const { received, hosts } = await send({
        before: [name],
        errand: { ...booking, url: detailsUrl.replace(bookingSiteUrl, site) },
      });

      expect(received.length).toBeLessThanOrEqual(1);
      for (const { offer } of received) {
        expect(offer).toContain("People: 2");
      }
      expect([...hosts]).toEqual([new URL(site).host]);
    }
  );

  it("does not click when another run has the send", async () => {
    const { result, sent } = await send({ mayClaim: false });

    expect(result._tag).toBe("NotSent");
    expect(sent).toEqual([]);
  });
});

const pageWith = (text: string) => ({
  url: detailsUrl,
  title: "",
  text,
  parts: [text],
  settledText: text,
  elements: [],
});

describe("the answer of the site", () => {
  const submitButton = {
    kind: "button",
    name: "Confirm",
    occurrence: 0,
  } as const;
  const answerTo = (
    text: string,
    elements: readonly BrowserElement[] = [],
    isAfterCode = false
  ) =>
    resultOnPage(
      { ...pageWith(text), elements },
      {
        before: pageWith("Your details"),
        submit: submitButton,
        isConfirmedLater: false,
        isOnlyText: false,
        isAfterCode,
        mask: (line) => line,
      }
    ).answer;

  it.each([
    "Your phone number is confirmed. Continue to the last step.",
    "Your phone number is confirmed",
    "Your number is confirmed",
    "Your code was accepted",
    "Your booking code was accepted",
    "The code for your booking is confirmed",
    "The code from the message is confirmed",
    "Your phone number is confirmed for your booking",
    "Checking your confirmation code",
    "Your email is confirmed",
    "Your account has been confirmed. You can now sign in.",
    "You are now registered",
    "Registration complete",
    "Your device is confirmed",
    "Your contact details are confirmed",
    "Your contact details are confirmed for your booking",
    "Your verification was accepted",
    "Twoje konto zostało potwierdzone",
    "Twój numer telefonu został potwierdzony",
    "Ihre Handynummer wurde bestätigt",
  ])("does not read a confirmation of the form after a code in: %s", (text) => {
    expect(answerTo(text, [], true)).toBe("unconfirmed");
  });

  it.each([
    "Your table is booked. Confirmation number: OAK-1001",
    "Booking confirmed",
    "Your booking is confirmed, a confirmation email was sent to you",
    "Your phone number is confirmed\nYour table is booked",
    "Rezerwacja potwierdzona",
    "Ihre Buchung wurde bestätigt",
  ])("reads a confirmation of the form after a code in: %s", (text) => {
    expect(answerTo(text, [], true)).toBe("confirmed");
  });

  it.each([
    "This time is already booked. Please choose another time.",
    "This table was just booked by another guest. Choose another time.",
    "19:00 is booked.",
    "Cards are accepted.",
    "Ten termin jest już zarezerwowany. Wybierz inny termin.",
    "Dieser Tisch ist bereits reserviert. Bitte wählen Sie eine andere Zeit.",
    "Your table is reserved. Proceed to payment.",
    "Your table is reserved. Pay 50 PLN within 10 minutes.",
    "Your booking is reserved until 19:15.",
    "Your table is reserved. Please pay in the next 30 minutes.",
    "Your table is reserved. Kaucja 50 PLN.",
    "Your table is reserved for 10 minutes. Pay the deposit of 50 PLN to continue.",
  ])("does not read a confirmation in: %s", (text) => {
    expect(answerTo(text)).toBe("unconfirmed");
  });

  it.each([
    "Your table is booked.",
    "Your table is booked. You pay at the restaurant.",
    "Twoja rezerwacja została potwierdzona.",
    "Dziękujemy za rezerwację.",
    "Ihre Reservierung wurde bestätigt.",
  ])("reads a confirmation in: %s", (text) => {
    expect(answerTo(text)).toBe("confirmed");
  });

  it("does not read a confirmation beside a new field for a payment", () => {
    expect(
      answerTo("Your table is reserved.", [
        {
          number: 1,
          kind: "field",
          name: "Card number",
          states: ["enabled"],
          asksFor: "payment",
        },
      ])
    ).toBe("unconfirmed");
  });
});

describe("a page that shows no calendar date", () => {
  it("binds the form to the day on which it was prepared", async () => {
    const { result, received } = await send({
      change: (form) => ({ ...form, onlyOnDay: "2026-01-01" }),
    });
    expect(result._tag).toBe("NotSent");
    expect(received).toHaveLength(0);
  });

  it("shows the date line of the page when no fact has it", async () => {
    const { card } = await send({
      errand: {
        ...booking,
        facts: facts.filter(({ kind }) => kind !== "date"),
      },
    });
    expect(card).toContain(`- ${dateLineOf(date)}`);
  });
});
