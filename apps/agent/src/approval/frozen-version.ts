export interface FrozenVersionCall {
  readonly toolName: string;
  readonly input: unknown;
}

export interface FrozenVersion {
  readonly refusalOf: (call: FrozenVersionCall) => string | undefined;
  readonly heldArgumentsOf: (call: FrozenVersionCall) => ReadonlySet<string>;
}
