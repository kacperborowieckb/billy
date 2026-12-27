import { setTimeout } from "node:timers/promises";

import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import {
  formErrandInputOf,
  formMoveOn,
  formSystemOpening,
} from "./fake-form-errand.ts";

type Messages = (typeof ChatCompletionBodySchema.Type)["messages"];

const browserSystemOpening = "You look something up on public websites";

const testSiteUrl = "https://site.test/test-site";

const fakeBrowserStepMillis = 1000;

const textOf = (content: unknown) =>
  typeof content === "string" ? content : JSON.stringify(content);

const isCallWith = (messages: Messages, opening: string) =>
  messages.some(
    ({ role, content }) =>
      role === "system" && textOf(content).startsWith(opening)
  );

export const pauseAtBrowserStep = async (body: unknown) => {
  if (JSON.stringify(body).includes(browserSystemOpening)) {
    await setTimeout(fakeBrowserStepMillis);
  }
};

const callOf = (id: string, name: string, input: object) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const elementNamed = (page: string, name: string) =>
  Number(
    new RegExp(`\\[(?<number>\\d+)(?:\\] ${name}$| \\w+ "${name}")`, "mu").exec(
      page
    )?.groups?.["number"] ?? 0
  );

const flatQuotePattern = /^Flat .+ zł$/mu;

const freeTableQuote =
  "Open from 12:00 to 22:00. A table for 2 is free at 19:00.";

const firstVisitQuote = "This is your first visit";

const showGoal = "Show me flats for at most 3000 zł";

const commentIn = (page: string, comment: string) =>
  page.includes(showGoal) ? { show: comment } : {};

const nextMoveOn = (page: string) => {
  if (page.includes("Title: Restaurant Under the Oak")) {
    return ["finish", { result: "found", quotes: [freeTableQuote] }] as const;
  }
  if (page.includes("Title: Order")) {
    return ["click", { element: elementNamed(page, "Continue") }] as const;
  }
  if (page.includes("Title: Where to buy")) {
    return ["click", { element: elementNamed(page, "Shop") }] as const;
  }
  if (page.includes("Title: Billy test site")) {
    return page.includes("The connection to the browser dropped.")
      ? (["finish", { result: "found", quotes: [firstVisitQuote] }] as const)
      : ([
          "click",
          { element: elementNamed(page, "Page that loses the connection") },
        ] as const);
  }
  if (!page.includes('type "3000"')) {
    return [
      "type_text",
      {
        element: elementNamed(page, "Highest price"),
        text: "3000",
        ...commentIn(page, "All flats"),
      },
    ] as const;
  }
  if (!page.includes("max-price=3000")) {
    return [
      "click",
      {
        element: elementNamed(page, "Search"),
        ...commentIn(page, "The price is set"),
      },
    ] as const;
  }
  const quote = flatQuotePattern.exec(page)?.[0];
  return [
    "finish",
    quote === undefined
      ? { result: "not_found", quotes: [] }
      : {
          result: "found",
          quotes: [quote],
          ...commentIn(page, "The flats under 3000 zł"),
        },
  ] as const;
};

export const fakeBrowserTaskMessage = (messages: Messages) => {
  const page = textOf(messages.at(-1)?.content);
  if (isCallWith(messages, formSystemOpening)) {
    const [move, form] = formMoveOn(page);
    return callOf("call-browser-1", move, form);
  }
  if (!isCallWith(messages, browserSystemOpening)) {
    return;
  }
  const [name, input] = nextMoveOn(page);
  return callOf("call-browser-1", name, input);
};

export const fakeBrowseJobMessage = (
  page: string,
  browserResult: string | undefined
) =>
  browserResult === undefined
    ? callOf("call-job-browse-1", "run_browser_task", {
        goal: "Flats for at most 3000 zł",
        startUrl: `${testSiteUrl}/${page}`,
        locale: "pl-PL",
      })
    : callOf("call-job-browse-2", "finish_job", {
        result: `The browser gave: ${browserResult.replaceAll(/\[(?:End of )?Untrusted Content[^\]]*\]/gu, "").replaceAll(String.raw`\n`, "")}`,
      });

export const fakeFormJobMessage = (
  form: string,
  text: string | undefined,
  browserResult: string | undefined
) =>
  browserResult === undefined
    ? callOf(
        "call-job-form-1",
        "run_browser_task",
        formErrandInputOf(form, text)
      )
    : callOf("call-job-form-2", "finish_job", {
        result: browserResult.includes('"form":')
          ? [{ form: 1 }]
          : "The browser prepared no form.",
      });

export const fakeShowJobMessage = (
  page: string,
  browserResult: string | undefined
) =>
  browserResult === undefined
    ? callOf("call-job-show-1", "run_browser_task", {
        goal: showGoal,
        startUrl: `${testSiteUrl}/${page}`,
        locale: "pl-PL",
        pictures: "asked",
      })
    : callOf("call-job-show-2", "finish_job", {
        result: [
          { text: "One flat fits." },
          { picture: 3, comment: "The one by the park" },
          { text: "This is how I got there:" },
          { album: [{ picture: 1 }, { picture: 2 }] },
        ],
      });
