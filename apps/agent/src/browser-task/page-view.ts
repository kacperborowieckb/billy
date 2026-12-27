import { isUsable, unusableMark } from "../browser/browser-look.ts";
import type {
  BrowserElement,
  BrowserLook,
  PagePart,
} from "../browser/browser-look.ts";
import { isClickedWithSendingStopped } from "./step-class.ts";

const shareOfPageEnd = 0.25;

const cutNote = "\n[A part of the page is cut here.]\n";

const numberMark = /\[\d+(?: [^\]\n]*)?\] ?/gu;

const stopsMark = "stops";

const carefulMark = "careful";

type WarningOf = (element: BrowserElement) => readonly string[];

const warningIn =
  (elements: readonly BrowserElement[], canStopSending: boolean): WarningOf =>
  (element) => {
    if (element.tapReason === undefined) {
      return [];
    }
    return canStopSending && isClickedWithSendingStopped(element, elements)
      ? [carefulMark]
      : [stopsMark];
  };

const quoted = (text: string) => JSON.stringify(text);

const statesText = (states: BrowserElement["states"]) => {
  const shown = states.filter((state) => state !== "enabled");
  return shown.length === 0 ? "" : ` (${shown.join(", ")})`;
};

const detailedMarkOf = (element: BrowserElement, warningOf: WarningOf) => {
  const { number, kind, name, states, value, options, asksFor } = element;
  const details = [
    `${number} ${kind} ${quoted(name)}${statesText(states)}`,
    ...(value === undefined ? [] : [`value ${quoted(value)}`]),
    ...(options === undefined
      ? []
      : [
          `options ${options
            .map(
              (option) => `${quoted(option.name)}${statesText(option.states)}`
            )
            .join(", ")}`,
        ]),
    ...(asksFor === undefined ? [] : [`asks for personal data: ${asksFor}`]),
    ...warningOf(element),
  ].join("; ");
  return `[${details}] `;
};

const plainTextOf = (text: string) =>
  text.replaceAll(unusableMark, "").replaceAll(/\s+/gu, " ").trim();

const textAfter = (
  parts: readonly PagePart[],
  index: number,
  length: number
) => {
  let text = "";
  for (
    let next = index + 1;
    next < parts.length && plainTextOf(text).length < length;
    next += 1
  ) {
    const part = parts[next];
    text += typeof part === "string" ? part : " ";
  }
  return plainTextOf(text);
};

const isClickedOnly = ({ kind }: BrowserElement) =>
  kind === "link" || kind === "button";

const markOf = (
  element: BrowserElement,
  following: string,
  warningOf: WarningOf
) => {
  const { number, kind, name, states } = element;
  if (kind === "link" && name === "") {
    return "";
  }
  const showsItsName = name !== "" && following.startsWith(plainTextOf(name));
  if (!isClickedOnly(element) || !showsItsName) {
    return detailedMarkOf(element, warningOf);
  }
  if (!isUsable(states)) {
    return "";
  }
  const notes = [
    ...(states.includes("selected") ? ["selected"] : []),
    ...warningOf(element),
  ];
  return `[${[number, ...notes].join(" ")}] `;
};

const mostAppeared = 10;

export const appearedOn = (
  look: Pick<BrowserLook, "url" | "elements">,
  before: Pick<BrowserLook, "url" | "elements"> | undefined
): readonly BrowserElement[] => {
  if (before?.url !== look.url) {
    return [];
  }
  const appeared = look.elements.filter(
    ({ kind, name, states }) =>
      name !== "" &&
      isUsable(states) &&
      !before.elements.some((old) => old.kind === kind && old.name === name)
  );
  return appeared.length > mostAppeared ? [] : appeared;
};

export const namesWithNumbers = (elements: readonly BrowserElement[]) =>
  elements
    .map(({ number, kind, name }) => `[${number} ${kind} ${quoted(name)}]`)
    .join(" ");

const cutMiddle = (text: string, maxCharacters: number) => {
  if (text.length <= maxCharacters) {
    return text;
  }
  const endCharacters = Math.floor(maxCharacters * shareOfPageEnd);
  return [
    text.slice(0, maxCharacters - endCharacters),
    text.slice(-endCharacters),
  ].join(cutNote);
};

export const pageViewOf = (
  { parts, elements }: Pick<BrowserLook, "parts" | "elements">,
  maxCharacters: number,
  canStopSending = false
) => {
  const warningOf = warningIn(elements, canStopSending);
  const byNumber = new Map(
    elements.map((element) => [element.number, element])
  );
  const view = parts
    .map((part, index) => {
      if (typeof part === "string") {
        return part;
      }
      const element = byNumber.get(part);
      return element === undefined
        ? ""
        : markOf(
            element,
            textAfter(parts, index, element.name.length),
            warningOf
          );
    })
    .join("");
  return cutMiddle(view, maxCharacters);
};

export const withoutNumberMarks = (text: string) =>
  text.replaceAll(numberMark, "");
