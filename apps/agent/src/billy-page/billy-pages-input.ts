import { pageCopyForms } from "@repo/contracts/billy-page";
import { Schema } from "effect";

import { ServiceLeftOutSchema } from "./left-out-services.ts";
import {
  allPagesListLimit,
  cardsWithoutAskLimit,
  pageListLimit,
} from "./page-list-limits.ts";
import {
  ChangedLiveSourcesSchema,
  ChangedSourcesSchema,
  ResearchDataSchema,
} from "./page-source.ts";

const PageIdField = Schema.String.pipe(
  Schema.annotate({ description: "The page id that make or list gave." })
);

const opsText =
  "make: a new page; needs request, name, locale, layout, and sources, and servicesLeftOut for each ready connected service that no source reads. list: finds pages, with the last used first, and gives total, the number of all that match; takes words, all, and offset. Send only the pages that the Owner means, and all of them only when they ask for all. read: the layout, the sources, and the last values of one page; needs pageId. send: the card of one page again; needs pageId. change: the next version of one page; needs pageId, request, and only what changes of name, locale, layout, and sources.";

const pageFields = {
  pageId: Schema.optionalKey(PageIdField),
  request: Schema.optionalKey(
    Schema.Trim.pipe(
      Schema.check(Schema.isMinLength(1)),
      Schema.annotate({
        description:
          "What the Owner wants to see on the page, complete and close to their own words. Then, for each place that can hold a part of it, what the page takes from there: Routines, Notes with a target or a day that gives the numbers a meaning, Reminders, and connected services. For op change: all that the page must show after the change. The picture of the page is compared with it.",
      })
    )
  ),
  name: Schema.optionalKey(
    Schema.Trim.pipe(
      Schema.check(Schema.isMinLength(1)),
      Schema.annotate({
        description:
          "The short name of the page, in the language of the Owner.",
      })
    )
  ),
  locale: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(Schema.isPattern(/^[a-z]{2,3}(?:-[A-Z]{2})?$/u)),
      Schema.annotate({
        description:
          "The language and country for numbers and dates, such as pl-PL. Use the language of the Owner.",
      })
    )
  ),
  layout: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(Schema.isPattern(/\S/u)),
      Schema.annotate({
        description: "The layout in HTML, CSS, and SVG, with no script.",
      })
    )
  ),
  words: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "For op list: the words of the name or the subject that the Owner said. Make one call for each page or subject. A word also finds a longer word that starts with it. Leave it out for a general request, such as my pages, or for a set of all pages.",
      })
    )
  ),
  all: Schema.optionalKey(
    Schema.Boolean.pipe(
      Schema.annotate({
        description: `For op list: true only when the Owner wants each of their pages, or a set such as all but one. Then one call gives up to ${allPagesListLimit} pages. Without it, a call gives ${pageListLimit}, which is enough for a general request such as my pages.`,
      })
    )
  ),
  offset: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.check(Schema.isGreaterThanOrEqualTo(0)),
      Schema.annotate({
        description:
          "For op list: how many pages to skip. Use the number of pages that you already have to get the next ones.",
      })
    )
  ),
  askedWith: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(Schema.isPattern(/^\S+$/u)),
      Schema.annotate({
        description: `For op send: one reply brings at most ${cardsWithoutAskLimit} cards. For more, give the one word of the Owner's message that asks for them, exactly as they wrote it: the word that means all or the rest, such as all, or the word that names this page. Words such as my and pages do not ask for all. Leave it out when no such word is there.`,
      })
    )
  ),
  servicesLeftOut: Schema.optionalKey(
    Schema.Array(ServiceLeftOutSchema).pipe(
      Schema.annotate({
        description:
          "For op make: each connected service that is ready and that no source of the page reads, with the reason. Think about what each one holds before you leave it out.",
      })
    )
  ),
};

const sharedOps = ["make", "list", "read", "send", "change"] as const;

export const ChatPagesInput = Schema.Struct({
  op: Schema.Literals(["prepare", ...sharedOps, "copy", "delete"]).pipe(
    Schema.annotate({
      description: `prepare: the first step of a new page, before you write a layout; needs request. It gives the Notes that can hold a target or a day, the fields of the Routines, and what each connected service holds with its read tools. ${opsText} copy: a file of one page with the values of now; needs pageId and form. delete: take pages away, only when the Owner asks for it; needs pageIds.`,
    })
  ),
  ...pageFields,
  pageIds: Schema.optionalKey(
    Schema.Array(Schema.String).pipe(
      Schema.check(Schema.isMinLength(1)),
      Schema.annotate({
        description:
          "For op delete: the id of each page that goes, all in one call, so that one undo brings all of them back. When the Owner wants to keep only some pages, call op list first, until you have all of them, and give the id of each other page.",
      })
    )
  ),
  form: Schema.optionalKey(
    Schema.Literals(pageCopyForms).pipe(
      Schema.annotate({
        description:
          "The form of the copy: pdf, picture (one tall picture), or csv (only the tables, for a spreadsheet).",
      })
    )
  ),
  sources: Schema.optionalKey(ChangedLiveSourcesSchema),
});

export const JobPagesInput = Schema.Struct({
  op: Schema.Literals([...sharedOps, "update"]).pipe(
    Schema.annotate({
      description: `${opsText} update: the new result of the page that this job updates; needs data.`,
    })
  ),
  ...pageFields,
  sources: Schema.optionalKey(ChangedSourcesSchema),
  data: Schema.optionalKey(
    ResearchDataSchema.pipe(
      Schema.annotate({
        description:
          "For op update: the new result, with the fields that the job context names.",
      })
    )
  ),
});

type ChatPagesCall = typeof ChatPagesInput.Type;

type JobPagesCall = typeof JobPagesInput.Type;

export type BillyPagesCall = Omit<JobPagesCall, "op"> &
  Pick<ChatPagesCall, "form" | "pageIds"> & {
    readonly op: ChatPagesCall["op"] | JobPagesCall["op"];
  };
