const importedViaLine = /^\s+Imported via ".*" from file '(?<importer>.+)'$/u;
const errorLine = /^(?<file>[^\s(][^(]*)\(\d+,\d+\): error /u;

export const importersOf = (
  explainFilesOutput: string
): ReadonlyMap<string, readonly string[]> => {
  const importersByFile = new Map<string, string[]>();
  let currentFile: string | undefined;
  for (const line of explainFilesOutput.split("\n")) {
    if (line.length > 0 && !line.startsWith(" ")) {
      currentFile = line;
      continue;
    }
    const importer = importedViaLine.exec(line)?.groups?.["importer"];
    if (currentFile !== undefined && importer !== undefined) {
      importersByFile.set(currentFile, [
        ...(importersByFile.get(currentFile) ?? []),
        importer,
      ]);
    }
  }
  return importersByFile;
};

const isControlFile = (file: string) => file.startsWith("control/");

export const importChainOf = (
  file: string,
  importersByFile: ReadonlyMap<string, readonly string[]>
): readonly string[] => {
  const chains: (readonly string[])[] = [[file]];
  const visited = new Set([file]);
  for (const chain of chains) {
    const [head] = chain;
    if (head !== undefined && isControlFile(head)) {
      return chain;
    }
    for (const importer of importersByFile.get(head ?? "") ?? []) {
      if (!visited.has(importer)) {
        visited.add(importer);
        chains.push([importer, ...chain]);
      }
    }
  }
  return [file];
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
  importersByFile: ReadonlyMap<string, readonly string[]>
): string =>
  errorFiles
    .map((file) => importChainOf(file, importersByFile))
    .filter((chain) => chain.length > 1)
    .map(
      (chain) =>
        `${chain.at(-1)} is reached from control: ${chain.join(" -> ")}`
    )
    .join("\n");
