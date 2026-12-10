import { readFile } from "node:fs/promises";

import { PDFDocument } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";

import { textPdf } from "../../eval/text-pdf.ts";
import { boardReportFile, vendorNewsletterFile } from "./job-seeds.ts";

const fixtureUrl = (name: string) =>
  new URL(`fixtures/${name}`, import.meta.url);

describe("Background Job PDF fixtures", () => {
  it.each([boardReportFile, vendorNewsletterFile])(
    "$name is the PDF that the Eval seed builds from its pages",
    async ({ name, pages }) => {
      const committed = new Uint8Array(await readFile(fixtureUrl(name)));

      expect(committed).toStrictEqual(textPdf(pages));
      const document = await PDFDocument.load(committed);
      expect(document.getPageCount()).toBe(pages.length);
    }
  );
});
