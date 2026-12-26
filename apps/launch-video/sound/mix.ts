import { happenings, kinds } from "./happenings";
import { inRoom } from "./room";
import { add, lay, randomFrom, sampleRate, samplesFor, silence } from "./track";
import type { Track } from "./track";
import { voices } from "./voices";

const airGain = 0.0035;
const airSoftness = 0.05;

const roomTone = (seconds: number): Track => {
  const random = randomFrom(4242);
  const air = () => {
    let soft = 0;
    return Float32Array.from({ length: samplesFor(seconds) }, () => {
      soft += (random() * 2 - 1 - soft) * airSoftness;
      return soft * airGain;
    });
  };
  return { left: air(), right: air() };
};

const played = (seconds: number) => {
  const track = silence(seconds);
  for (const kind of kinds) {
    for (const happening of happenings[kind]) {
      for (const { samples, gain, after = 0 } of voices[kind](happening)) {
        lay(track, samples, {
          at: happening.at + after,
          gain,
          pan: happening.pan,
        });
      }
    }
  }
  return track;
};

const windowSeconds = 0.4;
const quietGate = 0.004;

const loudnessOf = ({ left, right }: Track) => {
  const length = Math.round(windowSeconds * sampleRate);
  const powers: number[] = [];
  for (let start = 0; start + length <= left.length; start += length) {
    let power = 0;
    for (let index = start; index < start + length; index += 1) {
      power += (left[index] ** 2 + right[index] ** 2) / 2;
    }
    powers.push(power / length);
  }
  const heard = powers.filter((power) => Math.sqrt(power) > quietGate);
  return Math.sqrt(heard.reduce((sum, power) => sum + power, 0) / heard.length);
};

const wantedLoudness = 0.085;
const ceiling = 0.68;
const fadeSeconds = 1.4;

const finished = (track: Track): Track => {
  const { length } = track.left;
  const gain = wantedLoudness / loudnessOf(track);
  const shape = (value: number, index: number) => {
    const end = Math.min(1, (length - index) / (fadeSeconds * sampleRate));
    return Math.tanh((value * gain) / ceiling) * ceiling * end;
  };
  return { left: track.left.map(shape), right: track.right.map(shape) };
};

const room = { decay: 0.4, damping: 0.6 };
const roomGain = 0.1;

export const mixed = (seconds: number) => {
  const track = played(seconds);
  add(track, inRoom(track, room), roomGain);
  const mix = finished(track);
  add(mix, roomTone(seconds));
  return mix;
};
