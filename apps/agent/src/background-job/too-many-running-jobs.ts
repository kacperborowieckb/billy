import { Data } from "effect";

export class TooManyRunningJobs extends Data.TaggedError("TooManyRunningJobs")<{
  readonly maxRunningJobs: number;
}> {}
