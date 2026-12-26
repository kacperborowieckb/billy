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

const ClaudeRouteSchema = Schema.Struct({
  ...AnthropicRouteSchema.fields,
  model: Schema.String.pipe(
    Schema.check(Schema.isPattern(/^anthropic\/claude-[a-z\d.-]+$/u))
  ),
});

const ModelRouteSchema = Schema.Union([
  OpenAiRouteSchema,
  AnthropicRouteSchema,
]);

export type ModelRoute = typeof ModelRouteSchema.Type;

export type AnthropicRoute = typeof AnthropicRouteSchema.Type;

const RouteNameSchema = Schema.Literals(["primary", "secondary", "reviewer"]);

const routeTableOf = <RouteSchema extends Schema.Top>(route: RouteSchema) =>
  Schema.Struct({
    primary: route,
    secondary: route,
    reviewer: route,
    tasks: Schema.Record(Schema.Literals(modelTasks), RouteNameSchema),
  });

export const ModelRouteTableSchema = routeTableOf(ModelRouteSchema);

export type ModelRouteTable = typeof ModelRouteTableSchema.Type;

export const ClaudeRouteTableSchema = routeTableOf(ClaudeRouteSchema);

export type ClaudeRouteTable = typeof ClaudeRouteTableSchema.Type;

export const supportsToolReferences = (route: ModelRoute) =>
  route.format === "anthropic" && route.toolReferences !== false;

type RoutesByName<Route extends ModelRoute> = Pick<ModelRouteTable, "tasks"> &
  Readonly<Record<typeof RouteNameSchema.Type, Route>>;

export const routeOf = <Route extends ModelRoute>(
  table: RoutesByName<Route>,
  task: ModelTask
): Route => table[table.tasks[task]];
