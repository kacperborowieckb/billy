import { spawnSync } from "node:child_process";
import path from "node:path";

import {
  errorFilesOf,
  importersOf,
  renderImportChains,
} from "./import-chain.ts";

const compilerEntry = path.join(
  import.meta.dirname,
  "../node_modules/typescript/bin/tsc"
);

const runCompiler = (extraArguments: readonly string[]) => {
  const result = spawnSync(
    process.execPath,
    [compilerEntry, "--project", "control/tsconfig.json", ...extraArguments],
    { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 }
  );
  return {
    status: result.status ?? 1,
    output: `${result.stdout}${result.stderr}`,
  };
};

const plain = runCompiler([]);
process.exitCode = plain.status;

if (plain.status !== 0) {
  console.error(plain.output);
  const explained = runCompiler(["--explainFiles"]);
  console.error(
    "The control project has only the Node types. A module that control reaches through imports must not import a module that needs the Worker types."
  );
  console.error(
    renderImportChains(
      errorFilesOf(plain.output),
      importersOf(explained.output)
    )
  );
}
