import { PDFDocument } from "@cantoo/pdf-lib";

export const pdfWithPages = async (pages: number) => {
  const document = await PDFDocument.create();
  for (let page = 0; page < pages; page += 1) {
    document.addPage([10, 10]);
  }
  return document.save();
};
