import type {
  FakeImage,
  FakeWorker,
  WorkerBinding,
} from "../fake-cloudflare/account-contents.ts";
import { fakeId } from "../fake-cloudflare/fake-ids.ts";
import { digestOf } from "../fake-cloudflare/image-reference.ts";
import type { WranglerRun } from "./fake-wrangler.ts";

const varBinding = ([name, value]: readonly [string, unknown]): WorkerBinding =>
  typeof value === "string"
    ? { name, type: "plain_text", text: value }
    : { name, type: "json", json: value };

const configSettings = [
  "observability",
  "logpush",
  "limits",
  "placement",
  "tail_consumers",
  "streaming_tail_consumers",
] as const;

const settingsIn = (config: Readonly<Record<string, unknown>>) => ({
  ...Object.fromEntries(
    configSettings
      .filter((name) => config[name] !== undefined)
      .map((name) => [name, config[name]])
  ),
  ...(config["cache"] === undefined ? {} : { cache_options: config["cache"] }),
});

const imageIn = (
  { containers }: WranglerRun["config"],
  images: readonly FakeImage[]
) => {
  const reference = containers?.[0]?.images.chrome.image;
  return images.find((image) =>
    reference?.endsWith(`/${image.repository}@${digestOf(image)}`)
  );
};

const keepsContainer = (args: readonly string[]) =>
  args.join(" ").includes("--containers-rollout none");

const containerAfterDeploy = (
  { args, config }: Pick<WranglerRun, "args" | "config">,
  earlier: FakeWorker | undefined,
  images: readonly FakeImage[]
): Pick<FakeWorker, "container"> => {
  const image = imageIn(config, images);
  if (!keepsContainer(args) && image !== undefined) {
    const applicationName = `${config.name}-ownercomputer`;
    return { container: { applicationName, image } };
  }
  return keepsContainer(args) && earlier?.container !== undefined
    ? { container: earlier.container }
    : {};
};

export const workerAfterDeploy = (
  { args, config, secrets }: WranglerRun,
  earlier: FakeWorker | undefined,
  images: readonly FakeImage[]
): FakeWorker => {
  const { name, vars } = config;
  const objects = config.durable_objects?.bindings ?? [];
  const namespaceIdOf = (className = "") => fakeId(`${name}_${className}`);
  const secretNames = new Set([
    ...(earlier?.bindings ?? [])
      .filter(({ type }) => type === "secret_text")
      .map((binding) => binding.name),
    ...Object.keys(secrets),
  ]);
  return {
    name,
    bindings: [
      ...Object.entries(vars).map(varBinding),
      ...[...secretNames].map((secret) => ({
        name: secret,
        type: "secret_text",
      })),
      ...objects.map((object) => ({
        name: object.name,
        type: "durable_object_namespace",
        class_name: object.class_name,
        namespace_id: namespaceIdOf(object.class_name),
      })),
      ...(config.d1_databases ?? []).map((database) => ({
        name: database.binding,
        type: "d1",
        database_id: database.database_id,
      })),
      ...(config.r2_buckets ?? []).map((bucket) => ({
        name: bucket.binding,
        type: "r2_bucket",
        bucket_name: bucket.bucket_name,
      })),
    ],
    durableClasses: objects.map(({ class_name: className = "" }) => ({
      className,
      namespaceId: namespaceIdOf(className),
    })),
    runtimeSettings: settingsIn(config as Readonly<Record<string, unknown>>),
    hasTriggers: earlier?.hasTriggers ?? false,
    hasPreviewUrls:
      (config as { readonly preview_urls?: boolean }).preview_urls ?? true,
    ...(earlier?.crons === undefined ? {} : { crons: earlier.crons }),
    ...containerAfterDeploy({ args, config }, earlier, images),
    deployments: (earlier?.deployments ?? 0) + 1,
  };
};
