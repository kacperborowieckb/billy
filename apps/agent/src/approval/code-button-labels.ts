import { declineLabel } from "../mcp/mcp-server-question-text.ts";

export const codeButtonLabels = {
  approve: "Approve",
  reject: "Reject",
  details: "Details",
  decline: declineLabel,
} as const;

const charactersThatDoNotChangeTheLook = /[^\p{L}]/gu;

const lookOf = (label: string) =>
  label
    .normalize("NFKD")
    .replaceAll(charactersThatDoNotChangeTheLook, "")
    .toLowerCase();

const codeButtonLooks: ReadonlySet<string> = new Set(
  Object.values(codeButtonLabels).map(lookOf)
);

export const looksLikeCodeButton = (name: string) =>
  codeButtonLooks.has(lookOf(name));
