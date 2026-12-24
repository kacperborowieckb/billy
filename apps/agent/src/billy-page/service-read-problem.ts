import type { FrozenReadFailureKind } from "../mcp/frozen-read.ts";

export const serviceReadProblemOf = (
  kind: FrozenReadFailureKind,
  service: string
) => {
  switch (kind) {
    case "needs_sign_in": {
      return `${service} needs a new sign-in. Ask me for it in the chat.`;
    }
    case "insufficient_scope": {
      return `${service} needs more permission from you. Ask me for it in the chat.`;
    }
    case "not_connected": {
      return `${service} is not connected. Ask me to connect it in the chat.`;
    }
    case "definition_changed":
    case "input_unsupported":
    case "not_a_read": {
      return `${service} changed how it answers this. Ask me to make this page again.`;
    }
    case "timed_out": {
      return `${service} did not answer in time.`;
    }
    case "result_too_large": {
      return `${service} gave more than I can read here.`;
    }
    case "failed":
    case "service_error": {
      return `${service} did not give an answer now.`;
    }
    default: {
      return kind satisfies never;
    }
  }
};
