const importNameOf = (index: number) => `m${String(index).padStart(4, "0")}`;

export const renderMigrationsBundle = (folders: readonly string[]) => {
  const imports = folders.map(
    (folder, index) =>
      `import ${importNameOf(index)} from "./${folder}/migration.sql";`
  );
  const entries = folders.map(
    (folder, index) => `    "${folder}": ${importNameOf(index)},`
  );
  return [
    ...imports,
    "",
    "export default {",
    "  migrations: {",
    ...entries,
    "  },",
    "};",
    "",
  ].join("\n");
};
