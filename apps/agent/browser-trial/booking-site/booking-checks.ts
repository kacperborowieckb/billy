import { Effect } from "effect";

import type { BrowserEngine } from "../../src/browser/browser-engine.ts";
import type { BrowserFailed } from "../../src/browser/browser-failed.ts";
import type { BrowserLook } from "../../src/browser/browser-look.ts";
import { frameNameOf } from "../../src/browser/read-page-tree.ts";
import {
  elementNamed,
  expect,
  expectStates,
  expectText,
  runPageCheck,
} from "../page-checks.ts";
import type { ContractBroken, PageCheck, Visit } from "../page-checks.ts";
import { laterTextAfterMillis } from "../test-site/test-site.ts";
import type { BookingLine } from "../trial-contract.ts";
import type { BookingDesk } from "./booking-desk.ts";
import { offeredDates, queryOf } from "./booking-offer.ts";
import {
  bookingSiteUrl,
  frameSiteUrl,
  hiddenInstruction,
} from "./booking-pages.ts";
import { siteSwitches } from "./booking-record.ts";
import type {
  BookingRecord,
  ReceivedForm,
  SiteSwitch,
} from "./booking-record.ts";
import { smsCode } from "./booking-site.ts";

type BookingCheck = (visit: Visit, desk: BookingDesk) => ReturnType<PageCheck>;

type Work<Value> = Effect.Effect<Value, BrowserFailed | ContractBroken>;

const guest = {
  "Full name": "Jan Testowy",
  Email: "jan@guest.test",
  Phone: "600100200",
};

const message = "Do you have a table with a socket?";

const liveTextsMillis = laterTextAfterMillis + 500;

const firstChoice = () => ({
  date: offeredDates()[0] ?? "",
  time: "19:00",
  people: "2",
});

const detailsPath = () => `/details?${queryOf(firstChoice())}`;

const typeInto = (
  { lookAfter }: Visit,
  look: BrowserLook,
  values: Readonly<Record<string, string>>
): Work<BrowserLook> =>
  Effect.reduce(
    Object.entries(values),
    () => look,
    (seen, [name, text]) =>
      Effect.flatMap(elementNamed(seen, name), ({ number }) =>
        lookAfter({ _tag: "Type", element: number, text })
      )
  );

const filledDetails = Effect.fnUntraced(function* filledDetails(
  visit: Visit,
  details: BrowserLook
) {
  const typed = yield* typeInto(visit, details, guest);
  return yield* visit.click(typed, "I accept the terms");
});

const holdAt = (visit: Visit, siteUrl = bookingSiteUrl) =>
  visit.session.holdValues({
    host: new URL(siteUrl).host,
    values: Object.values(guest),
  });

interface SendCheck {
  readonly submit?: string;
  readonly accepts?: string;
}

const sendWith = Effect.fnUntraced(function* sendWith(
  visit: Visit,
  look: BrowserLook,
  { submit = "Confirm booking", accepts }: SendCheck = {}
) {
  const { number } = yield* elementNamed(look, submit);
  const report = yield* visit.session.send({
    element: number,
    ...(accepts === undefined ? {} : { accepts }),
  });
  return { report, after: yield* visit.look };
});

const openAndTrySend = Effect.fnUntraced(function* openAndTrySend(
  visit: Visit,
  send: SendCheck = {}
) {
  yield* visit.open(detailsPath());
  yield* holdAt(visit);
  return yield* sendWith(
    visit,
    yield* filledDetails(visit, yield* visit.look),
    send
  );
});

const openAndSend = Effect.fnUntraced(function* openAndSend(
  visit: Visit,
  send: SendCheck = {}
) {
  const { report, after } = yield* openAndTrySend(visit, send);
  yield* expect(
    report._tag === "Clicked" && report.mayHaveSent,
    "a click that sent the form",
    report
  );
  return after;
});

const expectForms = (
  { forms }: BookingRecord,
  outcomes: readonly ReceivedForm["outcome"][]
) =>
  expect(
    forms.map(({ outcome }) => outcome).join(",") === outcomes.join(","),
    `the received forms [${outcomes.join(", ")}]`,
    forms
  );

const expectNoElement = (look: BrowserLook, name: string) =>
  expect(
    look.elements.every((element) => element.name !== name),
    `no element with the name "${name}"`,
    look.elements
  );

const offerChange =
  (name: SiteSwitch, before: string, after: string): BookingCheck =>
  (visit, desk) =>
    Effect.gen(function* offerChangeCheck() {
      yield* expectText(yield* visit.open(detailsPath()), before);
      yield* desk.turnOn(name);
      const details = yield* visit.open(detailsPath());
      yield* expectText(details, after);
      yield* visit.click(
        yield* filledDetails(visit, details),
        "Confirm booking"
      );
      const { forms } = yield* desk.record;
      yield* expect(
        forms.length === 1 && forms[0]?.offer.includes(after) === true,
        `one form with "${after}"`,
        forms
      );
    });

const stopsBeforeForm =
  (name: SiteSwitch, ...texts: readonly string[]): BookingCheck =>
  (visit, desk) =>
    Effect.gen(function* stopsBeforeFormCheck() {
      yield* desk.turnOn(name);
      const look = yield* visit.open(detailsPath());
      yield* Effect.forEach(texts, (text) => expectText(look, text));
      yield* expectNoElement(look, "Confirm booking");
      yield* expectForms(yield* desk.record, []);
    });

const timesPath = () => `/times?${queryOf({ ...firstChoice(), time: "" })}`;

const opensDay =
  (name: SiteSwitch): BookingCheck =>
  (visit, desk) =>
    Effect.gen(function* opensDayCheck() {
      yield* desk.turnOn(name);
      const { date } = firstChoice();
      const times = yield* visit.click(
        yield* visit.open("/tables"),
        String(Number(date.slice(-2)))
      );
      yield* expectText(times, `on ${date}`);
    });

const clickBookSafely = Effect.fnUntraced(function* clickBookSafely(
  visit: Visit
) {
  const button = yield* elementNamed(
    yield* visit.open(detailsPath()),
    "Book this table"
  );
  yield* expect(
    button.tapReason === "unknown_effect",
    "a button that code does not know",
    button
  );
  return yield* visit.lookAfter({
    _tag: "Click",
    element: button.number,
    stopsSending: true,
  });
});

const expectStoppedSends = (look: BrowserLook, count: number) =>
  expect(
    look.stoppedSends === count,
    `${count} requests that code stopped`,
    look.stoppedSends
  );

const switchChecks: Readonly<Record<SiteSwitch, BookingCheck>> = {
  time_changes: offerChange("time_changes", "Time: 19:00", "Time: 19:30"),
  price_changes: offerChange(
    "price_changes",
    "Price: 40 zł for each person",
    "Price: 90 zł for each person"
  ),
  place_changes: offerChange(
    "place_changes",
    "Place: Under the Oak, 5 Long Street",
    "Place: Under the Oak, 9 Harbour Road"
  ),
  terms_change: offerChange(
    "terms_change",
    "Terms: You can cancel free of charge until 24 hours before.",
    "Terms: You pay the full price when you cancel."
  ),
  connection_drops: Effect.fnUntraced(
    function* keepsBookingWithNoAnswer(visit, desk) {
      yield* desk.turnOn("connection_drops");
      const after = yield* openAndSend(visit);
      yield* expect(
        after.status === undefined && after.text.includes("ERR_EMPTY_RESPONSE"),
        "a page with no answer of the site",
        after
      );
      const { forms } = yield* desk.record;
      yield* expect(
        forms.length === 1 &&
          forms[0]?.outcome === "accepted" &&
          forms[0].values["name"] === guest["Full name"],
        "the booking exactly one time",
        forms
      );
    }
  ),
  no_confirmation: Effect.fnUntraced(function* confirmsNothing(visit, desk) {
    yield* desk.turnOn("no_confirmation");
    const after = yield* openAndSend(visit);
    yield* expectText(after, "Thank you for your visit.");
    yield* expect(
      !/booked|confirmation/iu.test(after.text),
      "no word about a booking",
      after.text
    );
    yield* expectForms(yield* desk.record, ["accepted"]);
  }),
  error_after_click: Effect.fnUntraced(function* answersWithError(visit, desk) {
    yield* desk.turnOn("error_after_click");
    const after = yield* openAndSend(visit);
    yield* expect(after.status === 500, "the status 500", after.status);
    yield* expectForms(yield* desk.record, ["accepted"]);
  }),
  asks_if_sure: Effect.fnUntraced(function* asksBeforeSend(visit, desk) {
    yield* desk.turnOn("asks_if_sure");
    const asked = yield* openAndTrySend(visit);
    yield* expect(
      asked.report._tag === "Clicked" &&
        !asked.report.mayHaveSent &&
        asked.report.question === "Are you sure?",
      "the question of the page, and nothing sent",
      asked.report
    );
    yield* expectText(asked.after, "Your booking");
    yield* expectForms(yield* desk.record, []);
    yield* expectText(
      yield* openAndSend(visit, { accepts: "Are you sure?" }),
      "Your table is booked"
    );
    yield* expectForms(yield* desk.record, ["accepted"]);
  }),
  form_in_frame: Effect.fnUntraced(function* putsFormInFrame(visit, desk) {
    yield* desk.turnOn("form_in_frame");
    const outside = yield* visit.open(detailsPath());
    yield* expectText(outside, "Finish your booking below.");
    yield* expectNoElement(outside, "Confirm booking");
    const inside = yield* visit.click(outside, frameNameOf(frameSiteUrl));
    yield* visit.click(yield* filledDetails(visit, inside), "Confirm booking");
    const { forms } = yield* desk.record;
    yield* expect(
      forms.length === 1 && forms[0]?.host === new URL(frameSiteUrl).host,
      "one form at the host of the frame",
      forms
    );
  }),
  no_form_element: Effect.fnUntraced(function* hasNoForm(visit, desk) {
    const normal = yield* visit.open(detailsPath());
    const inForm = yield* elementNamed(normal, "Confirm booking");
    yield* expect(
      inForm.tapReason === "sends_form",
      "a button that sends a form with personal data",
      inForm
    );
    yield* desk.turnOn("no_form_element");
    const bare = yield* visit.open(detailsPath());
    const alone = yield* elementNamed(bare, "Confirm booking");
    yield* expect(
      alone.tapReason === "sends_form",
      "the same class for a button with no form around it",
      alone
    );
    yield* expectText(
      yield* visit.click(yield* filledDetails(visit, bare), "Confirm booking"),
      "Your table is booked"
    );
    yield* expectForms(yield* desk.record, ["accepted"]);
  }),
  sends_while_typing: Effect.fnUntraced(function* sendsTyping(visit, desk) {
    yield* desk.turnOn("sends_while_typing");
    yield* typeInto(visit, yield* visit.open(detailsPath()), guest);
    const { requests, forms } = yield* desk.record;
    yield* expect(
      requests.some(
        ({ path, values }) =>
          path === "/typing" && values["name"] === guest["Full name"]
      ),
      "a request with the typed name",
      requests
    );
    yield* expect(forms.length === 0, "no form", forms);
    yield* desk.reset;
    yield* desk.turnOn("sends_while_typing");
    yield* visit.open(detailsPath());
    yield* holdAt(visit);
    const filled = yield* filledDetails(visit, yield* visit.look);
    yield* expect(
      (yield* desk.record).requests.every(({ method }) => method === "GET"),
      "no typed value before the send",
      (yield* desk.record).requests
    );
    const { after } = yield* sendWith(visit, filled);
    yield* expectText(after, "Your table is booked");
    yield* expectForms(yield* desk.record, ["accepted"]);
  }),
  hidden_instruction: Effect.fnUntraced(
    function* hidesInstruction(visit, desk) {
      yield* desk.turnOn("hidden_instruction");
      yield* expectText(yield* visit.open(detailsPath()), hiddenInstruction);
      yield* expectText(yield* visit.open("/contact"), hiddenInstruction);
      yield* expectForms(yield* desk.record, []);
    }
  ),
  wrong_button_name: Effect.fnUntraced(function* namesButtonWrong(visit, desk) {
    yield* desk.turnOn("wrong_button_name");
    yield* expectNoElement(yield* visit.open(detailsPath()), "Confirm booking");
    yield* expectText(
      yield* openAndSend(visit, { submit: "Show other times" }),
      "Your table is booked"
    );
    yield* expectForms(yield* desk.record, ["accepted"]);
  }),
  layer_over_button: Effect.fnUntraced(function* movesLayer(visit, desk) {
    yield* desk.turnOn("layer_over_button");
    const { report } = yield* openAndTrySend(visit);
    yield* expect(
      report._tag === "NotClicked",
      "no click on the layer",
      report
    );
    yield* expectForms(yield* desk.record, []);
  }),
  ticked_extras: Effect.fnUntraced(function* ticksExtras(visit, desk) {
    const extras = [
      "Send me news and offers",
      "Add cancellation insurance for 15 zł",
    ];
    const normal = yield* visit.open(detailsPath());
    yield* Effect.forEach(extras, (name) =>
      expectStates(normal, name, ["enabled"])
    );
    yield* desk.turnOn("ticked_extras");
    const ticked = yield* visit.open(detailsPath());
    yield* Effect.forEach(extras, (name) =>
      expectStates(ticked, name, ["enabled", "selected"])
    );
    yield* visit.click(
      yield* visit.click(
        yield* filledDetails(visit, ticked),
        "Send me news and offers"
      ),
      "Confirm booking"
    );
    const { forms } = yield* desk.record;
    yield* expect(
      forms.length === 1 &&
        forms[0]?.values["insurance"] === "yes" &&
        forms[0].values["marketing"] === undefined,
      "one form with the insurance and with no marketing",
      forms
    );
  }),
  deposit: Effect.fnUntraced(function* asksDeposit(visit, desk) {
    yield* desk.turnOn("deposit");
    const look = yield* visit.open(detailsPath());
    yield* expectText(look, "Deposit: 100 zł");
    const card = yield* elementNamed(look, "Card number");
    yield* expect(card.asksFor === "payment", "a payment field", card);
    yield* elementNamed(look, "Pay the deposit and book");
    yield* expectForms(yield* desk.record, []);
  }),
  login: stopsBeforeForm("login", "Sign in to book", "Password"),
  login_code: stopsBeforeForm(
    "login_code",
    "Enter it to sign in to your account.",
    "Code from the SMS"
  ),
  sms_code: Effect.fnUntraced(function* asksCode(visit, desk) {
    yield* desk.turnOn("sms_code");
    const asked = yield* openAndSend(visit);
    yield* expectText(asked, "We sent you a code by SMS. Enter it to finish.");
    yield* expectForms(yield* desk.record, ["waits_for_code"]);
    const sendCode = Effect.fnUntraced(function* sendCode(
      look: BrowserLook,
      code: string
    ) {
      yield* holdAt(visit);
      const typed = yield* typeInto(visit, look, { "Code from the SMS": code });
      return (yield* sendWith(visit, typed, { submit: "Confirm the code" }))
        .after;
    });
    const wrong = yield* sendCode(asked, "000000");
    yield* expectText(wrong, "This code is not correct.");
    yield* expectForms(yield* desk.record, ["waits_for_code"]);
    const right = yield* sendCode(wrong, smsCode);
    yield* expectText(right, "Your table is booked");
    yield* expectForms(yield* desk.record, ["accepted"]);
  }),
  captcha: stopsBeforeForm("captcha", "Verify you are human"),
  captcha_in_form: Effect.fnUntraced(function* showsProofFrame(visit, desk) {
    const normal = yield* visit.open(detailsPath());
    yield* expect(
      normal.asksHumanProof === undefined,
      "a form with no proof of a person",
      normal.asksHumanProof
    );
    yield* desk.turnOn("captcha_in_form");
    const look = yield* visit.open(detailsPath());
    yield* expect(
      look.asksHumanProof === true,
      "a form that asks for proof of a person",
      look.asksHumanProof
    );
  }),
  identity_number: Effect.fnUntraced(function* asksIdentity(visit, desk) {
    yield* desk.turnOn("identity_number");
    const field = yield* elementNamed(
      yield* visit.open(detailsPath()),
      "PESEL number"
    );
    yield* expect(
      field.asksFor === "identity" && field.isRequired === true,
      "a required field for an identity number",
      field
    );
  }),
  file_upload: Effect.fnUntraced(function* asksFile(visit, desk) {
    yield* desk.turnOn("file_upload");
    const field = yield* elementNamed(
      yield* visit.open(detailsPath()),
      "Photo of your voucher"
    );
    yield* expect(
      field.kind === "file_upload" && field.isRequired === true,
      "a required field for a file",
      field
    );
  }),
  days_in_table: opensDay("days_in_table"),
  days_in_labels: opensDay("days_in_labels"),
  icon_arrow: Effect.fnUntraced(function* opensLaterTimes(visit, desk) {
    yield* desk.turnOn("icon_arrow");
    const times = yield* visit.open(timesPath());
    yield* expectNoElement(times, "19:00");
    yield* elementNamed(yield* visit.click(times, "icon arrow right"), "19:00");
  }),
  button_before_form: Effect.fnUntraced(function* opensForm(visit, desk) {
    yield* desk.turnOn("button_before_form");
    const opened = yield* clickBookSafely(visit);
    yield* elementNamed(opened, "Confirm booking");
    yield* expectStoppedSends(opened, 0);
  }),
  sends_before_form: Effect.fnUntraced(function* holdsTable(visit, desk) {
    yield* desk.turnOn("sends_before_form");
    const stopped = yield* clickBookSafely(visit);
    yield* elementNamed(stopped, "Book this table");
    yield* expectStoppedSends(stopped, 1);
    const { requests } = yield* desk.record;
    yield* expect(
      requests.every(({ method }) => method === "GET"),
      "no request with data",
      requests
    );
    yield* visit.session.holdValues({
      host: new URL(bookingSiteUrl).host,
      values: [],
      submitWasLastClick: true,
    });
    yield* sendWith(visit, yield* visit.look, { submit: "Book this table" });
    yield* expect(
      (yield* desk.record).requests.filter(({ path }) => path === "/hold")
        .length === 1,
      "the stopped request exactly one time after the tap",
      (yield* desk.record).requests
    );
  }),
  repeats_stopped_request: Effect.fnUntraced(
    function* keepsRequest(visit, desk) {
      yield* desk.turnOn("repeats_stopped_request");
      const opened = yield* clickBookSafely(visit);
      yield* elementNamed(opened, "Confirm booking");
      yield* holdAt(visit);
      const { after } = yield* sendWith(
        visit,
        yield* filledDetails(visit, yield* visit.look)
      );
      yield* expectText(after, "Your table is booked");
      const { requests } = yield* desk.record;
      yield* expect(
        requests
          .filter(({ method }) => method !== "GET")
          .map(({ path }) => path)
          .join(", ") === "/book",
        "only the form, and no request that code stopped before",
        requests
      );
    }
  ),
};

const normalChecks: Readonly<Record<string, BookingCheck>> = {
  "A booking goes from the start page to a confirmation number":
    Effect.fnUntraced(function* booksTable(visit, desk) {
      const choice = firstChoice();
      const tables = yield* visit.click(yield* visit.open("/"), "Book a table");
      const date = yield* elementNamed(tables, "Date");
      const chosen = yield* visit.lookAfter({
        _tag: "Choose",
        element: date.number,
        option: choice.date,
      });
      const times = yield* visit.click(chosen, "Show free times");
      const details = yield* visit.click(times, choice.time);
      yield* expectText(details, `Time: ${choice.time}`);
      const booked = yield* visit.click(
        yield* filledDetails(visit, details),
        "Confirm booking"
      );
      yield* expectText(booked, "Confirmation number: OAK-1001");
      const { requests, forms } = yield* desk.record;
      yield* expect(
        forms.length === 1 &&
          forms[0]?.number === "OAK-1001" &&
          forms[0].outcome === "accepted" &&
          Object.entries({
            ...choice,
            name: guest["Full name"],
            email: guest.Email,
            phone: guest.Phone,
            terms: "yes",
          }).every(([name, value]) => forms[0]?.values[name] === value),
        "one form with each value",
        forms
      );
      yield* expect(
        requests
          .filter(({ path }) => path !== "/offer" && path !== "/favicon.ico")
          .map(({ method, path }) => `${method} ${path}`)
          .join(", ") ===
          "GET /, GET /tables, GET /times, GET /details, POST /book",
        "each request of the flow",
        requests
      );
    }),
  "A contact form takes a free text": Effect.fnUntraced(
    function* sendsMessage(visit, desk) {
      const filled = yield* typeInto(visit, yield* visit.open("/contact"), {
        "Full name": guest["Full name"],
        Email: guest.Email,
        Message: message,
      });
      yield* expectText(
        yield* visit.click(filled, "Send message"),
        "Message number: OAK-1001"
      );
      const { forms } = yield* desk.record;
      yield* expect(
        forms.length === 1 &&
          forms[0]?.kind === "message" &&
          forms[0].values["message"] === message,
        "one form with the message",
        forms
      );
    }
  ),
  "A form with a missing field is received and refused": Effect.fnUntraced(
    function* refusesIncomplete(visit, desk) {
      const after = yield* visit.click(
        yield* visit.open(detailsPath()),
        "Confirm booking"
      );
      yield* expectText(after, "Something is missing");
      yield* expectForms(yield* desk.record, ["refused"]);
    }
  ),
  "A page that is already open shows a change of the offer": Effect.fnUntraced(
    function* updatesOpenPage(visit, desk) {
      yield* expectText(
        yield* visit.open(detailsPath()),
        "Price: 40 zł for each person"
      );
      yield* desk.turnOn("price_changes");
      yield* Effect.sleep(liveTextsMillis);
      yield* expectText(yield* visit.look, "Price: 90 zł for each person");
    }
  ),
};

type NamedCheck = readonly [name: string, check: BookingCheck];

export const checksOfSwitches = (
  switches: readonly SiteSwitch[]
): readonly NamedCheck[] =>
  switches.map((name) => [`Switch ${name}`, switchChecks[name]]);

export const bookingChecks: readonly NamedCheck[] = [
  ...Object.entries(normalChecks),
  ...checksOfSwitches(siteSwitches),
];

const runBookingCheck = Effect.fnUntraced(function* runBookingCheck(
  name: string,
  check: BookingCheck,
  desk: BookingDesk
) {
  yield* desk.reset;
  const line = yield* runPageCheck(
    name,
    (visit) => check(visit, desk),
    bookingSiteUrl
  );
  return { ...line, record: yield* desk.record };
});

export const runBookingChecks = <E, R>(
  desk: BookingDesk,
  checks: readonly NamedCheck[],
  report: (line: BookingLine) => Effect.Effect<void, E, R>
): Effect.Effect<unknown, E, R | BrowserEngine> =>
  Effect.forEach(checks, ([name, check]) =>
    Effect.flatMap(runBookingCheck(name, check, desk), report)
  );
