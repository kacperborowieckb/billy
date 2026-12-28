import { appendFileSync, mkdirSync } from "node:fs";
import nodePath from "node:path";

const claimCodePattern = /claim_[\w-]+/gu;

const secondsWidth = 7;

export const createProofLog = (file: string) => {
  mkdirSync(nodePath.dirname(file), { recursive: true });
  const hiddenValues: string[] = [];
  const startedAt = Date.now();
  const redacted = (line: string) => {
    let text = line;
    for (const value of hiddenValues) {
      text = text.replaceAll(value, "<hidden>");
    }
    return text.replaceAll(claimCodePattern, "claim_<code>");
  };
  return {
    hide: (value: string) => {
      hiddenValues.push(value);
    },
    note: (line: string) => {
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
      const text = `${seconds.padStart(secondsWidth)} ${redacted(line)}`;
      try {
        appendFileSync(file, `${text}\n`);
        console.log(text);
      } catch (error) {
        console.error(`The log could not be written. ${String(error)}`);
      }
    },
  };
};

export type ProofLog = ReturnType<typeof createProofLog>;
