import type { ModelMessage } from "ai";
import { Option, Schema } from "effect";

import { grantOfferIdOf } from "../channels/undo-offer.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import {
  assistantPartsOf,
  isToolCall,
  toolOutputsOf,
} from "../personal-agent/tool-steps.ts";
import { callKeyOf } from "../run-tools/call-names.ts";
import { grantsOperationKey } from "./grants-tool-names.ts";

const heading = "Allowed without asking:";

const decodeListed = Schema.decodeUnknownOption(
  Schema.Struct({
    grants: Schema.Array(
      Schema.Struct({
        grantId: Schema.String,
        target: Schema.String,
        line: Schema.String,
      })
    ),
  })
);

export interface GrantList {
  readonly lines: string;
  readonly offers: readonly UndoOffer[];
}

export const grantListOfSteps = (
  steps: readonly ModelMessage[]
): Option.Option<GrantList> => {
  const outputs = toolOutputsOf(steps);
  const listed = steps
    .flatMap((message) => assistantPartsOf(message).filter(isToolCall))
    .filter((call) => callKeyOf(call) === grantsOperationKey("list"))
    .flatMap(({ toolCallId }) => {
      const output = outputs.get(toolCallId);
      return output?.type === "json"
        ? Option.toArray(decodeListed(output.value))
        : [];
    })
    .at(-1);
  return listed === undefined || listed.grants.length === 0
    ? Option.none()
    : Option.some({
        lines: [heading, ...listed.grants.map(({ line }) => line)].join("\n"),
        offers: listed.grants.map(({ grantId, target, line }) => ({
          receiptItemId: grantOfferIdOf(grantId),
          lines: [line],
          buttonTarget: target,
        })),
      });
};
