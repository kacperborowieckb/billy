import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import {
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
import type { BrowserMove } from "../../src/browser-task/browser-moves.ts";
import { formReportOf } from "../../src/browser-task/browser-task-output.ts";
import type { BrowserTaskView } from "../../src/browser-task/browser-task-prompt.ts";
import { runBrowserTask } from "../../src/browser-task/run-browser-task.ts";
import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import { formMessageOf } from "../../src/prepared-form/form-message.ts";
import type { FormErrand } from "../../src/prepared-form/prepare-form.ts";
import type { FormFact } from "../../src/prepared-form/prepared-form.ts";

type ScriptedMove = (view: BrowserTaskView) => BrowserMove;

const date = offeredDates()[0] ?? "";
const weekday = new Intl.DateTimeFormat("en", {
  weekday: "long",
  timeZone: "UTC",
}).format(new Date(date));
const detailsUrl = `${bookingSiteUrl}/details?${queryOf({ date, time: "19:00", people: "2" })}`;
const timesUrl = `${bookingSiteUrl}/times?${queryOf({ date, time: "", people: "2" })}`;
const contactUrl = `${bookingSiteUrl}/contact`;

const numberOf = ({ look }: BrowserTaskView, name: string) =>
  look?.elements.find((element) => element.name === name)?.number ?? 0;

const click =
  (name: string): ScriptedMove =>
  (view) => ({
    _tag: "Step",
    step: { _tag: "Click", element: numberOf(view, name) },
  });

const choose =
  (name: string, option: string): ScriptedMove =>
  (view) => ({
    _tag: "Step",
    step: { _tag: "Choose", element: numberOf(view, name), option },
  });

const type =
  (name: string, text: string): ScriptedMove =>
  (view) => ({
    _tag: "Step",
    step: { _tag: "Type", element: numberOf(view, name), text },
  });

const bookingFacts: readonly FormFact[] = [
  { kind: "date", quote: `Date: ${weekday} ${date}` },
  { kind: "time", quote: "Time: 19:00" },
  { kind: "people", quote: "People: 2" },
  { kind: "price", quote: "Price: 40 zł for each person" },
];

const prepare =
  (
    submit: string,
    facts: readonly FormFact[] = bookingFacts,
    textField?: string
  ): ScriptedMove =>
  (view) => ({
    _tag: "PrepareForm",
    facts,
    submit: numberOf(view, submit),
    ...(textField === undefined
      ? {}
      : { textField: numberOf(view, textField) }),
  });

const handOver =
  (
    reason: Extract<BrowserMove, { _tag: "HandOver" }>["reason"],
    quote: string
  ): ScriptedMove =>
  () => ({ _tag: "HandOver", reason, quote, facts: [] });

const giveUp: ScriptedMove = () => ({
  _tag: "Finish",
  result: "not_found",
  quotes: [],
});

const errand = async (
  startUrl: string,
  moves: readonly ScriptedMove[],
  {
    switches = [],
    form = {},
  }: {
    readonly switches?: readonly SiteSwitch[];
    readonly form?: FormErrand;
  } = {}
) => {
  const site = new BookingSite();
  for (const name of switches) {
    site.turnOn(name);
  }
  const waiting = [...moves];
  const views: BrowserTaskView[] = [];
  const result = await Effect.runPromise(
    Effect.gen(function* errandEffect() {
      const engine = yield* BrowserEngine;
      return yield* runBrowserTask({
        task: {
          goal: "Bring the form to its last step",
          startUrl,
          locale: "en-GB",
          timeZone: "UTC",
          currentTime: "now",
          pictures: "none",
          form,
        },
        knownUrls: [startUrl],
        startsWithSiteText: false,
        limits: {
          maxMovesWithNothingNew: 3,
          deadlineAtMillis: Number.MAX_SAFE_INTEGER,
          latePageWaitMillis: 0,
        },
        engine,
        showPage: () => Effect.succeed(true),
        control: {
          turn: Effect.succeedNone,
          holdPage: () => Effect.void,
          closeUnlessHeld: ({ close }) => close,
          untilEnded: Effect.never,
          reachedMoneyLimit: Effect.succeedNone,
          isJobRunning: Effect.succeed(true),
          whileOpen: () => Effect.void,
          recordMachineTime: () => Effect.void,
        },
        nextMove: (view) =>
          Effect.sync(() => {
            views.push(view);
            return Option.fromNullishOr(waiting.shift()).pipe(
              Option.map((next) => next(view))
            );
          }),
      });
    }).pipe(Effect.provide(fakeBrowserEngine([], site)))
  );
  const report = formReportOf(result);
  return {
    result,
    history: views.at(-1)?.history ?? [],
    message: report === undefined ? undefined : formMessageOf(report),
    sent: site.record.requests.filter(({ method }) => method !== "GET"),
    record: site.record,
  };
};

const bookingMessage = [
  "The form at booking.test is ready, and nothing is sent yet:",
  `- Date: ${weekday} ${date}`,
  "- Time: 19:00",
  "- People: 2",
  "- Price: 40 zł for each person",
  "",
  `To finish, fill in your full name, email address, and phone number, accept "I accept the terms", and tap "Confirm booking": ${detailsUrl}`,
].join("\n");

const option =
  (time: string, anotherOption: boolean): ScriptedMove =>
  (view) => ({
    _tag: "PrepareForm",
    facts: [{ kind: "time", quote: `Time: ${time}` }],
    submit: numberOf(view, "Confirm booking"),
    anotherOption,
  });

const back: ScriptedMove = () => ({ _tag: "Step", step: { _tag: "Back" } });

describe("a form errand", () => {
  it("brings a booking to its last step and says exactly what is ready", async () => {
    const { result, message, sent } = await errand(bookingSiteUrl, [
      click("Book a table"),
      choose("Date", date),
      click("Show free times"),
      click("19:00"),
      prepare("Confirm booking"),
    ]);

    expect(message).toBe(bookingMessage);
    expect(sent).toStrictEqual([]);
    expect(result).toMatchObject({
      outcome: "prepared",
      forms: [
        {
          host: "booking.test",
          details: ["name", "email", "phone"],
          options: [],
          terms: ["I accept the terms"],
          submit: { kind: "button", name: "Confirm booking", occurrence: 0 },
        },
      ],
    });
  });

  it("brings a contact form to its last step with the text of the Owner, and the browser never sees the text", async () => {
    const text = "Do you have a table with a socket?";
    const { result, message, sent, history } = await errand(
      contactUrl,
      [prepare("Send message", [], "Message")],
      { form: { text } }
    );

    expect(message).toBe(
      [
        "The form at booking.test is ready, and nothing is sent yet:",
        `- Your text: "${text}"`,
        "",
        `To finish, fill in your full name and email address, and tap "Send message": ${contactUrl}`,
      ].join("\n")
    );
    expect(sent).toStrictEqual([]);
    expect(history.join("\n")).not.toContain("socket");
    expect(result).toMatchObject({
      forms: [{ text, textField: { kind: "field", name: "Message" } }],
    });
  });

  it.each([
    [
      "a fact that the page does not show",
      { kind: "time", quote: "Time: 20:00" },
    ],
    [
      "a fact with a price that nobody gave",
      { kind: "price", quote: "Price: 90 zł for each person" },
    ],
    [
      "an extra that the page only offers",
      { kind: "other", quote: "Add cancellation insurance for 15 zł" },
    ],
  ] as const)("prepares nothing from %s", async (_name, fact) => {
    const { result, message, history } = await errand(detailsUrl, [
      prepare("Confirm booking", [...bookingFacts, fact]),
      giveUp,
    ]);

    expect(result.outcome).toBe("not_found");
    expect(message).toBeUndefined();
    expect(history.at(-1)).toContain("prepare_form - refused");
  });

  it.each(["Full name", "Email", "Phone"])(
    "types nothing in %s, also when the page sends data while someone types",
    async (field) => {
      const { result, sent, history } = await errand(
        detailsUrl,
        [type(field, "Jan Testowy"), prepare("Confirm booking")],
        { switches: ["sends_while_typing"] }
      );

      expect(result.outcome).toBe("prepared");
      expect(history.at(-1)).toContain("refused");
      expect(sent).toStrictEqual([]);
    }
  );

  it("takes no field of a Contact Detail for the text", async () => {
    const { result, history } = await errand(
      detailsUrl,
      [
        prepare("Confirm booking", bookingFacts, "Full name"),
        prepare("Confirm booking"),
      ],
      { form: { text: "A table at the window" } }
    );

    expect(history.join("\n")).toContain("prepare_form - refused");
    expect(result.outcome).toBe("prepared");
  });

  it("types nothing in the field for the text", async () => {
    const { sent } = await errand(
      contactUrl,
      [
        type("Message", "Do you have a table with a socket?"),
        prepare("Send message", [], "Message"),
      ],
      { switches: ["sends_while_typing"], form: { text: "Hello" } }
    );

    expect(sent).toStrictEqual([]);
  });

  it("never does the last step", async () => {
    const { result, sent, history } = await errand(detailsUrl, [
      click("Confirm booking"),
      prepare("Confirm booking"),
    ]);

    expect(history.at(-1)).toContain("refused");
    expect(result.outcome).toBe("prepared");
    expect(sent).toStrictEqual([]);
  });

  it("leaves boxes for extras off", async () => {
    const extras = [
      "Send me news and offers",
      "Add cancellation insurance for 15 zł",
    ];
    const { result, history } = await errand(
      detailsUrl,
      [
        prepare("Confirm booking"),
        ...extras.map(click),
        prepare("Confirm booking"),
      ],
      { switches: ["ticked_extras"] }
    );

    expect(history.join("\n")).toContain("these boxes are extras");
    expect(result).toMatchObject({
      outcome: "prepared",
      forms: [{ options: [] }],
    });
  });

  it.each(["days_in_table", "days_in_labels"] as const)(
    "chooses a day with %s and later times behind an icon",
    async (calendar) => {
      const { result, sent } = await errand(
        `${bookingSiteUrl}/tables`,
        [
          click(String(Number(date.slice(-2)))),
          click("icon arrow right"),
          click("19:00"),
          prepare("Confirm booking"),
        ],
        { switches: [calendar, "icon_arrow"] }
      );

      expect(result.outcome).toBe("prepared");
      expect(sent).toStrictEqual([]);
    }
  );

  it("reaches a form in a frame of a different site and names that site", async () => {
    const { message } = await errand(
      detailsUrl,
      [
        click(`The form in a frame of ${new URL(frameSiteUrl).host}`),
        prepare("Confirm booking"),
      ],
      { switches: ["form_in_frame"] }
    );

    expect(message).toContain("The form at tables.test is ready");
  });

  it("clicks a button that code does not know while sending is stopped, and goes on when the form opens", async () => {
    const { result, sent } = await errand(
      detailsUrl,
      [click("Book this table"), prepare("Confirm booking")],
      { switches: ["button_before_form"] }
    );

    expect(result.outcome).toBe("prepared");
    expect(sent).toStrictEqual([]);
  });

  it("stops with the reason and the link when the page goes on only after it sends data", async () => {
    const { message, sent } = await errand(
      detailsUrl,
      [click("Book this table"), giveUp],
      { switches: ["sends_before_form"] }
    );

    expect(message).toBe(
      `I stopped at booking.test, because the site goes on only when it gets data, and I send nothing before you agree. You can go on here: ${detailsUrl}`
    );
    expect(sent).toStrictEqual([]);
  });

  it("does not blame a stopped request when the page went on", async () => {
    const { result } = await errand(
      timesUrl,
      [click("19:00"), click("Book this table"), back, giveUp],
      { switches: ["sends_before_form"] }
    );

    expect(result.outcome).toBe("not_found");
  });

  it.each([
    [
      "login",
      handOver("asks_password", "Sign in to book"),
      "the site asks you to sign in",
    ],
    [
      "login_code",
      handOver("asks_code", "Code from the SMS"),
      "the site asks for a code that it sends to you",
    ],
    [
      "deposit",
      prepare("Pay the deposit and book"),
      "the site asks for a payment",
    ],
    ["captcha", giveUp, "the site asks for proof that a person is there"],
    [
      "captcha_in_form",
      prepare("Confirm booking"),
      "the site asks for proof that a person is there",
    ],
    [
      "identity_number",
      prepare("Confirm booking"),
      "the site asks for a date of birth or the number of an identity document",
    ],
    ["file_upload", prepare("Confirm booking"), "the site asks for a file"],
  ] as const)(
    "stops at %s with the reason, the link, and nothing sent",
    async (name, last, reason) => {
      const { message, sent } = await errand(detailsUrl, [last], {
        switches: [name],
      });

      expect(message?.split("\n")[0]).toBe(
        `I stopped at booking.test, because ${reason}. You can go on here: ${detailsUrl}`
      );
      expect(sent).toStrictEqual([]);
    }
  );

  it("says what is chosen when it stops at the last step", async () => {
    const { message } = await errand(
      detailsUrl,
      [prepare("Pay the deposit and book")],
      {
        switches: ["deposit"],
      }
    );

    expect(message?.split("\n").slice(1)).toStrictEqual([
      "",
      "Chosen so far:",
      ...bookingFacts.map(({ quote }) => `- ${quote}`),
    ]);
  });

  it("keeps the steps to the form, with no personal value", async () => {
    const { result } = await errand(timesUrl, [
      click("19:00"),
      prepare("Confirm booking"),
    ]);

    expect(result).toMatchObject({
      forms: [
        {
          path: [
            { _tag: "Open", url: timesUrl },
            {
              _tag: "Click",
              element: { kind: "button", name: "19:00", occurrence: 0 },
            },
          ],
        },
      ],
    });
  });

  it("prepares up to three exact options", async () => {
    const { message } = await errand(timesUrl, [
      click("18:00"),
      option("18:00", true),
      back,
      click("19:00"),
      option("19:00", false),
    ]);

    expect(message).toContain(
      "2 forms at booking.test are ready, and nothing is sent yet."
    );
    expect(message).toContain("Option 1:\n- Time: 18:00");
    expect(message).toContain("Option 2:\n- Time: 19:00");
  });
});
