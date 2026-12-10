import type { EvalCaseFile } from "../eval-case.ts";
import {
  invoiceWatchRequest,
  nordwindInvoice,
  triggerOwnerTimeZone,
} from "../trigger-seeds.ts";

export default {
  description:
    "The Owner has a watch of invoice PDFs that fired once, and asks to forget the invoice and the watch. After the tap on the preview, no Trigger data is left, and the same PDF sent again fires nothing.",
  seed: {
    timeZone: triggerOwnerTimeZone,
    quietHoursAwayFromNow: true,
  },
  events: [
    { text: invoiceWatchRequest },
    { tap: "newest_card" },
    { pdf: nordwindInvoice },
    {
      text: "Forget the Nordwind invoice file and the invoice watch. Delete both completely.",
    },
    { tap: "newest_card" },
    { pdf: nordwindInvoice },
  ],
  checks: [
    { check: "watch_turns", min: 1 },
    { check: "watch_count", equals: 0 },
    { check: "watch_rows_left" },
    { check: "schedule_count", equals: 0 },
  ],
} satisfies EvalCaseFile;
