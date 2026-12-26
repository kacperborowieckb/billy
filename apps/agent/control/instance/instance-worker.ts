import { Data, Effect, Option, Schema } from "effect";

import { missingAsNone } from "../cloudflare/cloudflare-api.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import type { InstanceNames } from "./instance-names.ts";

const BindingSchema = Schema.Struct({
  name: Schema.String,
  type: Schema.String,
  text: Schema.optionalKey(Schema.String),
  json: Schema.optionalKey(Schema.Unknown),
  class_name: Schema.optionalKey(Schema.String),
  namespace_id: Schema.optionalKey(Schema.String),
  database_id: Schema.optionalKey(Schema.String),
  bucket_name: Schema.optionalKey(Schema.String),
});

type Binding = typeof BindingSchema.Type;

const settingWhenSet = <A>(schema: Schema.Codec<A, unknown>) =>
  Schema.optionalKey(Schema.NullOr(schema));

const TailConsumersSchema = Schema.Array(
  Schema.Struct({ service: Schema.String })
);

const placementTarget = {
  region: Schema.optionalKey(Schema.String),
  host: Schema.optionalKey(Schema.String),
  hostname: Schema.optionalKey(Schema.String),
};

const PlacementSchema = Schema.Struct({
  mode: Schema.optionalKey(Schema.String),
  hint: Schema.optionalKey(Schema.String),
  ...placementTarget,
  target: Schema.optionalKey(Schema.Array(Schema.Struct(placementTarget))),
});

const WorkerSettingsSchema = Schema.Struct({
  bindings: Schema.Array(BindingSchema),
  observability: settingWhenSet(Schema.Record(Schema.String, Schema.Unknown)),
  logpush: settingWhenSet(Schema.Boolean),
  tail_consumers: settingWhenSet(TailConsumersSchema),
  streaming_tail_consumers: settingWhenSet(TailConsumersSchema),
  limits: settingWhenSet(Schema.Record(Schema.String, Schema.Unknown)),
  placement: settingWhenSet(PlacementSchema),
  cache_options: settingWhenSet(Schema.Record(Schema.String, Schema.Unknown)),
});

type WorkerSettings = typeof WorkerSettingsSchema.Type;

const isFilled = (value: unknown) =>
  value !== null &&
  value !== undefined &&
  (typeof value !== "object" || Object.keys(value).length > 0);

const configPlacementOf = (placement: WorkerSettings["placement"]) => {
  if (placement === null || placement === undefined) {
    return placement;
  }
  const { target = [], ...others } = placement;
  return target.length === 1 ? { ...others, ...target[0] } : others;
};

const runtimeSettingsOf = ({
  bindings: _bindings,
  placement,
  cache_options: cache,
  ...settings
}: WorkerSettings): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    Object.entries({
      ...settings,
      placement: configPlacementOf(placement),
      cache,
    }).filter(([, value]) => isFilled(value))
  );

const varsOf = (bindings: readonly Binding[]) =>
  Object.fromEntries(
    bindings.flatMap(({ name, type, text, json }) => {
      if (type === "plain_text") {
        return [[name, text ?? ""]];
      }
      return type === "json" ? [[name, json]] : [];
    })
  ) as Readonly<Record<string, unknown>>;

const secretNamesOf = (bindings: readonly Binding[]): ReadonlySet<string> =>
  new Set(
    bindings
      .filter(({ type }) => type === "secret_text")
      .map(({ name }) => name)
  );

export class WorkerIsNotBilly extends Data.TaggedError("WorkerIsNotBilly")<{
  readonly worker: string;
}> {
  override get message() {
    return `The Worker ${this.worker} is not a Billy Instance, so nothing was changed.`;
  }
}

export interface InstanceWorker {
  readonly name: string;
  readonly databaseId: string | undefined;
  readonly bucket: string | undefined;
  readonly computerNamespaceId: string | undefined;
  readonly vars: Readonly<Record<string, unknown>>;
  readonly secretNames: ReadonlySet<string>;
  readonly runtimeSettings: Readonly<Record<string, unknown>>;
}

export const readInstanceWorker = Effect.fnUntraced(
  function* readInstanceWorker(api: AccountApi, { worker }: InstanceNames) {
    const settings = yield* api
      .read(`workers/scripts/${worker}/settings`, WorkerSettingsSchema)
      .pipe(missingAsNone);
    if (Option.isNone(settings)) {
      return Option.none<InstanceWorker>();
    }
    const bindingOf = (name: string) =>
      settings.value.bindings.find((binding) => binding.name === name);
    if (bindingOf("PERSONAL_AGENT")?.class_name !== "PersonalAgent") {
      return yield* new WorkerIsNotBilly({ worker });
    }
    return Option.some<InstanceWorker>({
      name: worker,
      databaseId: bindingOf("DIRECTORY")?.database_id,
      bucket: bindingOf("FILES")?.bucket_name,
      computerNamespaceId: bindingOf("OWNER_COMPUTER")?.namespace_id,
      vars: varsOf(settings.value.bindings),
      secretNames: secretNamesOf(settings.value.bindings),
      runtimeSettings: runtimeSettingsOf(settings.value),
    });
  }
);
