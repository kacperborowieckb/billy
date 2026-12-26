import { silence } from "./track";
import type { Track } from "./track";

const combs = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116];
const allpasses = [225, 556, 441, 341];
const stereoSpread = 37;

interface Room {
  decay: number;
  damping: number;
}

const comb = (
  input: Float32Array,
  length: number,
  { decay, damping }: Room
): Float32Array => {
  const line = new Float32Array(length);
  const result = new Float32Array(input.length);
  let soft = 0;
  for (const [index, value] of input.entries()) {
    const at = index % length;
    const delayed = line[at];
    soft = delayed * (1 - damping) + soft * damping;
    line[at] = value + soft * decay;
    result[index] = delayed;
  }
  return result;
};

const allpass = (input: Float32Array, length: number): Float32Array => {
  const line = new Float32Array(length);
  return input.map((value, index) => {
    const at = index % length;
    const delayed = line[at];
    line[at] = value + delayed * 0.5;
    return delayed - value;
  });
};

const reflected = (input: Float32Array, spread: number, room: Room) => {
  const sum = new Float32Array(input.length);
  for (const length of combs) {
    for (const [index, value] of comb(input, length + spread, room).entries()) {
      sum[index] += value / combs.length;
    }
  }
  let result: Float32Array = sum;
  for (const length of allpasses) {
    result = allpass(result, length + spread);
  }
  return result;
};

export const inRoom = (dry: Track, room: Room): Track => {
  const wet = silence(0);
  const mono = dry.left.map((value, index) => (value + dry.right[index]) / 2);
  wet.left = reflected(mono, 0, room);
  wet.right = reflected(mono, stereoSpread, room);
  return wet;
};
