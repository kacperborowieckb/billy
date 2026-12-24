import { Schema } from "effect";

import { askForGrantToolName } from "../approval/ask-for-grant-tool-name.ts";
import type { CallClass } from "../approval/call-class.ts";
import { maxScriptCharacters } from "../code-mode/run-script-tool.ts";
import { runScriptToolName } from "../code-mode/script-api.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { PeriodSchema } from "../routine/routine-period.ts";
import { ManifestInputSchema } from "../stored-script/script-manifest.ts";
import { storedScriptToolName } from "../stored-script/stored-script-values.ts";
import { TriggerSourcesSchema } from "./trigger-sources.ts";
import {
  maxActivePageWatches,
  maxTriggerLabelCharacters,
  maxTriggerWhenCharacters,
  triggerDays,
} from "./trigger-values.ts";

const boundedText = (maxLength: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u), Schema.isMaxLength(maxLength))
  );

const operations = [
  "set_up",
  "list",
  "pause",
  "resume",
  "change",
  "stop",
] as const;

const ReadInputSchema = Schema.Struct({
  connection: Schema.optionalKey(Schema.String),
  tool: Schema.String,
  arguments: Schema.optionalKey(Schema.Record(Schema.String, Schema.Json)),
});

const PageInputSchema = Schema.Struct({ url: Schema.String });

const ActInputSchema = Schema.Struct({
  script: boundedText(maxScriptCharacters),
  tools: ManifestInputSchema,
});

const TriggersInput = Schema.Struct({
  op: Schema.Literals(operations),
  watchId: Schema.optionalKey(Schema.String),
  label: Schema.optionalKey(boundedText(maxTriggerLabelCharacters)),
  when: Schema.optionalKey(boundedText(maxTriggerWhenCharacters)),
  sources: Schema.optionalKey(TriggerSourcesSchema),
  read: Schema.optionalKey(ReadInputSchema),
  page: Schema.optionalKey(PageInputSchema),
  script: Schema.optionalKey(boundedText(maxScriptCharacters)),
  endDay: Schema.optionalKey(PeriodSchema),
  act: Schema.optionalKey(ActInputSchema),
  includeStopped: Schema.optionalKey(Schema.Boolean),
});

const OfferWatchInput = Schema.Struct({
  op: Schema.Literals(["set_up", "list"]),
  label: Schema.optionalKey(boundedText(maxTriggerLabelCharacters)),
  when: Schema.optionalKey(boundedText(maxTriggerWhenCharacters)),
  sources: Schema.optionalKey(TriggerSourcesSchema),
  read: Schema.optionalKey(ReadInputSchema),
  page: Schema.optionalKey(PageInputSchema),
  script: Schema.optionalKey(boundedText(maxScriptCharacters)),
  endDay: Schema.optionalKey(PeriodSchema),
});

export type TriggersCall = typeof TriggersInput.Type;

export interface WatchToolShape {
  readonly description: string;
  readonly callClass: CallClass;
  readonly inputSchema: Schema.Codec<TriggersCall, unknown>;
}

export const everyOperation: WatchToolShape = {
  description: `Watch the Owner's own records, a connected service, or a web page and tell them when something happens, such as "tell me when a new invoice PDF arrives", "tell me when a meeting with Ana appears in my calendar", or "tell me when the price on this page drops under 800 PLN". Use it only when the Owner asks to be told when something happens; a message at a set time is a Schedule.
- set_up {label, when, script, exactly one of sources, read, or page, endDay?}. label: a short name, for example "Invoice PDFs". when: the condition as the end of the sentence "tell you when ...", in the Owner's language, for example "a new invoice PDF arrives". endDay: the last day as YYYY-MM-DD, only when the Owner asks for one; without it the watch ends after ${triggerDays} days.
- sources: the Owner's records that the check reads: trackerIds, notes: true, fileExtracts: true.
- read {connection, tool, arguments}: one tool of a connected service that only reads. Code sends exactly this call at each check until the watch ends, so the arguments must stay right for ${triggerDays} days: no time window that ends sooner. Call the same tool once with ${callMcpToolToolName} first to learn the shape of its result.
- page {url}: one web page that code reads about every hour, with no model, until the watch ends. Give the URL exactly as the Owner wrote it or as a search_web or read_page result gave it. Read the page once with read_page first to learn its text. When that result is truncated and does not show the value to watch, read it again with find, and write the script only for a value that you saw. At most ${maxActivePageWatches} page watches run at once.
- script: a condition Script. Code stores it and runs it with no model: after each change of the sources, or after each read. It declares async function run(api) and returns { values: matches }. For sources, api is the api of ${runScriptToolName}. For read, api.readResult is { text, data }: the text of the result, and the parsed JSON or null; throw an Error when the result does not have the shape you expect, so that a bad answer is never read as nothing. For page, api.readResult is { text, data: null }: text is the whole page as Markdown, also the part after the cut of read_page; throw an Error when you cannot find the value on the page (for example no price), so that a changed or blocked page never tells the Owner anything. Each match is { key, values }: values holds flat facts that name the thing (text, numbers, true or false). key identifies the thing so that it is told once: the id of the item, or a stable text such as "sleep-low" plus the week for a threshold. Return { values: [] } when nothing matches, and never return intents. What matches now sends no message, so return all that match, not only new ones.
- act {script, tools}: only when the Owner asks the watch to change something each time it finds a match, for example "when my gym posts next week's classes, put Tuesday yoga in my Personal calendar". Then code runs this Stored Script on each new match in place of a Turn of yours, with no AI model. tools: each tool that the script may change, [{connection, tool, bounds?}], with bounds as in ${storedScriptToolName}. script declares async function run(api) and returns { values: [], intents: [...] }; api.fire is the match { key, values }. Each Intent is { tool: "${callMcpToolToolName}", input: { connection, tool, arguments } } with a connection and tool from tools. Code runs the script on the first match of now before the card and refuses an Intent outside tools. When the Owner's words also allow these changes without asking, call ${askForGrantToolName} in the same reply.
- list {includeStopped?}: the watches of the Owner with watchId, state (active, paused, ended), and last day. Call it before pause, resume, change, or stop. includeStopped: true also gives the stopped ones, only to forget them.
- pause {watchId} and stop {watchId}: run at once. A paused watch can resume, a stopped one cannot.
- resume {watchId}: a paused or ended watch runs again. A watch that code paused shows pausedBecause. After a new connection of its service, resume it. When its check stopped working, use change with a new script, and give read again for a service.
- change {watchId, label?, when?, sources?, read?, page?, script?, endDay?, act?}: give only what changes. Change the script when the condition changes, and act when what it changes on a match changes.
- set_up, resume, and change ask the Owner with a card.`,
  callClass: "Read",
  inputSchema: TriggersInput,
};

export const offerOnly: WatchToolShape = {
  description: `Offer the Owner a watch when this job found something that they want to be told about later. The Owner gets a card, and the watch starts only when they tap it. Offer it only when the goal of the job asks for it.
- list: the watches of the Owner with watchId, state, and last day. A job can wait for a match of an active one.
- set_up {label, when, script, exactly one of sources, read, or page, endDay?}. label: a short name. when: the end of the sentence "tell you when ...", in the Owner's language. endDay: the last day as YYYY-MM-DD; without it the watch ends after ${triggerDays} days.
- sources: the Owner's records that the check reads: trackerIds, notes: true, fileExtracts: true.
- read {connection, tool, arguments}: one tool of a connected service that only reads. Code sends exactly this call at each check. Call it once with ${callMcpToolToolName} first to learn the shape of its result.
- page {url}: one web page that code reads about every hour. Read it once with read_page first, and again with find when the result is truncated and does not show the value to watch.
- script: a condition Script that code runs with no model at each check. It declares async function run(api) and returns { values: matches }. For sources, api is the api of ${runScriptToolName}. For read, api.readResult is { text, data } with the parsed JSON or null. For page, api.readResult is { text, data: null } with the page as Markdown. Throw an Error when the result does not have the shape you expect. Each match is { key, values }: values holds flat facts, and key identifies the thing so that it is told once. Return { values: [] } when nothing matches, and never return intents.`,
  callClass: "AlwaysAsk",
  inputSchema: OfferWatchInput,
};
