import { Schema, SchemaTransformation } from "effect";

export const identityPresetKeys = [
  "friendly",
  "professional",
  "motivating",
  "witty",
] as const;

export const IdentityPresetSchema = Schema.Literals(identityPresetKeys);

export type IdentityPreset = typeof IdentityPresetSchema.Type;

export const defaultIdentityPreset: IdentityPreset = "friendly";

export const EarlierIdentityPresetSchema = Schema.Literals([
  "chill",
  "sharp",
  "cheeky",
]);

type EarlierIdentityPreset = typeof EarlierIdentityPresetSchema.Type;

export const presetOfEarlierPreset: Readonly<
  Record<EarlierIdentityPreset, IdentityPreset>
> = {
  chill: "friendly",
  sharp: "professional",
  cheeky: "witty",
};

const isEarlierIdentityPreset = Schema.is(EarlierIdentityPresetSchema);

export const StoredIdentityPresetSchema = Schema.Union([
  IdentityPresetSchema,
  EarlierIdentityPresetSchema,
]).pipe(
  Schema.decodeTo(
    IdentityPresetSchema,
    SchemaTransformation.transform({
      decode: (stored): IdentityPreset =>
        isEarlierIdentityPreset(stored)
          ? presetOfEarlierPreset[stored]
          : stored,
      encode: (preset) => preset,
    })
  )
);

export interface IdentityPresetText {
  readonly title: string;
  readonly voice: string;
  readonly sample: string;
  readonly modelSeesSample: boolean;
}

export const identityPresetTexts: Readonly<
  Record<IdentityPreset, IdentityPresetText>
> = {
  friendly: {
    title: "Friendly",
    voice:
      "Warm and relaxed, like an organised friend, with a rare emoji and mostly lowercase.",
    sample: "hey, gym didn't happen twice this week, want to try thursday?",
    modelSeesSample: true,
  },
  professional: {
    title: "Professional",
    voice:
      "Calm and polite, in proper sentences with capitals and full punctuation, also a period at the end. No jokes and no emoji.",
    sample:
      "You missed two gym sessions this week. Shall I move one to Thursday?",
    modelSeesSample: true,
  },
  motivating: {
    title: "Motivating",
    voice:
      "On the side of the Owner: celebrates wins, takes a miss lightly, and pushes a little. Mostly lowercase.",
    sample: "two misses, no big deal, thursday is yours, let's get one in",
    modelSeesSample: true,
  },
  witty: {
    title: "Witty",
    voice:
      "Dry humor and light teasing, never mean. Make a new joke from what the Owner just said. Mostly lowercase.",
    sample: "the gym is starting to forget your face, thursday?",
    modelSeesSample: false,
  },
};

export const identityPresetTitles = identityPresetKeys.map(
  (preset) => identityPresetTexts[preset].title
);
