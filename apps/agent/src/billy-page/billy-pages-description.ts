import { startBackgroundJobToolName } from "../background-job/start-background-job-tool-name.ts";
import { metricGrammar } from "../routine/metric.ts";
import { relativeDateGrammar } from "./relative-dates.ts";

const pageRules = [
  "Make a page of the Owner's own records and connected services that they open from a card and that shows new values at each open, with no work from you. Use it when the Owner asks for a page, or when they want to look at the same records again and again. For one answer now, answer in the chat.",
  "You write the layout and declare the sources. Code reads the sources, draws the page at phone size, and compares the picture with request. When the picture shows a problem, you get it: repair the layout and make the page again. A good page is stored, and code sends the card with the picture and an Open button after your reply. You do not get the values, so write no number about the page in your reply.",
  "Numbers: a page shows only numbers from its sources. Code refuses a layout or a label with a digit in its text, also in a date, a unit, or a heading. Return it from a source and refer to it by name.",
  `Sources: each has a name (such as runs), a label in plain words, and a kind. kind query: {routineId, query}; its data is the answer of the routines tool, such as {{runs.result.value}} or a list in runs.result.groups with group and value. ${metricGrammar}`,
  "kind script: {sources, script}, as in run_script (such as sources {reminders: true} for the Reminders to come), with no Intents and no api.call. Its data is the object in values, such as {{race.daysLeft}}. Use a Script for a period that moves, with api.today, for a text or a target that a record holds, and to put several records together. Each open runs it, so write no fixed date in it when the period moves.",
  `kind service: {read: {connection, tool, arguments}, script}, a live read of a connected service at each open, exactly as call_mcp_tool makes it and only with a tool that reads. Its Script gets the result as api.readResult {text, data} and today as api.today, and returns {values}; it reads no records. Make the read once yourself first when you do not know the shape of its result. For a period that moves, write relative dates in the arguments: ${relativeDateGrammar}. My week from Monday is {{week | instant}} to {{week + 1 week | instant}}. When a service does not answer, the page keeps its last value and says why, and the other sources stay current.`,
  'Values in the layout: {{race.day}} in a text or an attribute, {{race.day | date}} with a format (number, percent, date, day, time, datetime, plain), data-each="flat in flats" to repeat an element, data-if="race.onPlan" or data-if="!race.onPlan" to keep it.',
  'Kit: <billy-number of label unit format>, <billy-progress of target label unit format>, <billy-chart of x kind="bar|line" label unit format><billy-series of label></billy-chart>, <billy-table of label sort filter><billy-column of label format></billy-table>, <billy-timeline of time label format> with the markup of one item, <billy-picture of alt caption>, <billy-tabs label><billy-tab label></billy-tabs>. of and target take the name of a value. In a series or a column, of names a field of one item, and x and time do too. sort has no value, and filter is the label of the search field. Each part needs a label.',
  "Choose the form that fits the need, also your own HTML, CSS, and SVG. Colors, spaces, and type come from custom properties: --color-ink, --color-ink-muted, --color-surface, --color-surface-raised, --color-line, --color-forest, --color-honey, --space-1 to --space-9, and font: var(--text-title), var(--text-heading), var(--text-body), or var(--text-caption). A phone is narrow, and the page follows its light or dark theme. Code writes the time of the values at the foot.",
];

export const chatPagesDescription = [
  ...pageRules,
  `A page from research on the web, or a page that takes long to make, is the work of a Background Job: call ${startBackgroundJobToolName}, and the job makes the page.`,
].join("\n");

export const jobPagesDescription = [
  ...pageRules,
  "In this job, code sends the card with the result of the job.",
  "kind research: {data}, an object that you write from what this job found now, such as {flats: [{name, price, url}]}, used as {{found.flats}} when its name is found. It is the only source that you write yourself. Write only facts that a tool of this job gave you. Numbers are JSON numbers, and a day is a text such as 2027-01-31. A link is one text with the whole address, exactly as a tool gave it: code refuses a link that this job did not find, and a link inside a longer text does not open. A picture of this job is {picture: 1}, with its number, shown with <billy-picture of>. A page has one source of this kind. Code writes the date of the result on the page and gives the Owner an Update button, which starts a new job with the same goal. When the page shows the pictures, finish with leaveOutPictures true.",
].join("\n");
