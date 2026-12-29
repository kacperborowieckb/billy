export const operationKeyOf = <Tool extends string, Op extends string>(
  toolName: Tool,
  op: Op
) => `${toolName}.${op}` as const;

export const operationText = (toolName: string, op: string) =>
  `${toolName} with op ${op}`;
