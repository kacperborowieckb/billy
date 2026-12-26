import { Data, Effect, Option, Schema } from "effect";

import { missingAsNone } from "../cloudflare/cloudflare-api.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import type { InstanceNames } from "./instance-names.ts";

const BindingSchema = Schema.Struct({
  name: Schema.String,
  class_name: Schema.optionalKey(Schema.String),
  namespace_id: Schema.optionalKey(Schema.String),
  database_id: Schema.optionalKey(Schema.String),
  bucket_name: Schema.optionalKey(Schema.String),
});

const WorkerSettingsSchema = Schema.Struct({
  bindings: Schema.Array(BindingSchema),
});

export class WorkerIsNotBilly extends Data.TaggedError("WorkerIsNotBilly")<{
  readonly worker: string;
}> {
  override get message() {
    return `The Worker ${this.worker} is not a Billy Instance, so nothing was deleted.`;
  }
}

export interface InstanceWorker {
  readonly name: string;
  readonly databaseId: string | undefined;
  readonly bucket: string | undefined;
  readonly computerNamespaceId: string | undefined;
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
    });
  }
);
