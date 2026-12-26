import type { Refusal } from "./answers.ts";

export const unprovenRefusals = {
  r2NotTurnedOn: {
    status: 403,
    code: 10_042,
    message: "Account not entitled to this feature.",
  },
  subdomainMissing: {
    status: 404,
    code: 10_007,
    message: "This account does not have a workers.dev subdomain.",
  },
} as const satisfies Record<string, Refusal>;
