import { Option, Schema } from "effect";
import type { Effect } from "effect";

import type { BrowserStep } from "../browser/browser-step.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { PendingToolCall } from "../model-gateway/model-step.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import { PageUrl } from "../page-read/page-url.ts";
import { maxCommentCharacters } from "./comment-length.ts";

const element = Schema.Int.pipe(
  Schema.annotate({
    description: "The number of the element in the page as it is now.",
  })
);

const note = Schema.optionalKey(
  Schema.String.pipe(
    Schema.annotate({
      description:
        "One short line for your next steps: what this page showed that matters, and what this step is for. You see only the page as it is now and these notes.",
    })
  )
);

const show = Schema.optionalKey(
  Schema.String.pipe(
    Schema.annotate({
      description: `Give it to show the person a picture of the page as it is now, before this step runs. The text is a short comment under the picture that says what it shows, at most ${maxCommentCharacters} characters, in the language of the goal. Code adds the link of the page.`,
    })
  )
);

const sends = Schema.optionalKey(
  Schema.Boolean.pipe(
    Schema.annotate({
      description:
        "Give true when this click sends, books, orders, or confirms something for the person. Code then stops the task there, and the person does this step.",
    })
  )
);

const FinishInput = Schema.Struct({
  result: Schema.Literals(["found", "not_found", "blocked"]),
  quotes: Schema.Array(Schema.String).pipe(
    Schema.annotate({
      description:
        "For found: the parts of the page that hold the answer, copied exactly from the page as it is now, each one short. Leave the list empty only when the pictures are the whole answer. Give parts that stand apart on the page as separate quotes, such as a day and a time in a calendar. Otherwise an empty list.",
    })
  ),
  answer: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "For found: the answer in short sentences that say which quotes belong together, such as which time is on which day at which doctor. Take each number from the quotes, exactly as they show it. Leave it out when the pictures are the whole answer.",
      })
    )
  ),
  show,
});

interface StepMove {
  readonly _tag: "Step";
  readonly step: BrowserStep;
  readonly sends?: true;
  readonly note?: string;
  readonly show?: string;
}

export type BrowserMove =
  | StepMove
  | ({ readonly _tag: "Finish" } & typeof FinishInput.Type);

interface MoveDefinition {
  readonly tool: AgentTools[string];
  readonly moveOf: (input: string) => Option.Option<BrowserMove>;
}

const moveDefinition = <Input>(
  description: string,
  inputSchema: Schema.Codec<Input, unknown>,
  moveOf: (input: Input) => BrowserMove
): MoveDefinition => ({
  tool: outcomeTool({
    description,
    inputSchema: effectInputSchema(inputSchema),
  }),
  moveOf: (input) =>
    Schema.decodeUnknownOption(Schema.fromJsonString(inputSchema))(input).pipe(
      Option.map(moveOf)
    ),
});

const shortLineOf = (text = "") => {
  const line = text.trim().slice(0, maxCommentCharacters);
  return line === "" ? undefined : line;
};

const noteOf = (text: string | undefined) => {
  const line = shortLineOf(text);
  return line === undefined ? {} : { note: line };
};

const showOf = (text: string | undefined) => {
  const line = shortLineOf(text);
  return line === undefined ? {} : { show: line };
};

const stepOf = (
  step: BrowserStep,
  remarks: { readonly note?: string; readonly show?: string }
): StepMove => ({
  _tag: "Step",
  step,
  ...noteOf(remarks.note),
  ...showOf(remarks.show),
});

const moves: Readonly<Record<string, MoveDefinition>> = {
  open_page: moveDefinition(
    "Open a page by its address. After you saw a page, only the start page and pages that you already saw can be opened this way: use a link for each other page.",
    Schema.Struct({ url: PageUrl, note, show }),
    (input) => stepOf({ _tag: "Open", url: input.url }, input)
  ),
  click: moveDefinition(
    "Click a link, a button, a checkbox, or a radio button.",
    Schema.Struct({ element, sends, note, show }),
    (input) => ({
      ...stepOf({ _tag: "Click", element: input.element }, input),
      ...(input.sends === true ? { sends: true } : {}),
    })
  ),
  type_text: moveDefinition(
    "Replace the text of a field. The field needs no click before. A date field takes the form 2026-12-31, and a time field the form 18:30.",
    Schema.Struct({ element, text: Schema.String, note, show }),
    (input) =>
      stepOf({ _tag: "Type", element: input.element, text: input.text }, input)
  ),
  choose_option: moveDefinition(
    "Choose one option of a select by its exact name.",
    Schema.Struct({ element, option: Schema.String, note, show }),
    (input) =>
      stepOf(
        { _tag: "Choose", element: input.element, option: input.option },
        input
      )
  ),
  scroll: moveDefinition(
    "Scroll the page, for a page that loads more content when a person scrolls.",
    Schema.Struct({ direction: Schema.Literals(["down", "up"]), note, show }),
    (input) => stepOf({ _tag: "Scroll", direction: input.direction }, input)
  ),
  go_back: moveDefinition(
    "Go back to the page before this one.",
    Schema.Struct({ note, show }),
    (input) => stepOf({ _tag: "Back" }, input)
  ),
  finish: moveDefinition(
    "End the task. Use found when the page as it is now holds the answer or shows what the person wants to see, not_found when the site does not have it, and blocked when the site refuses you or asks you to prove that you are a person.",
    FinishInput,
    ({ show: comment, ...input }) => ({
      _tag: "Finish",
      ...input,
      ...showOf(comment),
    })
  ),
};

export const browserMoveTools: AgentTools = Object.fromEntries(
  Object.entries(moves).map(([name, { tool }]) => [name, tool])
);

export const browserMoveOf = (
  call: PendingToolCall | undefined
): Option.Option<BrowserMove> =>
  call === undefined || !Object.hasOwn(moves, call.name)
    ? Option.none()
    : (moves[call.name]?.moveOf(call.input) ?? Option.none());

export type NextMove<View, Failure> = (
  view: View
) => Effect.Effect<Option.Option<BrowserMove>, Failure>;
