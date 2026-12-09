import { documentExtractionInstructions } from "../src/file/document-extraction-instructions.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

const base64Keys: ReadonlySet<string> = new Set(["data", "file_data", "url"]);

const dataUrlPrefix = /^data:[^,]*,/u;

const base64In = (value: unknown): string | undefined => {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  for (const [key, field] of Object.entries(value)) {
    if (base64Keys.has(key) && typeof field === "string") {
      return field.replace(dataUrlPrefix, "");
    }
    const nested = base64In(field);
    if (nested !== undefined) {
      return nested;
    }
  }
  return undefined;
};

const pdfShownText = /\((?<shown>[^()]*)\)\s*Tj/gu;

export const fakeFileTextOf = (bytes: Buffer) => {
  const shown = [...bytes.toString("latin1").matchAll(pdfShownText)].map(
    (match) => match.groups?.shown ?? ""
  );
  return shown.length === 0
    ? `A file of ${bytes.byteLength} bytes with no text`
    : shown.join("\n");
};

export const isFakeExtractionRequest = (
  messages: (typeof ChatCompletionBodySchema.Type)["messages"]
) =>
  messages.some(
    ({ role, content }) =>
      role === "system" && content === documentExtractionInstructions
  );

export const fakeExtractionMessage = (body: unknown) => ({
  role: "assistant",
  content: fakeFileTextOf(Buffer.from(base64In(body) ?? "", "base64")),
});
