export interface Remembered<Value> {
  readonly key: string;
  readonly get: () => Value;
  readonly set: (value: Value) => void;
}

export interface PageMemory {
  readonly startDrawing: () => void;
  readonly remember: <Value>(name: string, initial: Value) => Remembered<Value>;
}

export const makePageMemory = (): PageMemory => {
  const values = new Map<string, unknown>();
  const uses = new Map<string, number>();
  return {
    startDrawing: () => uses.clear(),
    remember: <Value>(name: string, initial: Value) => {
      const use = (uses.get(name) ?? 0) + 1;
      uses.set(name, use);
      const key = `${name}#${use}`;
      return {
        key,
        get: () => (values.has(key) ? (values.get(key) as Value) : initial),
        set: (value) => {
          values.set(key, value);
        },
      };
    },
  };
};
