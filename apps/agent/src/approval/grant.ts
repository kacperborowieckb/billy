export interface CallGrant {
  readonly kind: string;
  readonly argument: string;
  readonly target: string;
}

const maxGrantTargetLength = 64;

export const grantKindOf = (catalogId: string, tool: string) =>
  `${catalogId}/${tool}/send`;

export const calledToolOfGrantKind = (kind: string) => {
  const [catalogId = "", ...rest] = kind.split("/");
  return { catalogId, tool: rest.slice(0, -1).join("/") };
};

export const grantTargetOf = (value: unknown): string | undefined => {
  const single = Array.isArray(value) && value.length === 1 ? value[0] : value;
  return typeof single === "string" &&
    single.trim() !== "" &&
    single.length <= maxGrantTargetLength
    ? single
    : undefined;
};
