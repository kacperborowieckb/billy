const bindingNamesIn = (node: unknown): readonly string[] => {
  if (Array.isArray(node)) {
    return node.flatMap(bindingNamesIn);
  }
  if (typeof node !== "object" || node === null) {
    return [];
  }
  const { binding } = node as { binding?: unknown };
  return [
    ...(typeof binding === "string" ? [binding] : []),
    ...Object.values(node).flatMap(bindingNamesIn),
  ];
};

export const wranglerBindingNames = (rawConfig: {
  readonly durable_objects?: {
    readonly bindings?: readonly { readonly name: string }[];
  };
  readonly ratelimits?: readonly { readonly name: string }[];
  readonly vars?: unknown;
}): readonly string[] => {
  const {
    durable_objects: durableObjects,
    ratelimits,
    vars: _vars,
    ...others
  } = rawConfig;
  return [
    ...(durableObjects?.bindings ?? []).map(({ name }) => name),
    ...(ratelimits ?? []).map(({ name }) => name),
    ...bindingNamesIn(others),
  ].toSorted();
};
