import { hostilePageOnItsRoute } from "@repo/billy-page/bench/hostile-page";

import { billyPagesToolName } from "../src/billy-page/billy-page-values.ts";
import { pageMessageNeedsTextMessage } from "../src/billy-page/billy-pages-messages.ts";
import { requestSeenAsBroken } from "./fake-page-look.ts";
import { routineIdOf, toolCall } from "./fake-routine.ts";

const fakePagePrefix = "page: ";

const fakeBrokenPagePrefix = "broken page: ";

const fakeHopelessPagePrefix = "hopeless page: ";

const fakeSilentPagePrefix = "silent page: ";

const recordPagePrefixes = [
  fakePagePrefix,
  fakeBrokenPagePrefix,
  fakeHopelessPagePrefix,
  fakeSilentPagePrefix,
];

const fakePageCallPrefix = "page call: ";

const fakeHostilePageRequest = "hostile page";

export const isFakeBillyPage = (request: string) =>
  request === fakeHostilePageRequest ||
  request.startsWith(fakePageCallPrefix) ||
  recordPagePrefixes.some((prefix) => request.startsWith(prefix));

const say = (content: string) => ({ role: "assistant", content });

const recordsLayout = `<h1>{{page.name}}</h1>
<billy-number of="total.result.value" label="Total"></billy-number>
<billy-chart of="days.result.groups" x="group" kind="bar" label="Each day"><billy-series of="value" label="Total"></billy-series></billy-chart>`;

const brokenLayout = `<div style="position: relative"><h1 style="position: absolute; inset: 0 auto auto 0">{{page.name}} and all of its days</h1>
<billy-number of="total.result.value" label="Total of all days"></billy-number></div>
<billy-chart of="days.result.groups" x="group" kind="bar" label="Each day"><billy-series of="value" label="Total"></billy-series></billy-chart>`;

const recordsPageCall = (
  command: string,
  systemText: string,
  isBroken = false
) => {
  const [
    routineName = "",
    field = "",
    layout = isBroken ? brokenLayout : recordsLayout,
  ] = command.split("|");
  const routineId = routineIdOf(systemText, routineName);
  if (routineId === undefined) {
    return say("I do not know this Routine.");
  }
  const query = { aggregate: "sum", field };
  return toolCall(billyPagesToolName, {
    op: "make",
    request: `My records of ${routineName}${isBroken ? ` ${requestSeenAsBroken}` : ""}`,
    name: routineName,
    locale: "en-GB",
    layout,
    sources: [
      {
        kind: "script",
        name: "page",
        label: "The name",
        sources: {},
        script: `async function run() { return { values: { name: ${JSON.stringify(routineName)} } }; }`,
      },
      { kind: "query", name: "total", label: "All days", routineId, query },
      {
        kind: "query",
        name: "days",
        label: "Each day",
        routineId,
        query: { ...query, groupBy: { period: "day" } },
      },
    ],
  });
};

const hostilePageCall = () => {
  const { name, locale, layout, sources } = hostilePageOnItsRoute();
  return toolCall(billyPagesToolName, {
    op: "make",
    request: "The hostile page",
    name,
    locale,
    layout,
    sources: Object.entries(sources).map(([source, { label, data }]) => ({
      kind: "script",
      name: source,
      label,
      sources: {},
      script: `async function run() { return { values: ${JSON.stringify(data)} }; }`,
    })),
  });
};

interface WrittenPage {
  readonly copyAs?: string;
  readonly page: Record<string, unknown>;
}

export const fakePageCall = (written: WrittenPage) =>
  `${fakePageCallPrefix}${JSON.stringify(written)}`;

const writtenPageOf = (request: string): WrittenPage =>
  JSON.parse(request.slice(fakePageCallPrefix.length));

export const withRoutineIds = (
  page: Record<string, unknown>,
  systemText: string
): Record<string, unknown> =>
  JSON.parse(
    JSON.stringify(page).replaceAll(
      /\$Routine:(?<name>[A-Za-z]+)/gu,
      (_, name: string) => routineIdOf(systemText, name) ?? name
    )
  );

const storedPageIdPattern = /"pageId":"(?<pageId>[^"]+)"/u;

const fakePageCallMessage = (
  request: string,
  toolResult: string | undefined,
  systemText: string
) => {
  const written = writtenPageOf(request);
  if (toolResult === undefined) {
    return toolCall(
      billyPagesToolName,
      { op: "make", ...withRoutineIds(written.page, systemText) },
      "call-page-make"
    );
  }
  const pageId = storedPageIdPattern.exec(toolResult)?.groups?.["pageId"];
  if (
    written.copyAs !== undefined &&
    pageId !== undefined &&
    toolResult.includes('"stored"')
  ) {
    return toolCall(
      billyPagesToolName,
      { op: "copy", pageId, form: written.copyAs },
      "call-page-copy"
    );
  }
  return say(`The page is finished: ${toolResult}`);
};

const callWithPrefix = (
  request: string,
  systemText: string,
  isRepair: boolean
) => {
  if (request === fakeHostilePageRequest) {
    return hostilePageCall();
  }
  const prefix =
    recordPagePrefixes.find((known) => request.startsWith(known)) ??
    fakePagePrefix;
  const isBroken =
    prefix === fakeHopelessPagePrefix ||
    (prefix === fakeBrokenPagePrefix && !isRepair);
  return recordsPageCall(request.slice(prefix.length), systemText, isBroken);
};

export const fakeBillyPageMessage = (
  request: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (request.startsWith(fakePageCallPrefix)) {
    return fakePageCallMessage(request, toolResult, systemText);
  }
  const isRepair = toolResult?.includes("shows problems") === true;
  if (toolResult === undefined || isRepair) {
    return callWithPrefix(request, systemText, isRepair);
  }
  const isStored = toolResult.includes('"stored"');
  if (isStored && request.startsWith(fakeSilentPagePrefix)) {
    return toolCall("stay_silent", {}, "call-page-silent");
  }
  return say(
    isStored || toolResult.includes(pageMessageNeedsTextMessage)
      ? "The page shows your records."
      : `Sorry, no page: ${toolResult}`
  );
};
