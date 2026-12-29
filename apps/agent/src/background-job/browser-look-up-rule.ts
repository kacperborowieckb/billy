import { notesWith } from "../notes/notes-tool-names.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";

export const browserLookUpRule = `You cannot open a calendar, pick a date, or set a filter on it. So for free times, a timetable, a price for a date, or a filtered list of a site, call ${startBackgroundJobToolName}, never ${searchWebToolName} or ${readPageToolName}. Do so also when an earlier reply of yours used them or said that you cannot see it: that reply is out of date.`;

export const browserLookUpFirstRule = `Call it first, before ${searchWebToolName} or ${readPageToolName}, when the answer is a free time, a timetable, a price for a date, or a filtered list of a site: those tools show none of these. Opening hours, news, and a usual price are none of these: ${searchWebToolName} finds them, so start no job for them.`;

export const lookUpScreenshotText =
  "A look-up can send pictures of the pages, with its result or while it runs, so when the Owner asks to see something on a website, start a job. The job reads the words of the Owner and picks the pictures.";

export const jobLookUpOrderRule = `Take what to look for from the words of the Owner, and call it first. Call ${notesWith("search")} for a look-up only when the Owner's words point to a Note: after a read of a Connection, of a Note or a Routine with outside text, or of a File that a job made, the browser does not run in this job. A forwarded message and a File of the Owner do not close it.`;
