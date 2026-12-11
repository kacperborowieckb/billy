import { Option, Schema } from "effect";

import type { ToolReadResult } from "../model-gateway/script-read.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";

const decodeJsonText = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Json)
);

export const serviceReadResultOf = (text: string, structured: unknown) => ({
  text,
  data: structured ?? Option.getOrNull(decodeJsonText(text)),
});

export const scriptReadOfOutcome = (
  outcome: McpCallOutcome
): ToolReadResult => {
  switch (outcome._tag) {
    case "Result": {
      return outcome.isError
        ? { status: "failed", kind: "service_error" }
        : {
            status: "ok",
            ...serviceReadResultOf(outcome.text, outcome.structured),
          };
    }
    case "InputRequired": {
      return { status: "needs_owner" };
    }
    default: {
      return {
        status: "failed",
        kind:
          outcome.reason === "definition_changed" ? "failed" : outcome.reason,
      };
    }
  }
};

export const scriptReadOfNotReady = (
  state: string | undefined
): ToolReadResult => ({
  status: "failed",
  kind: state === "needs_sign_in" ? "needs_sign_in" : "not_connected",
});
