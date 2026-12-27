import { bookingSiteUrl } from "../browser-trial/booking-site/booking-pages.ts";

export const formSystemOpening = "You bring a form on a public website";

const startPaths: Readonly<Record<string, string>> = {
  booking: "/",
  contact: "/contact",
};

const frameName = "The form in a frame of tables.test";

const extras = ["Send me news and offers", "Add cancellation insurance"];

const lastButtons = [
  "Confirm booking",
  "Pay the deposit and book",
  "Show other times",
];

const numberOf = (page: string, name: string) => {
  const found = new RegExp(
    String.raw`\[(?<number>\d+)(?:(?: [a-z ]+)?\] ${name}(?= \[|$)| \w+ "${name})`,
    "mu"
  ).exec(page)?.groups?.["number"];
  return found === undefined ? undefined : Number(found);
};

const click = (element = 0) => ["click", { element }] as const;

const firstDayNumber = /\[(?<number>\d+)\] \d{1,2}(?= \[|$)/mu;

const goalOn = (page: string) =>
  /^Goal: (?<goal>.*)$/mu.exec(page)?.groups?.["goal"] ?? "";

const factLine = /^(?<label>Date|Time|People|Place|Price|Terms): .+$/gmu;

const kindOfLabel: Readonly<Record<string, string>> = {
  Date: "date",
  Time: "time",
  People: "people",
  Place: "place",
  Price: "price",
  Terms: "cancellation",
};

const openPageLabel = "The page as it is now:";

const factsOn = (page: string) =>
  [...page.slice(page.indexOf(openPageLabel)).matchAll(factLine)].map(
    ([quote, label = ""]) => ({
      kind: kindOfLabel[label],
      quote,
    })
  );

const formMoveOf = (page: string) => {
  const frame = numberOf(page, frameName);
  if (frame !== undefined) {
    return click(frame);
  }
  const selectedExtra = extras.find((name) =>
    new RegExp(String.raw`\d+ checkbox "${name}[^"]*" \(selected\)`, "u").test(
      page
    )
  );
  if (selectedExtra !== undefined) {
    return click(numberOf(page, selectedExtra));
  }
  const submit = lastButtons
    .map((name) => numberOf(page, name))
    .find((number) => number !== undefined);
  return [
    "prepare_form",
    { facts: factsOn(page), submit: submit ?? 0 },
  ] as const;
};

const timeToChoose = (page: string) => {
  const held = /Time: (?<hour>\d{2}):00;/u.exec(page)?.groups?.["hour"];
  if (held === undefined) {
    return "19:00";
  }
  const hour = Number(held) + (goalOn(page).includes("one hour later") ? 1 : 0);
  return `${hour}:00`;
};

const peopleToChoose = (page: string) => {
  const held = /People: (?<count>\d);/u.exec(page)?.groups?.["count"] ?? "2";
  const people = goalOn(page).includes("three people") ? "3" : held;
  const select = numberOf(page, "People");
  return select === undefined || page.includes(`"${people}" (selected)`)
    ? undefined
    : (["choose_option", { element: select, option: people }] as const);
};

const openPageMark =
  "The page of the form that was ready is still open, with its choices.";

const startToChange = (page: string) => {
  const shown = page.slice(page.indexOf(openPageLabel));
  const hasChange =
    shown.includes(`Time: ${timeToChoose(page)}`) &&
    (!goalOn(page).includes("three people") || shown.includes("People: 3"));
  const start = /^Start page: (?<url>.*)$/mu.exec(page)?.groups?.["url"];
  return hasChange || start === undefined || !page.includes(openPageMark)
    ? undefined
    : (["open_page", { url: start }] as const);
};

const nothingFound = ["finish", { result: "not_found" }] as const;

export const formMoveOn = (page: string) => {
  const title = /^Title: (?<title>.*)$/mu.exec(page)?.groups?.["title"];
  switch (title) {
    case "Restaurant Under the Oak": {
      return click(numberOf(page, "Book a table"));
    }
    case "Book a table": {
      const people = peopleToChoose(page);
      if (people !== undefined) {
        return people;
      }
      return click(
        numberOf(page, "Show free times") ??
          Number(firstDayNumber.exec(page)?.groups?.["number"] ?? 0)
      );
    }
    case "Free times": {
      return click(
        numberOf(page, timeToChoose(page)) ?? numberOf(page, "icon arrow right")
      );
    }
    case "Your table": {
      return page.includes("The page tried to send data")
        ? nothingFound
        : click(numberOf(page, "Book this table"));
    }
    case "Your booking": {
      return startToChange(page) ?? formMoveOf(page);
    }
    case "Write to us": {
      return [
        "prepare_form",
        {
          facts: [],
          textField: numberOf(page, "Message"),
          submit:
            numberOf(page, "Send message") ??
            numberOf(page, "Show other times"),
        },
      ] as const;
    }
    case "Sign in to book": {
      return [
        "hand_over",
        { reason: "sign_in", quote: "Sign in to book", facts: [] },
      ] as const;
    }
    case "Sign in to your account": {
      return [
        "hand_over",
        { reason: "code", quote: "We sent you a code by SMS.", facts: [] },
      ] as const;
    }
    default: {
      return nothingFound;
    }
  }
};

const formErrandInputOf = (form: string, text: string | undefined) => ({
  goal: "Bring the form to its last step",
  startUrl: `${bookingSiteUrl}${startPaths[form] ?? "/"}`,
  locale: "en-GB",
  form: text === undefined ? {} : { text },
});

const formLinePattern = /^- form (?<number>\d+): (?<state>.*)$/gmu;

const newWordsPattern =
  /^New words of the Owner\. The last ready form.*\n(?<words>[^\n]+)$/mu;

const lastFormIn = (jobContext: string) => {
  const last = [...jobContext.matchAll(formLinePattern)].at(-1)?.groups;
  return {
    number: Number(last?.["number"] ?? 0),
    state: last?.["state"] ?? "",
  };
};

const finishJob = (result: unknown) => ["finish_job", { result }] as const;

const placesForm = (form: number) => finishJob([{ form }]);

const nextAfterOffer = (form: number, offered: string | undefined) => {
  if (offered === undefined) {
    return ["offer_form", { form }] as const;
  }
  if (offered.includes("complete_form_details")) {
    return ["complete_form_details", { form, fromProfile: [] }] as const;
  }
  return offered.includes("finish_job")
    ? placesForm(form)
    : (["keep_working", { notepad: "The card waits." }] as const);
};

const changeInputOf = (changes: number, jobContext: string) => ({
  goal: newWordsPattern.exec(jobContext)?.groups?.["words"] ?? "",
  locale: "en-GB",
  form: { changes },
});

export interface FakeFormJob {
  readonly jobContext: string;
  readonly form: string;
  readonly text: string | undefined;
  readonly results: readonly string[];
}

export const formJobMoveOf = ({
  jobContext,
  form,
  text,
  results,
}: FakeFormJob) => {
  const last = lastFormIn(jobContext);
  if (last.state.includes("Code told the Owner.")) {
    return placesForm(last.number);
  }
  if (last.state.startsWith("ready, not sent")) {
    return nextAfterOffer(last.number, results.at(-1));
  }
  const [browserResult, ...later] = results;
  if (browserResult === undefined) {
    return [
      "run_browser_task",
      last.number === 0
        ? formErrandInputOf(form, text)
        : changeInputOf(last.number, jobContext),
    ] as const;
  }
  const prepared = /"form":(?<number>\d+)/u.exec(browserResult)?.groups?.[
    "number"
  ];
  if (prepared === undefined) {
    return finishJob("The browser prepared no form.");
  }
  return browserResult.includes("offer_form")
    ? nextAfterOffer(Number(prepared), later.at(-1))
    : placesForm(Number(prepared));
};
