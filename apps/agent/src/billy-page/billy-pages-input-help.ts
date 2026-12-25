import { Predicate } from "effect";

import type { ChatPagesInput } from "./billy-pages-input.ts";

type PagesCall = typeof ChatPagesInput.Type;

const fieldsOfMake = [
  "request",
  "name",
  "locale",
  "layout",
  "sources",
] as const satisfies readonly (keyof PagesCall)[];

export const exampleMakeCall = {
  op: "make",
  request: "How many plants the garden has, and what the Owner wants to plant.",
  name: "Garden",
  locale: "en-GB",
  layout: "<h1>{{plants.result.value}} plants</h1><p>{{plan.words}}</p>",
  sources: [
    {
      kind: "query",
      name: "plants",
      label: "Plants",
      routineId: "<the id of the Routine>",
      query: { aggregate: "sum", field: "<a field of the Routine>" },
    },
    {
      kind: "script",
      name: "plan",
      label: "Plan",
      sources: { notes: true },
      script:
        "async function run(api) { const [note] = await api.notes({search: 'garden'}); return {values: {words: note ? note.text : ''}}; }",
    },
  ],
} satisfies PagesCall;

export const missingFieldsText = (input: unknown) => {
  if (!Predicate.isObject(input) || input["op"] !== "make") {
    return "";
  }
  const missing = fieldsOfMake.filter((field) => input[field] === undefined);
  return missing.length === 0
    ? ""
    : `op make also needs: ${missing.join(", ")}. `;
};

export const helpWithPagesInput = (input: unknown) =>
  `${missingFieldsText(input)}Correct everything in one new call. A complete call of op make has this form, with your own values: ${JSON.stringify(exampleMakeCall)}`;
