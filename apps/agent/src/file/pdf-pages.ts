import { PDFDocument } from "@cantoo/pdf-lib";
import { Effect } from "effect";

export interface PageRange {
  readonly firstPage: number;
  readonly lastPage: number;
}

const pageIndexesOf = ({ firstPage, lastPage }: PageRange) =>
  Array.from(
    { length: lastPage - firstPage + 1 },
    (_, offset) => firstPage - 1 + offset
  );

const copiedPages = async (bytes: Uint8Array, range: PageRange) => {
  const source = await PDFDocument.load(bytes, { updateMetadata: false });
  const copy = await PDFDocument.create({ updateMetadata: false });
  const pages = await copy.copyPages(source, pageIndexesOf(range));
  for (const page of pages) {
    copy.addPage(page);
  }
  return copy.save();
};

export const pdfPagesOf = (bytes: Uint8Array, range: PageRange) =>
  Effect.tryPromise(() => copiedPages(bytes, range));
