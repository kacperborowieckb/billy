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

const tokensStyle = textFollowsThePerson(
  readFileSync(
    fileURLToPath(import.meta.resolve("@repo/tokens/tokens.css")),
    "utf-8"
  )
);

const bodyConstants = async () => {
  const bodyScript = await scriptOf("src/body/main.ts");
  return constants({
    bodyScript,
    bodyScriptHash: hashOf(bodyScript),
    bodyStyle: `${tokensStyle}\n${readFileSync(pathOf("src/body/kit.css"), "utf-8")}`,
  });
};

const liveConstants = async () => {
  const liveScript = await scriptOf("src/live/main.ts");
  return constants({ liveScript, liveScriptHash: hashOf(liveScript) });
};

const telegramConstants = async () => {
  const telegramScript = await scriptOf("src/telegram/main.ts");
  return constants({
    telegramScript,
    telegramScriptHash: hashOf(telegramScript),
    telegramStyle: `${tokensStyle}\n${readFileSync(pathOf("src/telegram/telegram.css"), "utf-8")}`,
  });
};

const liveViewConstants = async () => {
  const liveViewScript = await scriptOf("src/live-view/main.ts");
  return constants({
    liveViewScript,
    liveViewScriptHash: hashOf(liveViewScript),
    liveViewStyle: `${tokensStyle}\n${readFileSync(pathOf("src/live-view/live-view.css"), "utf-8")}`,
  });
};

const outputsInOrderOfUse = [
  ["src/generated/body.ts", bodyConstants],
  ["src/generated/live.ts", liveConstants],
  ["src/generated/telegram.ts", telegramConstants],
  ["src/generated/live-view.ts", liveViewConstants],
] as const;

const isCurrent = (file: string, content: string) => {
  try {
    return readFileSync(pathOf(file), "utf-8") === content;
  } catch {
    return false;
  }
};

const isCheck = process.argv.includes("--check");
const stale: string[] = [];

for (const [file, contentOf] of outputsInOrderOfUse) {
  // oxlint-disable-next-line no-await-in-loop
  const content = await contentOf();
  if (!isCheck) {
    writeFileSync(pathOf(file), content);
  } else if (!isCurrent(file, content)) {
    stale.push(file);
  }
}

if (stale.length > 0) {
  console.error(
    `${stale.join(" and ")} out of date. Run pnpm --filter @repo/billy-page build.`
  );
  process.exitCode = 1;
}
