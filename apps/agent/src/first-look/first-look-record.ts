import { Schema } from "effect";

import { IdText } from "../journal/journal-field.ts";
import { firstLookOutcomes } from "./first-look-values.ts";

export const firstLookEndedFields = {
  eventId: IdText,
  catalogIds: Schema.Array(IdText),
  outcome: Schema.Literals(firstLookOutcomes),
};
