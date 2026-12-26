import { Clock, Console, Effect, Option } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import {
  findPinnedReference,
  taggedReferenceOf,
} from "../cloudflare/container-registry.ts";
import { isLinkedToContainer } from "../instance/container-application.ts";
import { instanceNamesOf } from "../instance/instance-names.ts";
import { readInstanceWorker } from "../instance/instance-worker.ts";
import { readChromeImage } from "./chrome-image.ts";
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

const deployedTagOf = ({ worker }: DeployedInstance) =>
  readSetupRecord(worker.vars)?.chromeImage;

const needsChrome = Effect.fnUntraced(function* needsChrome(
  deployed: DeployedInstance,
  { tag }: ChromeImage
) {
  const deployedTag = deployedTagOf(deployed);
  if (!usesOwnChrome(deployed.worker.vars)) {
    const operatorWentBack = deployedTag !== undefined;
    return !operatorWentBack;
  }
  return (
    deployedTag !== tag ||
    !(yield* isLinkedToContainer(deployed.api, deployed.names))
  );
});

const registryImageOf = (
  { names }: DeployedInstance,
  { tag }: ChromeImage
) => ({ repository: names.imageRepository, tag });

const findPushedImage = (deployed: DeployedInstance, image: ChromeImage) =>
  findPinnedReference(deployed.api, registryImageOf(deployed, image));

const buildAndPush = Effect.fnUntraced(function* buildAndPush(
  deployed: DeployedInstance,
  image: ChromeImage
) {
  const { api, worker } = deployed;
  const taggedImage = taggedReferenceOf(api, registryImageOf(deployed, image));
  yield* Console.log("Building the image. This can take 5 minutes...");
  const config = yield* configOfWorker(deployed, { vars: worker.vars });
  yield* buildImage(image.folder, taggedImage).pipe(
    Effect.andThen(Console.log("Sending the image to Cloudflare...")),
    Effect.andThen(pushImage(config, taggedImage)),
    Effect.ensuring(removeLocalImage(taggedImage))
  );
  const pushedImage = yield* findPushedImage(deployed, image);
  return (
    pushedImage ??
    (yield* new SetupFailed({
      message: "Cloudflare does not show the image that setup sent.",
    }))
  );
});

const deployContainer = Effect.fnUntraced(function* deployContainer(
  step: ChromeStep,
  pinnedReference: string
) {
  const deployed = yield* readDeployedInstance(step);
  yield* deployWorker({
    config: yield* configOfWorker(deployed, {
      vars: deployed.worker.vars,
      chromeImage: pinnedReference,
    }),
    secrets: {},
  });
});

const switchToOwnChrome = Effect.fnUntraced(function* switchToOwnChrome(
  step: ChromeStep,
  { tag }: ChromeImage
) {
  const deployed = yield* readDeployedInstance(step);
  yield* deployWorker({
    config: yield* configOfWorker(deployed, {
      vars: withOwnChrome(deployed.worker.vars, tag),
    }),
    secrets: {},
  });
});

const asSetupFailed = ({ message }: { readonly message: string }) =>
  Effect.fail(new SetupFailed({ message }));

export const addChrome = Effect.fnUntraced(
  function* addChrome(step: ChromeStep) {
    const { instance, release } = step;
    const deployed = yield* readDeployedInstance(step);
    const image = yield* readChromeImage(release.shipped);
    if (!(yield* needsChrome(deployed, image))) {
      return;
    }
    const pushedImage = yield* findPushedImage(deployed, image);
    if (pushedImage === undefined && !(yield* isDockerRunning)) {
      yield* Console.log(
        dockerMissingText(instance, deployedTagOf(deployed) !== undefined)
      );
      return;
    }
    const startedAt = yield* Clock.currentTimeMillis;
    yield* Console.log(chromeStartsText);
    const pinnedReference =
      pushedImage ?? (yield* buildAndPush(deployed, image));
    yield* Console.log(
      "Deploying Billy with his Chrome. This can take 5 minutes..."
    );
    yield* deployContainer(step, pinnedReference);
    yield* switchToOwnChrome(step, image);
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
