export type Wait = (milliseconds: number) => Promise<unknown>;

let latestRun = 0;

export const hasStarted = () => latestRun > 0;

export const pause: Wait = (milliseconds) => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(() => resolve(undefined), milliseconds);
  return promise;
};

export const waitsOfNewRun = (): Wait => {
  latestRun += 1;
  const run = latestRun;
  return (milliseconds) => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    setTimeout(() => {
      if (run === latestRun) {
        resolve(undefined);
      }
    }, milliseconds);
    return promise;
  };
};

export const stop = Symbol("stop");

export const inSequence = <Item>(
  items: readonly Item[],
  run: (item: Item, index: number) => Promise<unknown>
) => {
  const step = async (index: number): Promise<unknown> => {
    if (index < items.length) {
      const result = await run(items[index], index);
      if (result !== stop) {
        return step(index + 1);
      }
      return stop;
    }
  };
  return step(0);
};
