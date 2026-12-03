const importedViaLine = /^\s+Imported via ".*" from file '(?<importer>.+)'$/u;
const errorLine = /^(?<file>[^\s(][^(]*)\(\d+,\d+\): error /u;

export const importersOf = (
  explainFilesOutput: string
): ReadonlyMap<string, string> => {
  const firstImporterOf = new Map<string, string>();
  let currentFile: string | undefined;
  for (const line of explainFilesOutput.split("\n")) {
    if (line.length > 0 && !line.startsWith(" ")) {
      currentFile = line;
      continue;
    }
    const importer = importedViaLine.exec(line)?.groups?.["importer"];
    if (
      currentFile !== undefined &&
      importer !== undefined &&
      !firstImporterOf.has(currentFile)
    ) {
      firstImporterOf.set(currentFile, importer);
    }
  }
  return firstImporterOf;
};

export const importChainOf = (
  file: string,
  firstImporterOf: ReadonlyMap<string, string>
): readonly string[] => {
  const chain = [file];
  let next = firstImporterOf.get(file);
  while (next !== undefined && !chain.includes(next)) {
    chain.unshift(next);
    next = firstImporterOf.get(next);
  }
  return chain;
};

export const errorFilesOf = (compilerOutput: string): readonly string[] => [
  ...new Set(
    compilerOutput
      .split("\n")
      .map((line) => errorLine.exec(line)?.groups?.["file"])
      .filter((file) => file !== undefined)
  ),
];

export const renderImportChains = (
  errorFiles: readonly string[],
  firstImporterOf: ReadonlyMap<string, string>
): string =>
  errorFiles
    .map((file) => importChainOf(file, firstImporterOf))
    .filter((chain) => chain.length > 1)
    .map(
      (chain) =>
        `${chain.at(-1)} is reached from control: ${chain.join(" -> ")}`
    )
    .join("\n");
