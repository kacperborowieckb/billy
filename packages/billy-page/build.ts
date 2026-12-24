import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const pathOf = (file: string) => fileURLToPath(new URL(file, import.meta.url));

const pixelsInRem = 16;

const textFollowsThePerson = (css: string) =>
  css.replaceAll(/^ {2}--text-[a-z-]+: .*$/gmu, (line) =>
    line.replaceAll(
      /(?<pixels>\d+)px/gu,
      (_, pixels: string) => `${Number(pixels) / pixelsInRem}rem`
    )
  );

const scriptOf = async (entry: string) => {
  const { outputFiles } = await build({
    bundle: true,
    entryPoints: [pathOf(entry)],
    format: "iife",
    legalComments: "none",
    target: ["es2022", "safari16.4"],
    write: false,
  });
  return outputFiles[0]?.text ?? "";
};

const hashOf = (script: string) =>
  `sha256-${createHash("sha256").update(script).digest("base64")}`;

const constants = (values: Record<string, string>) =>
  Object.entries(values)
    .map(
      ([name, value]) =>
        `export const ${name} = [\n${value
          .split("\n")
          .map((line) => `  ${JSON.stringify(line)},\n`)
          .join("")}].join("\\n");\n`
    )
    .join("\n");

const [bodyScript, liveScript] = await Promise.all([
  scriptOf("src/body/main.ts"),
  scriptOf("src/live/main.ts"),
]);

const tokensStyle = textFollowsThePerson(
  readFileSync(
    fileURLToPath(import.meta.resolve("@repo/tokens/tokens.css")),
    "utf-8"
  )
);

const outputs = {
  "src/generated/body.ts": constants({
    bodyScript,
    bodyScriptHash: hashOf(bodyScript),
    bodyStyle: `${tokensStyle}\n${readFileSync(pathOf("src/body/kit.css"), "utf-8")}`,
  }),
  "src/generated/live.ts": constants({
    liveScript,
    liveScriptHash: hashOf(liveScript),
  }),
};

const isCurrent = ([file, content]: readonly [string, string]) => {
  try {
    return readFileSync(pathOf(file), "utf-8") === content;
  } catch {
    return false;
  }
};

if (process.argv.includes("--check")) {
  const stale = Object.entries(outputs)
    .filter((output) => !isCurrent(output))
    .map(([file]) => file);
  if (stale.length > 0) {
    console.error(
      `${stale.join(" and ")} out of date. Run pnpm --filter @repo/billy-page build.`
    );
    process.exitCode = 1;
  }
} else {
  for (const [file, content] of Object.entries(outputs)) {
    writeFileSync(pathOf(file), content);
  }
}
