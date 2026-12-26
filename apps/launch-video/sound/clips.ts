import { readFileSync } from "node:fs";

import { lerp } from "@repo/pen-billy/curves";

import { sampleRate, samplesFor } from "./track";

const headerBytes = 44;
const loudest = 32_768;
const folder = new URL("clips/", import.meta.url);

const samplesOf = (name: string) => {
  const file = readFileSync(new URL(`${name}.wav`, folder));
  return Float32Array.from(
    { length: (file.length - headerBytes) / 2 },
    (_, index) => file.readInt16LE(headerBytes + index * 2) / loudest
  );
};

const kept = new Map<string, Float32Array>();

export const clip = (name: string) => {
  const samples = kept.get(name) ?? samplesOf(name);
  kept.set(name, samples);
  return samples;
};

export const takesOf = (name: string, count: number) => {
  const takes = Array.from({ length: count }, (_, index) =>
    clip(`${name}-${index + 1}`)
  );
  return (turn: number) => takes[turn % count];
};

export const pitched = (samples: Float32Array, rate: number) =>
  Float32Array.from(
    { length: Math.floor((samples.length - 1) / rate) },
    (_, index) => {
      const at = index * rate;
      const before = Math.floor(at);
      return lerp(samples[before], samples[before + 1], at - before);
    }
  );

const fadeSeconds = 0.03;

export const cutTo = (samples: Float32Array, seconds: number) => {
  const length = Math.min(samples.length, samplesFor(seconds));
  const fade = fadeSeconds * sampleRate;
  return samples
    .slice(0, length)
    .map((value, index) => value * Math.min(1, (length - index) / fade));
};
