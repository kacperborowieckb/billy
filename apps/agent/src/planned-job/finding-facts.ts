import { DateTime, Option } from "effect";

import { urlsInText } from "../approval/found-urls.ts";
import { keyCoveredByTrustOf } from "../work-log/work-log-entry.ts";
import type { WorkLogEntry } from "../work-log/work-log-entry.ts";

const datePattern = /\b\d{4}-\d{2}-\d{2}\b/gu;

const numberPattern = /\d+(?:\.\d+)?/gu;

const hostPattern = /^[\d.a-z-]+$/u;

const hostOf = (url: string) => {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  return parsed !== undefined &&
    /^https?:$/u.test(parsed.protocol) &&
    hostPattern.test(parsed.hostname)
    ? [parsed.hostname]
    : [];
};

const isRealDate = (date: string) =>
  Option.isSome(DateTime.make(`${date}T00:00:00Z`));

const unique = <Value>(values: readonly Value[]) => [...new Set(values)];

const datesIn = (text: string) =>
  unique(text.match(datePattern) ?? []).filter(isRealDate);

const numbersIn = (text: string) =>
  unique(
    (text.replaceAll(datePattern, " ").match(numberPattern) ?? []).map(Number)
  ).filter((value) => Number.isFinite(value));

const withoutUrls = (text: string, urls: readonly string[]) => {
  let rest = text;
  for (const url of urls) {
    rest = rest.replaceAll(url, " ");
  }
  return rest;
};

export const findingFactsOf = (
  entry: Pick<WorkLogEntry, "findingKey" | "isCorrected" | "text" | "trust">
) => {
  const found = entry.text ?? "";
  const key = keyCoveredByTrustOf(entry);
  const urls = urlsInText(found);
  const plainText = withoutUrls(found, urls);
  return {
    hosts: unique(urls.flatMap(hostOf)),
    dates: datesIn(plainText),
    numbers: numbersIn(plainText),
    ...(entry.trust.trustLevel === "owner"
      ? { text: found, ...(key === null ? {} : { key }) }
      : {}),
  };
};
