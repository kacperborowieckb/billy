import { Effect } from "effect";

import type { FakeTelegramMessage } from "../local-fakes.ts";
import { McpFlowFailed } from "./flow-failed.ts";

const changeLinePattern =
  /^(?:Done|Saved|Not done|Not confirmed|Undone|Adds in|Added)\b.*:/mu;

export const flowCheck = (step: string, holds: boolean, detail: string) =>
  holds ? Effect.void : Effect.fail(new McpFlowFailed({ step, detail }));

export const expectNoButtonsAndNoLines = (
  step: string,
  { text, buttons = [] }: Pick<FakeTelegramMessage, "text" | "buttons">
) =>
  flowCheck(
    step,
    buttons.length === 0 && !changeLinePattern.test(text),
    `the message is "${text}" with ${JSON.stringify(buttons)}`
  );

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
