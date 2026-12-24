import { mkdirSync, writeFileSync } from "node:fs";
import nodePath from "node:path";
import { parseArgs } from "node:util";

import { hostilePage } from "./hostile-page.ts";
import type {
  Bench,
  BenchEngine,
  BenchOptions,
  BenchSurface,
} from "./open-bench.ts";
import { benchEngines, benchSurfaces, openBench } from "./open-bench.ts";
import { readPageFolder } from "./page-folder.ts";

const usage = `Usage: pnpm --filter @repo/billy-page bench <page folder | hostile | page address> --out <folder> [--surface live|copy|telegram|app] [--engine chrome|webkit] [--theme light|dark] [--text-scale <number>]

Draws the page at phone size with no deploy. Writes picture.png and report.json to the out folder and prints the report.
A page folder holds layout.html and drawing.json. The path starts at the folder where you run the command.
A page address is the address of the Telegram page on a local Worker, with the signed launch fields after "#".`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string" },
    surface: { type: "string", default: "copy" },
    engine: { type: "string", default: "chrome" },
    theme: { type: "string", default: "light" },
    "text-scale": { type: "string", default: "1" },
  },
});

const callerFolder = process.env["INIT_CWD"] ?? process.cwd();
const [pageName] = positionals;
const surface = benchSurfaces.find((known) => known === values.surface);
const engine = benchEngines.find((known) => known === values.engine);
const theme = (["light", "dark"] as const).find(
  (known) => known === values.theme
);
const textScale = Number(values["text-scale"]);

interface BenchRun extends BenchOptions {
  readonly surface: BenchSurface;
  readonly engine: BenchEngine;
}

const openerOf = (bench: Bench, name: string, options: BenchOptions) => {
  if (name.startsWith("http://") || name.startsWith("https://")) {
    return () => bench.openTelegramPage(name);
  }
  const drawing =
    name === "hostile"
      ? hostilePage
      : readPageFolder(nodePath.resolve(callerFolder, name));
  return () => bench.draw(drawing, options);
};

const run = async (
  name: string,
  out: string,
  { engine: browserEngine, ...options }: BenchRun
) => {
  const bench = await openBench(browserEngine);
  try {
    const open = openerOf(bench, name, options);
    const seen = await open();
    const picture = await seen.picture();
    await seen.close();
    const tapped = await open();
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
  engine === undefined ||
  theme === undefined ||
  !(textScale > 0)
) {
  console.error(usage);
  process.exitCode = 1;
} else {
  await run(pageName, values.out, { engine, surface, textScale, theme });
}
