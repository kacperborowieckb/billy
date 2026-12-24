import { readFileSync } from "node:fs";
import nodePath from "node:path";

import type { PageDrawing } from "../src/page-drawing.ts";

export const readPageFolder = (folder: string): PageDrawing => {
  const drawing: Omit<PageDrawing, "layout"> = JSON.parse(
    readFileSync(nodePath.join(folder, "drawing.json"), "utf-8")
  );
  return {
    ...drawing,
    layout: readFileSync(nodePath.join(folder, "layout.html"), "utf-8"),
  };
};
