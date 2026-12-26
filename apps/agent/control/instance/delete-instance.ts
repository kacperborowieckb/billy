import { Console, Duration, Effect, Option } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import {
  allDeletedText,
  checkText,
  confirmationText,
  deletedText,
  leftText,
  notCheckedText,
  notDeletedText,
  nothingFoundText,
  onlyYouText,
  webhookStartText,
  webhookText,
  webhookWithoutWorkerText,
  wrongNameText,
} from "./delete-texts.ts";
import { folderExists, removeFolder } from "./instance-folder.ts";
import { instanceNamesOf } from "./instance-names.ts";
import type { InstanceNames } from "./instance-names.ts";
import {
  allReferences,
  findPartsBesideWorker,
  referencesByName,
  referencesOfWorker,
  workerPart,
} from "./instance-parts.ts";
import type { InstancePart, PartReferences } from "./instance-parts.ts";
import { readInstanceWorker } from "./instance-worker.ts";
import type { InstanceWorker } from "./instance-worker.ts";
import { removeTelegramWebhook } from "./telegram-webhook-removal.ts";

const lateListChecks = 6;

const lateListPause = Duration.seconds(5);

const folderPart = (folder: string): InstancePart => ({
  label: `Files on this computer: ${folder}`,
  remove: removeFolder(folder),
});

const workerParts = (api: AccountApi, worker: Option.Option<InstanceWorker>) =>
  Option.toArray(worker).map((found) => workerPart(api, found));

const removePart = (part: InstancePart) =>
  part.remove.pipe(
    Effect.matchEffect({
      onSuccess: () => Console.log(deletedText(part)).pipe(Effect.as(true)),
      onFailure: ({ message }) =>
        Console.log(notDeletedText(part, message)).pipe(Effect.as(false)),
    })
  );

const removeAll = Effect.fnUntraced(function* removeAll(
  parts: readonly InstancePart[]
) {
  const notRemoved: InstancePart[] = [];
  for (const part of parts) {
    if (!(yield* removePart(part))) {
      notRemoved.push(part);
    }
  }
  return notRemoved;
});

const removeWorkerFirst = Effect.fnUntraced(function* removeWorkerFirst(
  api: AccountApi,
  worker: Option.Option<InstanceWorker>,
  otherParts: readonly InstancePart[]
) {
  if (Option.isNone(worker)) {
    yield* Console.log(webhookWithoutWorkerText);
    return yield* removeAll(otherParts);
  }
  yield* Console.log(webhookStartText);
  yield* Console.log(
    webhookText(yield* removeTelegramWebhook(api, worker.value.name))
  );
  const part = workerPart(api, worker.value);
  const isWorkerGone = yield* removePart(part);
  return isWorkerGone ? yield* removeAll(otherParts) : [part, ...otherParts];
});

const findAll = Effect.fnUntraced(function* findAll(
  api: AccountApi,
  names: InstanceNames,
  referencesFor: (worker: Option.Option<InstanceWorker>) => PartReferences
) {
  const worker = yield* readInstanceWorker(api, names);
  const otherParts = yield* findPartsBesideWorker(
    api,
    names,
    referencesFor(worker)
  );
  return { worker, otherParts };
});

const findLeft = Effect.fnUntraced(function* findLeft(
  api: AccountApi,
  names: InstanceNames,
  references: PartReferences
) {
  const { worker, otherParts } = yield* findAll(api, names, () => references);
  return [...workerParts(api, worker), ...otherParts];
});

const findLeftAfterLateLists = Effect.fnUntraced(
  function* findLeftAfterLateLists(
    api: AccountApi,
    names: InstanceNames,
    references: PartReferences
  ) {
    let left = yield* findLeft(api, names, references);
    for (let check = 1; check < lateListChecks && left.length > 0; check += 1) {
      yield* Effect.sleep(lateListPause);
      left = yield* findLeft(api, names, references);
    }
    return left;
  }
);

const referencesFor =
  (names: InstanceNames) => (worker: Option.Option<InstanceWorker>) =>
    Option.match(worker, {
      onNone: () => referencesByName(names),
      onSome: (found) => referencesOfWorker(found, names),
    });

const reportWhatIsLeft = Effect.fnUntraced(function* reportWhatIsLeft(
  api: AccountApi,
  names: InstanceNames,
  {
    references,
    notRemoved,
  }: {
    readonly references: PartReferences;
    readonly notRemoved: readonly InstancePart[];
  }
) {
  const find = notRemoved.length === 0 ? findLeftAfterLateLists : findLeft;
  return yield* find(api, names, references).pipe(
    Effect.matchEffect({
      onSuccess: (left) =>
        left.length === 0
          ? Effect.succeed(true)
          : Console.log(leftText(left)).pipe(Effect.as(false)),
      onFailure: ({ message }) =>
        Console.log(notCheckedText(notRemoved, message)).pipe(Effect.as(false)),
    })
  );
});

export interface DeleteInstanceOptions<E, R> {
  readonly api: AccountApi;
  readonly instance: string;
  readonly folder: string;
  readonly askForName: (instance: string) => Effect.Effect<string, E, R>;
}

export const deleteInstance = Effect.fnUntraced(function* deleteInstance<E, R>({
  api,
  instance,
  folder,
  askForName,
}: DeleteInstanceOptions<E, R>) {
  const names = instanceNamesOf(instance);
  const { worker, otherParts } = yield* findAll(
    api,
    names,
    referencesFor(names)
  );
  const localParts = (yield* folderExists(folder)) ? [folderPart(folder)] : [];
  const parts = [...workerParts(api, worker), ...otherParts, ...localParts];
  if (parts.length === 0) {
    yield* Console.log(nothingFoundText(api.account.name, instance));
    yield* Console.log(onlyYouText);
    return true;
  }

  yield* Console.log(
    confirmationText({
      accountName: api.account.name,
      instance,
      parts,
      hasWorker: Option.isSome(worker),
    })
  );
  if ((yield* askForName(instance)) !== instance) {
    yield* Console.log(wrongNameText);
    return false;
  }

  const notRemoved = yield* removeWorkerFirst(api, worker, otherParts);
  yield* Console.log(checkText);
  const nothingIsLeft = yield* reportWhatIsLeft(api, names, {
    references: allReferences(
      referencesFor(names)(worker),
      referencesByName(names)
    ),
    notRemoved,
  });
  if (nothingIsLeft) {
    yield* removeAll(localParts);
    yield* Console.log(allDeletedText(instance));
    yield* Console.log(onlyYouText);
  }
  return nothingIsLeft;
});
