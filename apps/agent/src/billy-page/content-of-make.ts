import { Effect } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { loadBeforeNextCallText } from "../model-gateway/invalid-input-text.ts";
import { billyPagesToolName } from "./billy-page-values.ts";
import { missingFieldsText } from "./billy-pages-input-help.ts";
import type { BillyPagesCall } from "./billy-pages-input.ts";
import { keptSourceInMakeMessage } from "./billy-pages-messages.ts";
import { factsForRefusal } from "./make-page.ts";
import type { MakingTurn, NewPage } from "./make-page.ts";
import type { ChangedSource, DeclaredSource } from "./page-source.ts";

const isDeclared = (source: ChangedSource): source is DeclaredSource =>
  source.kind !== "kept";

export const contentOfMake = Effect.fnUntraced(function* contentOfMake(
  {
    request,
    name,
    locale,
    layout,
    sources,
    servicesLeftOut = [],
    ...call
  }: BillyPagesCall,
  turn: MakingTurn
) {
  if (
    request === undefined ||
    name === undefined ||
    locale === undefined ||
    layout === undefined ||
    sources === undefined
  ) {
    const facts = yield* factsForRefusal(
      turn,
      request ?? turn.ownerWords ?? ""
    );
    const loadHint =
      turn.research === undefined
        ? loadBeforeNextCallText(billyPagesToolName)
        : "";
    return yield* new ToolFailed({
      message:
        `The page is not stored. ${missingFieldsText({ ...call, request, name, locale, layout, sources })}Take the form of each field from the definition of this tool. ${loadHint}\n${facts}`.trim(),
    });
  }
  return sources.every(isDeclared)
    ? ({
        request,
        name,
        locale,
        layout,
        sources,
        servicesLeftOut,
      } satisfies NewPage)
    : yield* new ToolFailed({ message: keptSourceInMakeMessage });
});
