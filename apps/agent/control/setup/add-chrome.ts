import { Clock, Console, Effect, Option } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { listImages } from "../cloudflare/container-registry.ts";
import { isLinkedToContainer } from "../instance/container-application.ts";
import { instanceNamesOf } from "../instance/instance-names.ts";
import type { InstanceNames } from "../instance/instance-names.ts";
import { readInstanceWorker } from "../instance/instance-worker.ts";
import { imageReferenceOf, readChromeImage } from "./chrome-image.ts";
import type { ChromeImage } from "./chrome-image.ts";
import { adviseOnFailure, deployWorker, pushImage } from "./deploy-instance.ts";
import { buildImage, isDockerRunning, removeLocalImage } from "./docker.ts";
import { readSetupRecord } from "./instance-settings.ts";
import { usesOwnChrome, withOwnChrome } from "./instance-vars.ts";
import type { Release } from "./release.ts";
import { SetupFailed } from "./setup-failed.ts";
import {
  chromeFailedText,
  chromeReadyText,
  chromeStartsText,
  dockerMissingText,
} from "./setup-texts.ts";
import { configOfWorker } from "./worker-config.ts";
import type { DeployedInstance } from "./worker-config.ts";

export interface ChromeStep {
  readonly api: AccountApi;
  readonly instance: string;
  readonly release: Release;
}

const readDeployedInstance = Effect.fnUntraced(function* readDeployedInstance({
  api,
  instance,
  release,
}: ChromeStep) {
  const names = instanceNamesOf(instance);
  const worker = yield* readInstanceWorker(api, names);
  if (Option.isNone(worker)) {
    return yield* new SetupFailed({
      message: `The Worker ${names.worker} is gone.`,
    });
  }
  return { api, names, release, worker: worker.value };
});

const chromeImageOf = ({ worker }: DeployedInstance) =>
  readSetupRecord(worker.vars)?.chromeImage;

const needsChrome = Effect.fnUntraced(function* needsChrome(
  deployed: DeployedInstance,
  { tag }: ChromeImage
) {
  const deployedImage = chromeImageOf(deployed);
  if (!usesOwnChrome(deployed.worker.vars)) {
    return deployedImage === undefined;
  }
  return (
    deployedImage !== tag ||
    !(yield* isLinkedToContainer(deployed.api, deployed.names))
  );
});

const isInRegistry = (
  api: AccountApi,
  { imageRepository }: InstanceNames,
  { tag }: ChromeImage
) =>
  listImages(api, imageRepository).pipe(
    Effect.map((images) => images.some((image) => image.tag === tag))
  );

const buildAndPush = Effect.fnUntraced(function* buildAndPush(
  deployed: DeployedInstance,
  { folder }: ChromeImage,
  reference: string
) {
  yield* Console.log("Building the image. This can take 5 minutes...");
  yield* buildImage(folder, reference);
  yield* Console.log("Sending the image to Cloudflare...");
  const { vars } = deployed.worker;
  yield* pushImage(yield* configOfWorker(deployed, { vars }), reference);
});

const deployChrome = Effect.fnUntraced(function* deployChrome(
  step: ChromeStep,
  tag: string,
  reference: string
) {
  yield* Console.log("Deploying Billy with his Chrome...");
  const deployed = yield* readDeployedInstance(step);
  const { vars } = deployed.worker;
  const ready = withOwnChrome(vars, tag);
  const hasEngine = usesOwnChrome(vars);
  yield* deployWorker({
    config: yield* configOfWorker(deployed, {
      vars: hasEngine ? ready : vars,
      chromeImage: reference,
    }),
    secrets: {},
  });
  if (!hasEngine) {
    yield* deployWorker({
      config: yield* configOfWorker(deployed, { vars: ready }),
      secrets: {},
    });
  }
});

const asSetupFailed = ({ message }: { readonly message: string }) =>
  Effect.fail(new SetupFailed({ message }));

export const addChrome = Effect.fnUntraced(
  function* addChrome(step: ChromeStep) {
    const { api, instance, release } = step;
    const deployed = yield* readDeployedInstance(step);
    const image = yield* readChromeImage(release.shipped);
    if (!(yield* needsChrome(deployed, image))) {
      return;
    }
    const { names } = deployed;
    const isPushed = yield* isInRegistry(api, names, image);
    if (!isPushed && !(yield* isDockerRunning)) {
      yield* Console.log(
        dockerMissingText(instance, chromeImageOf(deployed) !== undefined)
      );
      return;
    }
    const startedAt = yield* Clock.currentTimeMillis;
    yield* Console.log(chromeStartsText);
    const reference = imageReferenceOf(
      api.account.id,
      names.imageRepository,
      image.tag
    );
    if (!isPushed) {
      yield* buildAndPush(deployed, image, reference).pipe(
        Effect.ensuring(removeLocalImage(reference))
      );
    }
    yield* deployChrome(step, image.tag, reference);
    yield* Console.log(
      chromeReadyText((yield* Clock.currentTimeMillis) - startedAt)
    );
  },
  (effect, { instance }) =>
    effect.pipe(
      Effect.catchTags({
        CloudflareLoginFailed: asSetupFailed,
        CloudflareNotReached: asSetupFailed,
        CloudflareRefused: asSetupFailed,
        WorkerIsNotBilly: asSetupFailed,
      }),
      adviseOnFailure(Effect.succeed(chromeFailedText(instance)))
    )
);
