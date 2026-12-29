import { existsSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import nodePath from "node:path";

const pageFolder = nodePath.join(import.meta.dirname, "page");

const pageFilePattern = /^\/page\/(?<name>[a-z-]+\.(?:ts|css))$/u;

interface PageFile {
  readonly contentType: string;
  readonly text: string;
}

const textOf = (name: string) =>
  readFileSync(nodePath.join(pageFolder, name), "utf-8");

export const pageFileAt = (path: string): PageFile | undefined => {
  if (path === "/") {
    return {
      contentType: "text/html; charset=utf-8",
      text: textOf("index.html"),
    };
  }
  const name = pageFilePattern.exec(path)?.groups?.name;
  if (name === undefined || !existsSync(nodePath.join(pageFolder, name))) {
    return undefined;
  }
  return name.endsWith(".css")
    ? { contentType: "text/css; charset=utf-8", text: textOf(name) }
    : {
        contentType: "text/javascript; charset=utf-8",
        text: stripTypeScriptTypes(textOf(name)),
      };
};
