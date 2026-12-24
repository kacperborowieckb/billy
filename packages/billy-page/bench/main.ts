import { mkdirSync, writeFileSync } from "node:fs";
import nodePath from "node:path";
import { parseArgs } from "node:util";

import { hostilePage } from "./hostile-page.ts";
import type { BenchOptions, BenchSurface } from "./open-bench.ts";
import { benchSurfaces, openBench } from "./open-bench.ts";
import { readPageFolder } from "./page-folder.ts";

const usage = `Usage: pnpm --filter @repo/billy-page bench <page folder | hostile> --out <folder> [--surface live|copy] [--theme light|dark] [--text-scale <number>]

Draws the page at phone size with no deploy. Writes picture.png and report.json to the out folder and prints the report.
A page folder holds layout.html and drawing.json. The path starts at the folder where you run the command.`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    surface: { type: "string", default: "copy" },
    theme: { type: "string", default: "light" },
    "text-scale": { type: "string", default: "1" },
  },
});

const callerFolder = process.env["INIT_CWD"] ?? process.cwd();
const [pageName] = positionals;
const surface = benchSurfaces.find((known) => known === values.surface);
const theme = (["light", "dark"] as const).find(
  (known) => known === values.theme
);
const textScale = Number(values["text-scale"]);

const run = async (
  name: string,
  out: string,
  options: BenchOptions & { surface: BenchSurface }
) => {
  const bench = await openBench();
  try {
    const drawing =
      name === "hostile"
        ? hostilePage
        : readPageFolder(nodePath.resolve(callerFolder, name));
    const seen = await bench.draw(drawing, options);
    const picture = await seen.picture();
    await seen.close();
    const tapped = await bench.draw(drawing, options);
    await tapped.tapEverything();
    const report = JSON.stringify(await tapped.report(), null, 2);
    await tapped.close();
    const folder = nodePath.resolve(callerFolder, out);
    mkdirSync(folder, { recursive: true });
    writeFileSync(nodePath.join(folder, "picture.png"), picture);
    writeFileSync(nodePath.join(folder, "report.json"), `${report}\n`);
    console.log(report);
    console.log(`Wrote picture.png and report.json to ${folder}`);
  } finally {
    await bench.close();
  }
};

if (
  pageName === undefined ||
  values.out === undefined ||
  surface === undefined ||
  theme === undefined ||
  !(textScale > 0)
) {
  console.error(usage);
  process.exitCode = 1;
} else {
  await run(pageName, values.out, { surface, textScale, theme });
}
