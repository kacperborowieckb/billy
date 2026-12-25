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

export const inSequence = <Item>(
  items: readonly Item[],
  run: (item: Item, index: number) => Promise<unknown>
) => {
  const step = async (index: number): Promise<void> => {
    if (index < items.length) {
      await run(items[index], index);
      await step(index + 1);
    }
  };
  return step(0);
};
