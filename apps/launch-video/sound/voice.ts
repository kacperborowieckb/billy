import type { Happening } from "./happenings";

export interface Sound {
  samples: Float32Array;
  gain: number;
  after?: number;
}

export type Voice = (happening: Happening) => readonly Sound[];

export const together =
  (...voices: readonly Voice[]): Voice =>
  (happening) =>
    voices.flatMap((voice) => voice(happening));

export const later =
  (seconds: number, voice: Voice): Voice =>
  (happening) =>
    voice(happening).map((sound) => ({
      ...sound,
      after: seconds + (sound.after ?? 0),
    }));

type OnBeat = (
  beat: number,
  happening: Happening
) => Omit<Sound, "after"> | undefined;

export const onBeats =
  (soundOf: OnBeat): Voice =>
  (happening) =>
    happening.beats.flatMap((after, beat) => {
      const sound = soundOf(beat, happening);
      return sound ? [{ ...sound, after }] : [];
    });
