import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect } from "effect";

import { registryHost } from "../cloudflare/container-registry.ts";
import { agentRoot } from "../workspace.ts";
import type { ShippedConfig } from "./release.ts";
import { SetupFailed } from "./setup-failed.ts";

const tagLength = 12;

export interface ChromeImage {
  readonly folder: string;
  readonly tag: string;
}

const dockerfileIn = ({ containers }: ShippedConfig) => {
  const image = containers?.[0]?.images?.["chrome"];
  return image !== undefined && "dockerfile" in image
    ? image.dockerfile
    : undefined;
};

const tagOf = (folder: string) => {
  const hash = createHash("sha256");
  const files = readdirSync(folder).filter((name) => !name.startsWith("."));
  for (const file of files.toSorted()) {
    const content = readFileSync(nodePath.join(folder, file));
    hash.update(`${file}\n${content.length}\n`).update(content);
  }
  return hash.digest("hex").slice(0, tagLength);
};

export const readChromeImage = Effect.fnUntraced(function* readChromeImage(
  shipped: ShippedConfig
) {
  const dockerfile = dockerfileIn(shipped);
  if (dockerfile === undefined) {
    return yield* new SetupFailed({
      message: "wrangler.jsonc of this clone names no Dockerfile for Chrome.",
    });
  }
  const folder = nodePath.dirname(nodePath.resolve(agentRoot, dockerfile));
  return { folder, tag: tagOf(folder) } satisfies ChromeImage;
});

export const imageReferenceOf = (
  accountId: string,
  repository: string,
  tag: string
) => `${registryHost}/${accountId}/${repository}:${tag}`;
