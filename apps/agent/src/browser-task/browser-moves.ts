import { Option, Schema } from "effect";
import type { Effect } from "effect";

import type { BrowserStep } from "../browser/browser-step.ts";
import { effectInputSchema, NoToolInput } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { PendingToolCall } from "../model-gateway/model-step.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import { PageUrl } from "../page-read/page-url.ts";

const element = Schema.Int.pipe(
  Schema.annotate({
    description: "The number of the element in the page as it is now.",
  })
);

const FinishInput = Schema.Struct({
  result: Schema.Literals(["found", "not_found", "blocked"]),
  quotes: Schema.Array(Schema.String).pipe(
    Schema.annotate({
      description:
        "For found: the parts of the page that hold the answer, copied exactly from the page as it is now, each one short. Otherwise an empty list.",
    })
  ),
});

export type BrowserMove =
  | { readonly _tag: "Step"; readonly step: BrowserStep }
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

const step = (browserStep: BrowserStep): BrowserMove => ({
  _tag: "Step",
  step: browserStep,
});

const moves: Readonly<Record<string, MoveDefinition>> = {
  open_page: moveDefinition(
    "Open a page by its address. After you saw a page, only the start page and pages that you already saw can be opened this way: use a link for each other page.",
    Schema.Struct({ url: PageUrl }),
    ({ url }) => step({ _tag: "Open", url })
  ),
  click: moveDefinition(
    "Click a link, a button, a checkbox, or a radio button.",
    Schema.Struct({ element }),
    (input) => step({ _tag: "Click", ...input })
  ),
  type_text: moveDefinition(
    "Replace the text of a field. A date field takes the form 2026-12-31, and a time field the form 18:30.",
    Schema.Struct({ element, text: Schema.String }),
    (input) => step({ _tag: "Type", ...input })
  ),
  choose_option: moveDefinition(
    "Choose one option of a select by its exact name.",
    Schema.Struct({ element, option: Schema.String }),
    (input) => step({ _tag: "Choose", ...input })
  ),
  scroll: moveDefinition(
    "Scroll the page, for a page that loads more content when a person scrolls.",
    Schema.Struct({ direction: Schema.Literals(["down", "up"]) }),
    (input) => step({ _tag: "Scroll", ...input })
  ),
  go_back: moveDefinition(
    "Go back to the page before this one.",
    NoToolInput,
    () => step({ _tag: "Back" })
  ),
  finish: moveDefinition(
    "End the task. Use found when the page as it is now holds the answer, not_found when the site does not have it, and blocked when the site refuses you or asks you to prove that you are a person.",
    FinishInput,
    (input) => ({ _tag: "Finish", ...input })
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
