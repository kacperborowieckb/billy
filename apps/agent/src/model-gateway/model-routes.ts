import { Schema } from "effect";

import { modelTasks } from "../personal-agent/storage-values.ts";
import { ModelPricesSchema } from "./model-prices.ts";
import { ReasoningEffortSchema } from "./model-provider.ts";
import type { ModelTask } from "./model-provider.ts";

const ModelIdSchema = Schema.String.pipe(Schema.check(Schema.isMinLength(1)));

const OpenAiRouteSchema = Schema.Struct({
  format: Schema.Literal("openai"),
  model: ModelIdSchema,
  reasoningEffort: ReasoningEffortSchema,
  prices: ModelPricesSchema,
});

const AnthropicEffortSchema = Schema.Literals(["low", "medium", "high"]);

const AnthropicRouteSchema = Schema.Struct({
  format: Schema.Literal("anthropic"),
  model: ModelIdSchema,
  reasoningEffort: AnthropicEffortSchema,
  prices: ModelPricesSchema,
  toolReferences: Schema.optionalKey(Schema.Boolean),
});

const ModelRouteSchema = Schema.Union([
  OpenAiRouteSchema,
  AnthropicRouteSchema,
]);

export type ModelRoute = typeof ModelRouteSchema.Type;

export type AnthropicRoute = typeof AnthropicRouteSchema.Type;

const RouteNameSchema = Schema.Literals(["primary", "secondary", "reviewer"]);

export const ModelRouteTableSchema = Schema.Struct({
  primary: ModelRouteSchema,
  secondary: ModelRouteSchema,
  reviewer: ModelRouteSchema,
  tasks: Schema.Record(Schema.Literals(modelTasks), RouteNameSchema),
});

export type ModelRouteTable = typeof ModelRouteTableSchema.Type;

export const supportsToolReferences = (route: ModelRoute) =>
  route.format === "anthropic" && route.toolReferences !== false;

export const routeOf = (table: ModelRouteTable, task: ModelTask): ModelRoute =>
  table[table.tasks[task]];
