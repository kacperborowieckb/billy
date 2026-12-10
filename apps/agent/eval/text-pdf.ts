const pageWidth = 595;
const pageHeight = 842;
const leftMargin = 50;
const topLine = 790;
const lineHeight = 16;
const fontSize = 11;

const encoder = new TextEncoder();

const byteLength = (text: string) => encoder.encode(text).length;

const escapedPdfText = (line: string) =>
  line.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");

const contentStreamOf = (pageText: string) =>
  [
    "BT",
    `/F1 ${fontSize} Tf`,
    `${lineHeight} TL`,
    `${leftMargin} ${topLine} Td`,
    ...pageText.split("\n").map((line) => `(${escapedPdfText(line)}) Tj T*`),
    "ET",
  ].join("\n");

const fontObjectNumber = 3;
const firstPageObjectNumber = 4;

const pageObjectNumbersOf = (pageCount: number) =>
  Array.from(
    { length: pageCount },
    (_, index) => firstPageObjectNumber + index * 2
  );

const objectsOf = (pages: readonly string[]) => {
  const pageNumbers = pageObjectNumbersOf(pages.length);
  const pageObjects = pages.flatMap((pageText, index) => {
    const content = contentStreamOf(pageText);
    return [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 ${fontObjectNumber} 0 R >> >> /Contents ${(pageNumbers[index] ?? 0) + 1} 0 R >>`,
      `<< /Length ${byteLength(content)} >>\nstream\n${content}\nendstream`,
    ];
  });
  return [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageNumbers.map((number) => `${number} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...pageObjects,
  ];
};

const xrefEntry = (offset: number) =>
  `${String(offset).padStart(10, "0")} 00000 n \n`;

export const textPdf = (pages: readonly string[]): Uint8Array => {
  const objects = objectsOf(pages);
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = byteLength(body);
  const xref = [
    `xref\n0 ${objects.length + 1}\n`,
    "0000000000 65535 f \n",
    ...offsets.map(xrefEntry),
  ].join("");
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(body + xref + trailer);
};
