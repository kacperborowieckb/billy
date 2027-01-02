export interface RunPlace {
  readonly runId: string;
  readonly ownerId?: string | undefined;
}

const pathOf = (...parts: readonly (string | undefined)[]) =>
  parts
    .filter((part) => part !== undefined)
    .map(encodeURIComponent)
    .join("/");

export const runAddressOf = ({ runId, ownerId }: RunPlace) =>
  `#/runs/${pathOf(runId, ownerId)}`;

export const tryAddressOf = ({ runId, ownerId }: RunPlace, step: number) =>
  `#/try/run/${pathOf(runId, String(step), ownerId)}`;

export const runQueryOf = ({ runId, ownerId }: RunPlace) => ({
  run: runId,
  ...(ownerId === undefined ? {} : { owner: ownerId }),
});
