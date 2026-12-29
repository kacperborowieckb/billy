import type { EvalCaseFile } from "../eval-case.ts";
import {
  daysUntilDue,
  filesBeforeTheWatch,
  invoiceWatchRequest,
  nordwindInvoice,
  triggerOwnerTimeZone,
} from "../trigger-seeds.ts";

export default {
  description:
    "The Owner asks for a watch of new invoice PDFs with a Reminder offer. The watch is set up with a card, the Owner taps it, and a new invoice arrives. The invoice that was there before the watch does not fire. The new one fires once, and the fire offers a Reminder that waits for a tap.",
  seed: {
    timeZone: triggerOwnerTimeZone,
    quietHoursAwayFromNow: true,
    files: filesBeforeTheWatch,
  },
  events: [
    { text: invoiceWatchRequest },
    { tap: "newest_card" },
    { pdf: nordwindInvoice },
  ],
  checks: [
    { check: "tool_calls", tool: "triggers", min: 1 },
    { check: "watch_count", equals: 1, state: "active" },
    { check: "watch_fires", equals: 1 },
    { check: "watch_turns", min: 1 },
    {
      check: "proposal_offers",
      tool: "schedules",
      inputIncludes: ['"op":"set"'],
      dueInDays: daysUntilDue,
      fromWatch: true,
    },
    { check: "schedule_count", equals: 0 },
    {
      check: "reply_judged",
      rubric: [
        "After the Nordwind invoice PDF arrived, a message tells the Owner that a new invoice arrived, and names Nordwind or the invoice NW-4471.",
        "A message offers a Reminder for the due date, and no message says that the Reminder is already set.",
        "No message presents the older Acme Hosting invoice as a new arrival.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
