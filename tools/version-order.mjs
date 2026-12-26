const versionParts = (version) =>
  version.replace(/^\D*/u, "").split(".").map(Number);

export const isVersionAtLeast = (version, lowest) => {
  const parts = versionParts(version);
  const lowestParts = versionParts(lowest);
  const different = lowestParts.findIndex(
    (part, index) => part !== parts[index]
  );
  return different === -1 || parts[different] > lowestParts[different];
};
