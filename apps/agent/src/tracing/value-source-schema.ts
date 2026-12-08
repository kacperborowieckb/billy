import { Schema } from "effect";

import { decidingRoles, valueSources } from "../approval/deciding-values.ts";

export const TracedValueSourcesSchema = Schema.Array(
  Schema.Struct({
    argument: Schema.String,
    role: Schema.Literals(decidingRoles),
    source: Schema.Literals(valueSources),
  })
);
