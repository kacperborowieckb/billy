import { Schema } from "effect";

import { ModelRouteTableSchema } from "../model-gateway/model-routes.ts";
import { MomentSchema } from "./lab-run-schema.ts";
import { GatewayAccessSchema } from "./tried-model.ts";
import { trySides } from "./try-schema.ts";

const SideOfMomentSchema = Schema.Struct({
  moment: MomentSchema,
  routes: ModelRouteTableSchema,
  abilityTexts: Schema.Array(Schema.String),
});

export type SideOfMoment = typeof SideOfMomentSchema.Type;

export const TryWorkSchema = Schema.Struct({
  gateway: GatewayAccessSchema,
  moments: Schema.Array(
    Schema.Struct({ old: SideOfMomentSchema, new: SideOfMomentSchema })
  ),
  runs: Schema.Array(
    Schema.Struct({
      momentIndex: Schema.Int,
      side: Schema.Literals(trySides),
      run: Schema.Int,
    })
  ),
});

export type TryWork = typeof TryWorkSchema.Type;

export const readyMessage = "ready";

export const stopMessage = "stop";
