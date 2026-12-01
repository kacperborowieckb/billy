import { Schema } from "effect";

export const identityPresetKeys = ["chill", "sharp", "cheeky"] as const;

export const IdentityPresetSchema = Schema.Literals(identityPresetKeys);

export type IdentityPreset = typeof IdentityPresetSchema.Type;

export const defaultIdentityPreset: IdentityPreset = "chill";

export interface IdentityPresetText {
  readonly title: string;
  readonly voice: string;
  readonly sample: string;
}

export const identityPresetTexts: Readonly<
  Record<IdentityPreset, IdentityPresetText>
> = {
  chill: {
    title: "Chill",
    voice: "Warm, dry humor, rare emoji, mirrors the Owner.",
    sample: "got it, I'll nudge you at 9. your mom will act surprised",
  },
  sharp: {
    title: "Sharp",
    voice: "No jokes, no emoji, facts only.",
    sample: "Reminder set: call mom, tomorrow 09:00.",
  },
  cheeky: {
    title: "Cheeky",
    voice: "Opinions, gentle teasing, beaver puns.",
    sample: "dam right you're calling her. 9 tomorrow, no wriggling out",
  },
};
