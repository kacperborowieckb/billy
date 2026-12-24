export const ignoreFailure = () => null;

export const taskQueue = () => {
  let queue: Promise<unknown> = Promise.resolve();
  return async <Value>(task: () => Promise<Value>) => {
    const result = queue.then(task);
    queue = result.catch(ignoreFailure);
    return await result;
  };
};
