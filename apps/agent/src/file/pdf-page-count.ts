import { PDFDocument } from "@cantoo/pdf-lib";
import { Effect, Option } from "effect";

const pageCountOf = async (bytes: Uint8Array) => {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  return document.getPageCount();
};

export const pdfPageCountOf = (bytes: Uint8Array) =>
  Effect.tryPromise(() => pageCountOf(bytes)).pipe(
    Effect.option,
    Effect.map(Option.getOrUndefined)
  );
