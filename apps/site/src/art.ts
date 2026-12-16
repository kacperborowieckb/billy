import base from "@repo/mascot/assets/base.png?url";
import headband from "@repo/mascot/assets/headband.png?url";
// Billy and his world, from @repo/mascot. Imported as URLs so the build copies
// them untouched: pixel art is never resampled (design direction, principle 5).
import neckerchief from "@repo/mascot/assets/neckerchief.png?url";
import portrait from "@repo/mascot/assets/portrait.png?url";
import tie from "@repo/mascot/assets/tie.png?url";

export const billy = { base, portrait } as const;

export const outfits = {
  forest: neckerchief,
  office: tie,
  sports: headband,
} as const;

export type Outfit = keyof typeof outfits;
