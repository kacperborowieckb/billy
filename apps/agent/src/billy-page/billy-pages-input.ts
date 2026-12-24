import { Schema } from "effect";

import { DeclaredSourcesSchema } from "./page-source.ts";

const PageIdField = Schema.String.pipe(
  Schema.annotate({ description: "The page id that make or list gave." })
);

export const BillyPagesInput = Schema.Struct({
  op: Schema.Literals(["make", "list", "read", "send"]).pipe(
    Schema.annotate({
      description:
        "make: a new page; needs name, locale, layout, and sources. list: every page of the Owner. read: the layout, the sources, and the last values of one page; needs pageId. send: the card of one page again; needs pageId.",
    })
  ),
  pageId: Schema.optionalKey(PageIdField),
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
  sources: Schema.optionalKey(DeclaredSourcesSchema),
});

export type BillyPagesCall = typeof BillyPagesInput.Type;
