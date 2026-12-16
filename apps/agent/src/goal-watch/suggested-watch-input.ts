import { Option, Schema } from "effect";

import {
  maxTriggerLabelCharacters,
  maxTriggerWhenCharacters,
} from "../trigger/trigger-values.ts";

export const maxSuggestedScriptCharacters = 1200;

const textUpTo = (maxCharacters: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u), Schema.isMaxLength(maxCharacters))
  );

export const SuggestedWatchSchema = Schema.Struct({
  label: textUpTo(maxTriggerLabelCharacters),
  when: textUpTo(maxTriggerWhenCharacters),
  url: Schema.String,
  script: textUpTo(maxSuggestedScriptCharacters),
  urgent: Schema.optionalKey(Schema.Boolean),
});

export type SuggestedWatch = typeof SuggestedWatchSchema.Type;

const decodeFinish = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ watch: SuggestedWatchSchema }))
);

export const decodeSuggestedWatch = (finishInput: string) =>
  Option.map(decodeFinish(finishInput), ({ watch }) => watch);
