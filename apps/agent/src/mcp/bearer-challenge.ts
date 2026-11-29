const challengePartPattern =
  /(?<name>[!#$%&'*+.^`|~\w-]+)(?:\s*=\s*(?:"(?<quoted>(?:[^"\\]|\\.)*)"|(?<token>[^\s,"]+)))?/gu;

const valueOf = ({ quoted, token }: Record<string, string | undefined>) =>
  quoted?.replaceAll(/\\(?<escaped>.)/gu, "$<escaped>") ?? token;

const bearerParametersOf = (header: string) => {
  const parameters: [name: string, value: string][] = [];
  let isBearer = false;
  for (const { groups = {} } of header.matchAll(challengePartPattern)) {
    const name = groups["name"]?.toLowerCase() ?? "";
    const value = valueOf(groups);
    if (value === undefined) {
      isBearer = name === "bearer";
    } else if (isBearer) {
      parameters.push([name, value]);
    }
  }
  return parameters;
};

export const bearerParameterOf = (header: string, parameterName: string) =>
  bearerParametersOf(header).find(([name]) => name === parameterName)?.[1];
