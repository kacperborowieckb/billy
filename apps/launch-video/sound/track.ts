export const sampleRate = 48_000;

export interface Track {
  left: Float32Array;
  right: Float32Array;
}

export interface Place {
  at: number;
  gain: number;
  pan?: number;
}

export const silence = (seconds: number): Track => {
  const length = Math.ceil(seconds * sampleRate);
  return { left: new Float32Array(length), right: new Float32Array(length) };
};

export const samplesFor = (seconds: number) =>
  Math.max(1, Math.round(seconds * sampleRate));

export const lay = (
  track: Track,
  sound: Float32Array,
  { at, gain, pan = 0 }: Place
) => {
  const start = Math.round(at * sampleRate);
  const angle = ((pan + 1) * Math.PI) / 4;
  const toLeft = Math.cos(angle) * gain;
  const toRight = Math.sin(angle) * gain;
  for (const [index, value] of sound.entries()) {
    const position = start + index;
    if (position >= 0 && position < track.left.length) {
      track.left[position] += value * toLeft;
      track.right[position] += value * toRight;
    }
  }
};

export const add = (track: Track, other: Track, gain = 1) => {
  for (let index = 0; index < track.left.length; index += 1) {
    track.left[index] += other.left[index] * gain;
    track.right[index] += other.right[index] * gain;
  }
};

export const randomFrom = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
};

const headerBytes = 44;
const bytesPerSample = 2;
const channels = 2;
const loudest = 32_767;

export const waveFile = ({ left, right }: Track) => {
  const dataBytes = left.length * channels * bytesPerSample;
  const file = Buffer.alloc(headerBytes + dataBytes);
  file.write("RIFF", 0);
  file.writeUInt32LE(headerBytes - 8 + dataBytes, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(channels, 22);
  file.writeUInt32LE(sampleRate, 24);
  file.writeUInt32LE(sampleRate * channels * bytesPerSample, 28);
  file.writeUInt16LE(channels * bytesPerSample, 32);
  file.writeUInt16LE(bytesPerSample * 8, 34);
  file.write("data", 36);
  file.writeUInt32LE(dataBytes, 40);
  for (let index = 0; index < left.length; index += 1) {
    const offset = headerBytes + index * channels * bytesPerSample;
    file.writeInt16LE(Math.round(left[index] * loudest), offset);
    file.writeInt16LE(Math.round(right[index] * loudest), offset + 2);
  }
  return file;
};
