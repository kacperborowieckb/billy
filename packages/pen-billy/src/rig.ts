import { acts, stillAt } from "./acts";
import type { Mood } from "./acts";
import { lerp, noise } from "./curves";
import { Gait, seated } from "./gait";
import type { Stride } from "./gait";
import type { Look } from "./look";
import { channels, energetic, rest, springOf } from "./pose";
import type { FullPose } from "./pose";

type Aim = readonly [x: number, y: number];

export interface Figure {
  pose: FullPose;
  stride: Stride;
  blink: number;
  time: number;
  since: number;
  mood: Mood;
}

const longestFrame = 0.05;
const springStep = 0.008;
const blinkSeconds = 0.2;

const glanceFrom = (seed: number): Aim =>
  noise(seed + 3) < 0.45
    ? [0.05, 0]
    : [noise(seed + 9) * 1.7 - 0.85, noise(seed + 5) - 0.55];

const toward = (from: Aim, to: Aim, share: number): Aim => [
  lerp(from[0], to[0], share),
  lerp(from[1], to[1], share),
];

export class Rig {
  private readonly look: Look;
  private readonly gait = new Gait();
  private pose: FullPose = { ...rest };
  private readonly speeds = Object.fromEntries(
    channels.map((channel) => [channel, 0])
  ) as FullPose;
  private time: number;
  private since = 0;
  private mood: Mood;
  private gaze: Aim = [0, 0];
  private turn: Aim = [0, 0];
  private glance: Aim = [0, 0];
  private glanceAt = 0;
  private blinkAt: number;

  constructor(look: Look, mood: Mood, time = 0) {
    this.look = look;
    this.mood = mood;
    this.time = time;
    this.blinkAt = time + 1.2;
    this.hold(mood);
  }

  set(mood: Mood) {
    if (mood !== this.mood) {
      this.mood = mood;
      this.since = 0;
    }
  }

  restart(mood: Mood) {
    this.mood = mood;
    this.since = 0;
  }

  hold(mood: Mood) {
    this.mood = mood;
    this.since = stillAt[mood];
    this.pose = this.target();
    for (const channel of channels) {
      this.speeds[channel] = 0;
    }
  }

  walk(distance: number) {
    this.gait.walk(distance);
  }

  settle() {
    this.gait.settle();
  }

  advance(seconds: number, aim?: Aim) {
    const passed = Math.max(0, Math.min(longestFrame, seconds));
    this.gait.advance(passed);
    const step = passed * this.look.movement.speed;
    this.time += step;
    this.since += step;
    this.lookAround(step, aim);
    if (this.time > this.blinkAt + blinkSeconds) {
      this.blinkAt =
        this.time +
        (noise(this.time) < 0.2 ? 0.1 : 1.8 + noise(this.time + 1) * 3.2);
    }
    this.spring(step);
  }

  get figure(): Figure {
    const { stride } = this.gait;
    const { crawl } = stride;
    const pose =
      crawl === 0
        ? this.pose
        : (Object.fromEntries(
            channels.map((channel) => [
              channel,
              lerp(
                this.pose[channel],
                stride.pose[channel] ?? this.pose[channel],
                crawl
              ),
            ])
          ) as FullPose);
    return {
      pose,
      stride: crawl === 0 ? seated : stride,
      blink: this.blink,
      time: this.time,
      since: this.since,
      mood: this.mood,
    };
  }

  private get blink() {
    const share = (this.time - this.blinkAt) / blinkSeconds;
    return share > 0 && share < 1
      ? Math.min(1, Math.sin(share * Math.PI) * 1.3)
      : 0;
  }

  private target(): FullPose {
    const { time, since, gaze, turn } = this;
    const goal = {
      ...rest,
      ...acts[this.mood]({ time, since, look: gaze, turn }),
    };
    for (const channel of energetic) {
      goal[channel] *= this.look.movement.energy;
    }
    return goal;
  }

  private lookAround(step: number, aim?: Aim) {
    if (this.time > this.glanceAt) {
      const seed = Math.floor(this.time * 10);
      this.glanceAt = this.time + 1 + noise(seed) * 2.8;
      this.glance = glanceFrom(seed);
    }
    this.gaze = toward(this.gaze, aim ?? this.glance, 1 - Math.exp(-step * 16));
    this.turn = toward(this.turn, this.gaze, 1 - Math.exp(-step * 3.4));
  }

  private spring(seconds: number) {
    const goal = this.target();
    const steps = Math.max(1, Math.ceil(seconds / springStep));
    const step = seconds / steps;
    for (const channel of channels) {
      const [stiffness, damping] = springOf(channel);
      const drag = damping / this.look.movement.bounce;
      for (let index = 0; index < steps; index += 1) {
        const pull = (goal[channel] - this.pose[channel]) * stiffness;
        this.speeds[channel] += (pull - this.speeds[channel] * drag) * step;
        this.pose[channel] += this.speeds[channel] * step;
      }
    }
  }
}
