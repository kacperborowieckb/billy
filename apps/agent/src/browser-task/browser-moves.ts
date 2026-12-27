import { Option, Schema } from "effect";
import type { Effect } from "effect";

import type { BrowserStep } from "../browser/browser-step.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { PendingToolCall } from "../model-gateway/model-step.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import { PageUrl } from "../page-read/page-url.ts";
import { FormFactSchema } from "../prepared-form/prepared-form.ts";
import type {
  FormFact,
  FormStopReason,
} from "../prepared-form/prepared-form.ts";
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

const FormFinishInput = Schema.Struct({
  result: Schema.Literals(["not_found", "blocked"]),
  quotes: Schema.optionalKey(
    Schema.Array(Schema.String).pipe(
      Schema.annotate({
        description:
          "For not_found: the parts of the page as it is now that show what the site has that comes closest to the goal or why the goal is not possible, such as the times that are free or the largest group. The name of a field alone says nothing. Copy each one exactly and keep it short. The person then knows what they can choose.",
      })
    )
  ),
  answer: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "For not_found: one or two short sentences that say why the site does not have it and what it has, such as which times are free or how many people one booking can have. Take each number from the page, exactly as it shows it.",
      })
    )
  ),
});

const FinishInput = Schema.Struct({
  result: Schema.Literals(["found", "not_found", "blocked"]),
  quotes: Schema.Array(Schema.String).pipe(
    Schema.annotate({
      description:
        "For found: the parts of the page that hold the answer, copied exactly from the page as it is now, each one short. Leave the list empty only when the pictures are the whole answer. Give parts that stand apart on the page as separate quotes, such as a day and a time in a calendar. For not_found: the parts that show what the site has that comes closest to the goal or why the goal is not possible, such as the times that are free or the largest group. Otherwise an empty list.",
    })
  ),
  answer: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "For found: the answer in short sentences that say which quotes belong together, such as which time is on which day at which doctor. Take each number from the quotes, exactly as they show it. Leave it out when the pictures are the whole answer. For not_found: why the site does not have it and what it has.",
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

const PrepareFormInput = Schema.Struct({
  facts: Schema.Array(FormFactSchema).pipe(
    Schema.annotate({
      description:
        "What the person gets by this form, each as exact text of the page as it is now: what it is, the date, the time, the number of people, the place, the price, and the rules for a cancellation. Leave out what the page does not show. An empty list for a form that only sends a text.",
    })
  ),
  submit: Schema.Int.pipe(
    Schema.annotate({
      description:
        "The number of the button that does the last step. Code does not click it.",
    })
  ),
  textField: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.annotate({
        description:
          "The number of the field for the text of the person, when the person has one.",
      })
    )
  ),
  laterQuote: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "Give it only when the page says that a person confirms the request later: that exact text.",
      })
    )
  ),
  anotherOption: Schema.optionalKey(
    Schema.Boolean.pipe(
      Schema.annotate({
        description:
          "Give true only when the goal leaves a real choice open and you prepare one more exact option after this one, for example a different time.",
      })
    )
  ),
});

const handOverReasons = {
  sign_in: "asks_password",
  code: "asks_code",
  payment: "asks_payment",
  identity_number: "asks_identity",
  file: "uploads_file",
  proof_of_a_person: "challenge",
} as const satisfies Record<string, FormStopReason>;

const HandOverInput = Schema.Struct({
  reason: Schema.Literals(
    Object.keys(handOverReasons) as (keyof typeof handOverReasons)[]
  ),
  quote: Schema.String.pipe(
    Schema.annotate({
      description: "The exact text of the page as it is now that asks for it.",
    })
  ),
  facts: Schema.Array(FormFactSchema).pipe(
    Schema.annotate({
      description:
        "What is chosen already, each as exact text of the page as it is now. An empty list when the page shows nothing of it.",
    })
  ),
});

export interface HandOverMove {
  readonly _tag: "HandOver";
  readonly reason: FormStopReason;
  readonly quote: string;
  readonly facts: readonly FormFact[];
}

export type PrepareFormMove = {
  readonly _tag: "PrepareForm";
} & typeof PrepareFormInput.Type;

export type BrowserMove =
  | StepMove
  | PrepareFormMove
  | HandOverMove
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

const { open_page, click, type_text, choose_option, scroll, go_back } = moves;

const formMoves = {
  open_page,
  click,
  type_text,
  choose_option,
  scroll,
  go_back,
  prepare_form: moveDefinition(
    "Hand over the form when it is at its last step: all is chosen, and only the details of the person, the terms, and the last button are left. Code checks each fact against the page.",
    PrepareFormInput,
    (input) => ({ _tag: "PrepareForm", ...input })
  ),
  hand_over: moveDefinition(
    "End the task because the page needs something that only the person can do: to sign in, to enter a code, to pay or to leave a deposit, to give a date of birth or the number of an identity document, to upload a file, or to prove that they are a person.",
    HandOverInput,
    ({ reason, ...input }) => ({
      _tag: "HandOver",
      ...input,
      reason: handOverReasons[reason],
    })
  ),
  finish: moveDefinition(
    "End the task with no form: not_found when the site does not have what the person wants, and blocked when the site refuses you.",
    FormFinishInput,
    ({ quotes = [], ...input }) => ({ _tag: "Finish", quotes, ...input })
  ),
} satisfies Readonly<Record<string, MoveDefinition | undefined>>;

const toolsOf = (
  definitions: Readonly<Record<string, MoveDefinition | undefined>>
): AgentTools =>
  Object.fromEntries(
    Object.entries(definitions).flatMap(([name, definition]) =>
      definition === undefined ? [] : [[name, definition.tool]]
    )
  );

export const browserMoveTools = toolsOf(moves);

export const formMoveTools = toolsOf(formMoves);

export const browserMoveOf = (
  call: PendingToolCall | undefined,
  { preparesForm }: { readonly preparesForm: boolean }
): Option.Option<BrowserMove> => {
  const definitions: Readonly<Record<string, MoveDefinition | undefined>> =
    preparesForm ? formMoves : moves;
  return call === undefined || !Object.hasOwn(definitions, call.name)
    ? Option.none()
    : (definitions[call.name]?.moveOf(call.input) ?? Option.none());
};

export type NextMove<View, Failure> = (
  view: View
) => Effect.Effect<Option.Option<BrowserMove>, Failure>;
