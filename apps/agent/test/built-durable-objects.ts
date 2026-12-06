export const builtDurableObjectNames = {
  personalAgents: new Set<string>(),
  mcpHubs: new Set<string>(),
};

export const recordBuiltObject = (
  names: Set<string>,
  ctx: DurableObjectState
) => {
  if (ctx.id.name !== undefined) {
    names.add(ctx.id.name);
  }
};

export const forgetBuiltObjects = () => {
  builtDurableObjectNames.personalAgents.clear();
  builtDurableObjectNames.mcpHubs.clear();
};
