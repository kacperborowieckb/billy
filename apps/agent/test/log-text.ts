export const logTextOf = (parts: readonly unknown[]) =>
  parts
    .map((part) => (typeof part === "string" ? part : JSON.stringify(part)))
    .join(" ");
