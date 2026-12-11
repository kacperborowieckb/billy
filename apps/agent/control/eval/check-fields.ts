import { Schema } from "effect";

import { NonEmptyString } from "../../eval/eval-contract.ts";
import { OwnerLabelSchema } from "./owner-label.ts";
import { counted } from "./wording.ts";

export const owner = { owner: Schema.optionalKey(OwnerLabelSchema) };

export const Count = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

export const TextIncludesSchema = Schema.Array(NonEmptyString).pipe(
  Schema.check(Schema.isMinLength(1))
);

interface CountBounds {
  readonly min?: number | undefined;
  readonly max?: number | undefined;
}

export const toolCallBounds = ({ min, max }: CountBounds) => ({
  min: min ?? (max === undefined ? 1 : 0),
  max: max ?? Number.POSITIVE_INFINITY,
});

export const toolCallBoundsLabel = (check: CountBounds) => {
  const { min, max } = toolCallBounds(check);
  if (max === Number.POSITIVE_INFINITY) {
    return `at least ${counted(min, "time")}`;
  }
  return min === max
    ? `exactly ${counted(min, "time")}`
    : `${min} to ${max} times`;
};
