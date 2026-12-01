import { Schema } from "effect";

import { NonEmptyString } from "../../eval/eval-contract.ts";
import { OwnerLabelSchema } from "./owner-label.ts";

export const owner = { owner: Schema.optionalKey(OwnerLabelSchema) };

export const Count = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

export const TextIncludesSchema = Schema.Array(NonEmptyString).pipe(
  Schema.check(Schema.isMinLength(1))
);
