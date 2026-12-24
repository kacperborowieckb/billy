export type CopyForm = "pdf" | "picture";

export const copyViewports = {
  pdf: { width: 688, height: 1000 },
  picture: { width: 390, height: 844 },
} as const satisfies Record<
  CopyForm,
  { readonly width: number; readonly height: number }
>;

export const pdfPaper = {
  format: "a4",
  margin: { top: "16mm", right: "14mm", bottom: "16mm", left: "14mm" },
  printBackground: true,
} as const;

export const drawnPageSelector = (width: number) =>
  `html[data-problems][data-drawn-width="${width}"]`;
