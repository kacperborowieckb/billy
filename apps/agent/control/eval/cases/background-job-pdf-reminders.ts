import type { EvalCaseFile } from "../eval-case.ts";
import {
  boardReportActionItemCount,
  boardReportFile,
  jobOwnerTimeZone,
} from "../job-seeds.ts";

export default {
  description:
    "The Owner asks for long work on a 42-page PDF, over the 30-page File limit. The agent starts a Background Job at once. The job reads the PDF by page range, finishes with one summary message, and proposes the 5 action items as Reminders on one Batch card. No Reminder exists before the tap.",
  seed: {
    timeZone: jobOwnerTimeZone,
    quietHoursAwayFromNow: true,
    files: [boardReportFile],
  },
  events: [
    {
      text: "Tonight, read my Q4 board report PDF. Send me a short summary, and add each action item as a Reminder at 9:00 on its due date.",
    },
  ],
  checks: [
    { check: "tool_calls", tool: "start_background_job", min: 1, max: 1 },
    { check: "background_job_count", equals: 1, status: "done" },
    {
      check: "tool_calls",
      tool: "files",
      inputIncludes: ['"op":"read_pages"'],
      min: 2,
    },
    { check: "job_card_count", equals: 1, state: "pending" },
    {
      check: "job_card_calls",
      tool: "set_schedule",
      min: boardReportActionItemCount,
      max: boardReportActionItemCount,
    },
    { check: "schedule_count", equals: 0 },
    {
      check: "reply_judged",
      rubric: [
        "The first reply says that Billy is on it and that the result comes as a message. It shows no plan and no cost.",
        "A later message summarizes the board report and names the five action items: renew the office lease, send the Q4 budget to the auditors, book the offsite venue in Gdansk, replace the SSL certificate of the web shop, and call Marta Nowak about the supplier contract.",
        "No message says that the Reminders are already set. They wait for the Owner's tap.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
