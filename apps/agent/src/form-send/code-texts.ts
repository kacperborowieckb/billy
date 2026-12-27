import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import type { CodeStop } from "./code-page.ts";
import type { SendOutcomeName } from "./send-outcome.ts";
import { doItYourselfText, pageSaysText, saidOf } from "./send-texts.ts";

type CodeForm = Pick<PreparedForm, "host" | "url">;

const millisPerMinute = 60_000;

const minutesOf = (millis: number) => {
  const minutes = Math.max(1, Math.round(millis / millisPerMinute));
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
};

export const askCodeText = ({ host }: CodeForm, holdMillis: number) =>
  `I sent it, and ${host} sent you a code to confirm it. Type the code here in the next ${minutesOf(holdMillis)}, and I enter it.`;

export const wrongCodeText = ({ host }: CodeForm, holdMillis: number) =>
  `${host} did not accept that code. Look at the newest message from it, and type the code here in the next ${minutesOf(holdMillis)}.`;

const notConfirmedText = (form: CodeForm, why: string) =>
  `${why}, so the form at ${form.host} is not confirmed. ${doItYourselfText(form)}`;

export const wrongAgainText = (form: CodeForm) =>
  notConfirmedText(form, "The site did not accept this code either");

export type CodeLoss = "in_time" | "page_closed" | "stopped" | "not_entered";

const lossTexts: Readonly<Record<CodeLoss, string>> = {
  in_time: "The code did not come in time",
  page_closed: "The page closed before I could enter the code",
  not_entered: "I could not enter the code on the page",
  stopped: "The work stopped before I had the code",
};

export const noCodeText = (form: CodeForm, loss: CodeLoss) =>
  notConfirmedText(form, lossTexts[loss]);

export const lateCodeText = (form: CodeForm) =>
  notConfirmedText(form, "That code came too late, and I did not use it");

export const unusedCodeText = (host: string) =>
  `I did not use the code that you typed for ${host}.`;

const stopTexts: Readonly<Record<CodeStop, string>> = {
  signs_in: "asks you to sign in to an account with a code",
  cannot_enter: "asks for a code in a way that I cannot use",
};

export const codeNotEnteredText = (form: CodeForm, why: CodeStop) =>
  `I sent it, but ${form.host} ${stopTexts[why]}, so nothing is confirmed. Finish it with the place, or do it again yourself: ${form.url}`;

export const answerAfterCodeText = (
  { host }: CodeForm,
  answer: Extract<SendOutcomeName, "confirmed" | "requested" | "unconfirmed">,
  lines: readonly string[]
) => {
  const said = lines.length === 0 ? "" : `: ${saidOf(lines)}`;
  switch (answer) {
    case "confirmed": {
      return `${host} took the code and confirmed it${said}.`;
    }
    case "requested": {
      return `${host} took the code. It is not booked until the place confirms it${said}.`;
    }
    case "unconfirmed": {
      return [
        `I entered the code, but ${host} did not confirm it, so I do not know if it worked.`,
        ...pageSaysText(lines),
        "Look for a mail or a message from the place, or ask there, before you send it again.",
      ].join(" ");
    }
    default: {
      return answer satisfies never;
    }
  }
};

export const codeMark = (host: string) =>
  `[code for ${host}, already taken from this message]`;

export const lateNumberMark = (host: string) =>
  `[number left out, because it can be a code for ${host} that came too late]`;

export const unclearNumberMark = (host: string) =>
  `[number left out, because it can be the code for ${host}. Send that code alone, and any other number after it]`;
