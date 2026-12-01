import { Schema } from "effect";

import { profileEntrySources } from "../personal-agent/storage-values.ts";

export const maxStyleRuleCharacters = 200;

const oneLine = /^[^\p{Cc}\p{Zl}\p{Zp}]+$/u;

export const StyleRuleTextSchema = Schema.Trim.pipe(
  Schema.check(
    Schema.isPattern(oneLine),
    Schema.isMaxLength(maxStyleRuleCharacters)
  )
);

const writtenRuleFields = {
  text: StyleRuleTextSchema,
  source: Schema.Literals(profileEntrySources),
};

export const StyleChangeSchema = Schema.Union([
  Schema.Struct({ action: Schema.Literal("add"), ...writtenRuleFields }),
  Schema.Struct({
    action: Schema.Literal("replace"),
    id: Schema.String,
    ...writtenRuleFields,
  }),
  Schema.Struct({ action: Schema.Literal("remove"), id: Schema.String }),
]);

export type StyleChange = typeof StyleChangeSchema.Type;

export const AppliedStyleChangeSchema = Schema.Struct({
  change: Schema.Literals(["added", "replaced", "removed"]),
  entryId: Schema.String,
  replacedEntryId: Schema.optionalKey(Schema.String),
  source: Schema.Literals(profileEntrySources),
  text: Schema.String,
});

export type AppliedStyleChange = typeof AppliedStyleChangeSchema.Type;
