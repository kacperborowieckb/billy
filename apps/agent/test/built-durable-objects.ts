const personalAgentNames = new Set<string>();
const mcpHubNames = new Set<string>();
const silencedPersonalAgentNames = new Set<string>();

const recordNameOf = (names: Set<string>, ctx: DurableObjectState) => {
  if (ctx.id.name !== undefined) {
    names.add(ctx.id.name);
  }
};

export const recordBuiltPersonalAgent = (ctx: DurableObjectState) =>
  recordNameOf(personalAgentNames, ctx);

export const recordBuiltMcpHub = (ctx: DurableObjectState) =>
  recordNameOf(mcpHubNames, ctx);

export const builtObjectNames = () => ({
  personalAgents: [...personalAgentNames],
  mcpHubs: [...mcpHubNames],
});

export const silencePersonalAgents = (names: readonly string[]) => {
  for (const name of names) {
    silencedPersonalAgentNames.add(name);
  }
};

export const isSilencedPersonalAgent = (name: string | undefined) =>
  name !== undefined && silencedPersonalAgentNames.has(name);

export const forgetBuiltObjects = () => {
  personalAgentNames.clear();
  mcpHubNames.clear();
  silencedPersonalAgentNames.clear();
};
