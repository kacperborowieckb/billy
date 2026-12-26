import { Option, Schema } from "effect";

import { KeyedQueue } from "../mcp/keyed-queue.ts";
import { installChromeScript } from "./chrome-scripts.ts";
import { baseImage, makeChromeSnapshot } from "./make-chrome-snapshot.ts";

export const chromeSnapshotKey = "chrome-snapshot";

export const chromeSnapshotMaxAgeMillis = 7 * 24 * 60 * 60 * 1000;

const makeQueue = "make";

const recipe = `${baseImage}\n${installChromeScript}`;

const ChromeSnapshotSchema = Schema.Struct({
  id: Schema.String,
  recipe: Schema.String,
  madeAt: Schema.Number,
});

type ChromeSnapshot = typeof ChromeSnapshotSchema.Type;

type IsGood = (snapshot: ChromeSnapshot) => boolean;

const decodeSnapshot = Schema.decodeUnknownOption(ChromeSnapshotSchema);

const hasRecipe: IsGood = (snapshot) => snapshot.recipe === recipe;

const isFresh: IsGood = (snapshot) =>
  hasRecipe(snapshot) &&
  Date.now() - snapshot.madeAt < chromeSnapshotMaxAgeMillis;

export class ChromeSnapshots {
  readonly #storage: DurableObjectStorage;

  readonly #machine: () => Container;

  readonly #queue = new KeyedQueue();

  constructor(storage: DurableObjectStorage, machine: () => Container) {
    this.#storage = storage;
    this.#machine = machine;
  }

  usableId(lostId?: string) {
    return this.#idOf(
      (snapshot) => hasRecipe(snapshot) && snapshot.id !== lostId
    );
  }

  freshId() {
    return this.#idOf(isFresh);
  }

  async #idOf(isGood: IsGood) {
    return (
      (await this.#keptId(isGood)) ??
      (await this.#queue.run(
        makeQueue,
        async () => (await this.#keptId(isGood)) ?? (await this.#make())
      ))
    );
  }

  async #keptId(isGood: IsGood) {
    const kept = decodeSnapshot(await this.#storage.get(chromeSnapshotKey));
    return Option.getOrUndefined(Option.filter(kept, isGood))?.id;
  }

  async #make() {
    const id = await makeChromeSnapshot(this.#machine());
    await this.#storage.put(chromeSnapshotKey, {
      id,
      recipe,
      madeAt: Date.now(),
    } satisfies ChromeSnapshot);
    return id;
  }
}
