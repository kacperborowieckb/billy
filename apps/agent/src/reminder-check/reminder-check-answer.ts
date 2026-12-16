import { Schema } from "effect";

import { maxReminderHelpCharacters } from "./reminder-check-values.ts";

const HelpSchema = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/\S/u),
    Schema.isMaxLength(maxReminderHelpCharacters)
  )
);

const SaidDoneSchema = Schema.Struct({
  message: Schema.String,
  words: Schema.String.pipe(Schema.check(Schema.isPattern(/\S/u))),
});

export const decodeReminderCheckAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      help: Schema.optionalKey(Schema.Unknown),
      done: Schema.optionalKey(Schema.Unknown),
    })
  )
);

export const decodeHelp = Schema.decodeUnknownOption(HelpSchema);

export const decodeSaidDone = Schema.decodeUnknownOption(SaidDoneSchema);
