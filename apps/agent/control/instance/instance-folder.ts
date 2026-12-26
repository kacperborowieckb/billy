import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import nodePath from "node:path";

import { Effect } from "effect";

const configFolder = () =>
  process.env["XDG_CONFIG_HOME"] || nodePath.join(homedir(), ".config");

export const instanceFolderOf = (accountId: string, instance: string) =>
  nodePath.join(configFolder(), "billy", accountId, instance);

export const folderExists = (folder: string) =>
  Effect.sync(() => existsSync(folder));

export const removeFolder = (folder: string) =>
  Effect.sync(() => rmSync(folder, { recursive: true, force: true }));
