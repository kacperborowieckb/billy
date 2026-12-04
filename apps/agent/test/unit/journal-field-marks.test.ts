import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { unmarkedJournalFields } from "../../src/journal/journal-field-problems.ts";
import { ContentText, IdText } from "../../src/journal/journal-field.ts";
import { JournalRecordSchema } from "../../src/journal/journal-record.ts";

describe("Journal record field marks", () => {
  it("marks every string field of every Journal record as an id, a code, a time, or content", () => {
    expect(unmarkedJournalFields(JournalRecordSchema)).toEqual([]);
  });

  it("reports an unmarked string field, also inside a nested struct, an array, and an optional key", () => {
    const schema = Schema.TaggedUnion({
      Marked: { eventId: IdText, text: ContentText },
      Loose: {
        eventId: IdText,
        note: Schema.String,
        nested: Schema.Struct({ words: Schema.String }),
        many: Schema.Array(Schema.String),
        maybe: Schema.optionalKey(Schema.NullOr(Schema.String)),
      },
    });

    expect(unmarkedJournalFields(schema)).toEqual([
      "Loose.note",
      "Loose.nested.words",
      "Loose.many[]",
      "Loose.maybe",
    ]);
  });
});
