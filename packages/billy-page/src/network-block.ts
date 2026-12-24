import { bodyScriptHash } from "./generated/body.ts";
import { liveScriptHash } from "./generated/live.ts";

export const policyFor = (scriptHashes: readonly string[]) =>
  [
    "default-src 'none'",
    `script-src ${scriptHashes.map((hash) => `'${hash}'`).join(" ")}`,
    "style-src 'unsafe-inline'",
    "img-src data:",
    "font-src data:",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");

export const bodyPolicy = policyFor([bodyScriptHash]);

export const livePolicy = policyFor([liveScriptHash, bodyScriptHash]);

export const bodySandbox = "allow-scripts";
