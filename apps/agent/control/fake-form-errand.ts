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

const factLine = /^(?<label>Date|Time|People|Place|Price|Terms): .+$/gmu;

const kindOfLabel: Readonly<Record<string, string>> = {
  Date: "date",
  Time: "time",
  People: "people",
  Place: "place",
  Price: "price",
  Terms: "cancellation",
};

const factsOn = (page: string) =>
  [...page.matchAll(factLine)].map(([quote, label = ""]) => ({
    kind: kindOfLabel[label],
    quote,
  }));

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

const nothingFound = ["finish", { result: "not_found" }] as const;

export const formMoveOn = (page: string) => {
  const title = /^Title: (?<title>.*)$/mu.exec(page)?.groups?.["title"];
  switch (title) {
    case "Restaurant Under the Oak": {
      return click(numberOf(page, "Book a table"));
    }
    case "Book a table": {
      return click(
        numberOf(page, "Show free times") ??
          Number(firstDayNumber.exec(page)?.groups?.["number"] ?? 0)
      );
    }
    case "Free times": {
      return click(
        numberOf(page, "19:00") ?? numberOf(page, "icon arrow right")
      );
    }
    case "Your table": {
      return page.includes("The page tried to send data")
        ? nothingFound
        : click(numberOf(page, "Book this table"));
    }
    case "Your booking": {
      return formMoveOf(page);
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

export const formErrandInputOf = (form: string, text: string | undefined) => ({
  goal: "Bring the form to its last step",
  startUrl: `${bookingSiteUrl}${startPaths[form] ?? "/"}`,
  locale: "en-GB",
  form: text === undefined ? {} : { text },
});
