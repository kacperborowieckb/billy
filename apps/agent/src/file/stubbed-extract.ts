import { filePartsOf, isLongExtract } from "./file-parts.ts";
import type { MessageFile } from "./message-file.ts";

export const stubbedPartCountOf = ({ trustLevel, extract }: MessageFile) =>
  trustLevel === "untrusted" && extract !== null && isLongExtract(extract)
    ? filePartsOf(extract).length
    : undefined;
