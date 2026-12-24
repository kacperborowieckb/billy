import { bodyScriptHash } from "./generated/body.ts";
import { liveScriptHash } from "./generated/live.ts";
import { telegramScriptHash } from "./generated/telegram.ts";
import { policyFor } from "./network-block.ts";

export const telegramPolicy = `${policyFor([
  telegramScriptHash,
  liveScriptHash,
  bodyScriptHash,
])}; connect-src 'self'`;
