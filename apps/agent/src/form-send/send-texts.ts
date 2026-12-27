import { contactDetailWords } from "../contact-details/contact-detail-names.ts";
import type { ContactDetailName } from "../contact-details/contact-detail-names.ts";
import { joinedWords, stopTexts } from "../prepared-form/form-message.ts";
import type { PreparedForm } from "../prepared-form/prepared-form.ts";
import type { FormChange } from "./form-check.ts";
import type { SendOutcomeName, SendResult } from "./send-outcome.ts";

type SentForm = Pick<PreparedForm, "host" | "url" | "text" | "facts">;

const quoted = (text: string) => `"${text}"`;

const shortText = 100;

const clipped = (text: string) =>
  text.length > shortText ? `${text.slice(0, shortText)}...` : text;

const saidOf = (lines: readonly string[]) =>
  quoted(lines.map((line) => line.replace(/[.:;,]$/u, "")).join(". "));

const changeTextOf = ({ was, now }: FormChange) => {
  if (was === undefined) {
    return `it now says ${quoted(clipped(now ?? ""))}`;
  }
  return now === undefined
    ? `${quoted(clipped(was))} is gone`
    : `${quoted(clipped(was))} is now ${quoted(clipped(now))}`;
};

const changesTextOf = (changes: readonly FormChange[]) =>
  changes.length === 0
    ? "the form is different now"
    : joinedWords(changes.map(changeTextOf));

export const sentTextOf = (
  { host, url }: SentForm,
  answer: Extract<SendResult, { readonly _tag: "Answered" }>["answer"],
  lines: readonly string[]
) => {
  switch (answer) {
    case "confirmed": {
      return lines.length === 0
        ? `I sent it, and ${host} confirmed it.`
        : `I sent it, and ${host} confirmed it: ${saidOf(lines)}.`;
    }
    case "requested": {
      return lines.length === 0
        ? `Your request is at ${host}. It is not booked until the place confirms it.`
        : `Your request is at ${host}. It is not booked until the place confirms it: ${saidOf(lines)}.`;
    }
    case "asks_code": {
      return `I sent it, but ${host} asks for a code that it sent to you, so nothing is confirmed yet. I cannot enter the code. Ask the place, or do it again yourself: ${url}`;
    }
    case "unconfirmed": {
      return [
        `I sent it one time, but ${host} did not confirm it, so I do not know if it worked.`,
        ...(lines.length === 0 ? [] : [`The page says ${saidOf(lines)}.`]),
        "Look for a mail or a message from the place, or ask there, before you send it again.",
      ].join(" ");
    }
    default: {
      return answer satisfies never;
    }
  }
};

export const doItYourselfText = ({ url }: Pick<PreparedForm, "url">) =>
  `You can do it yourself: ${url}`;

export const notSentTextOf = (
  { host, url }: SentForm,
  result: Exclude<SendResult, { readonly _tag: "Answered" }>
) => {
  switch (result._tag) {
    case "NotSent": {
      return `Nothing was sent to ${host}, because ${result.why}. ${doItYourselfText({ url })}`;
    }
    case "Stopped": {
      return `Nothing was sent to ${host}, because ${stopTexts[result.reason]}. ${doItYourselfText({ url })}`;
    }
    case "Gone": {
      return result.missing === undefined
        ? `Nothing was sent, because the form at ${host} is different now. ${doItYourselfText({ url })}`
        : `Nothing was sent, because ${host} no longer shows ${quoted(clipped(result.missing))}. ${doItYourselfText({ url })}`;
    }
    case "AskAgain": {
      return `Nothing was sent to ${host}, because ${result.why}.`;
    }
    case "Changed": {
      return `Nothing was sent, because ${host} changed the form: ${changesTextOf(result.changes)}.`;
    }
    default: {
      return result satisfies never;
    }
  }
};

export const expiredTextOf = ({ host }: Pick<PreparedForm, "host">) =>
  `I did not send the form to ${host}, because you did not tap in time.`;

export const missingDetailsTextOf = (
  { host }: Pick<PreparedForm, "host">,
  missing: readonly ContactDetailName[]
) =>
  `To send the form to ${host}, I need your ${joinedWords(missing.map((name) => contactDetailWords[name]))}.`;

export const earlierSendTextOf = (
  host: string,
  outcome: SendOutcomeName | undefined
) => {
  switch (outcome) {
    case "unconfirmed":
    case "asks_code": {
      return `I already sent a form to ${host}, and it is not confirmed. A tap now can make a second one.`;
    }
    case "confirmed":
    case "requested": {
      return `I already sent a form to ${host} for you. A tap now sends one more.`;
    }
    case "failed":
    case "changed":
    case "expired":
    case "withdrawn":
    case undefined: {
      return;
    }
    default: {
      return outcome satisfies never;
    }
  }
};

export const formCardsText = "This is ready. Nothing is sent before you tap.";

export const outcomeWords: Readonly<Record<SendOutcomeName, string>> = {
  confirmed: "sent, and the site confirmed it",
  requested: "sent as a request, and the place confirms it later",
  asks_code: "sent, but the site asks for a code, so it is not confirmed",
  unconfirmed: "sent one time, but it is not confirmed",
  failed: "nothing was sent",
  changed: "nothing was sent, because the form changed",
  expired: "nothing was sent, because the card expired",
  withdrawn: "nothing was sent, because the Owner wrote new words",
};
