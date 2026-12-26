export const registryPasswordOf = (
  accountId: string,
  permissions: readonly string[]
) => `${accountId}:${permissions.join("+")}`;

export const registryLoginIn = (authorization: string | null) => {
  const encoded =
    authorization?.match(/^Basic (?<login>.+)$/u)?.groups?.["login"];
  const [username, accountId, permissions] = Buffer.from(
    encoded ?? "",
    "base64"
  )
    .toString("utf-8")
    .split(":");
  return username === "v1" && accountId !== undefined
    ? { accountId, permissions: permissions?.split("+") ?? [] }
    : undefined;
};
