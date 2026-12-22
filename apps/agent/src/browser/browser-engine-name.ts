import { Data, Option, Schema } from "effect";

export const browserEngineVar = "BROWSER_ENGINE";

export const browserEngineNames = ["computer", "browser-run"] as const;

export type BrowserEngineName = (typeof browserEngineNames)[number];

export const BrowserEngineNameSchema = Schema.Literals(browserEngineNames);

export class BrowserEngineInvalid extends Data.TaggedError(
  "BrowserEngineInvalid"
) {
  override readonly message = `${browserEngineVar}: missing or not one of ${browserEngineNames.join(", ")}`;
}

const decodeName = Schema.decodeUnknownOption(BrowserEngineNameSchema);

export const browserEngineNameOf = (setting: unknown) =>
  Option.getOrThrowWith(decodeName(setting), () => new BrowserEngineInvalid());
