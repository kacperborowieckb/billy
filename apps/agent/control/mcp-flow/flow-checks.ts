import { Effect } from "effect";

import type { FakeTelegramMessage } from "../local-fakes.ts";
import { McpFlowFailed } from "./flow-failed.ts";

export const flowCheck = (step: string, holds: boolean, detail: string) =>
  holds ? Effect.void : Effect.fail(new McpFlowFailed({ step, detail }));

export const expectText = (
  step: string,
  message: Pick<FakeTelegramMessage, "text">,
  wanted: string
) =>
  flowCheck(
    step,
    message.text.includes(wanted),
    `the message does not contain "${wanted}": ${message.text}`
  );
