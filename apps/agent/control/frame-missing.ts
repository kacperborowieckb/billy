import { Data } from "effect";

export class FrameMissing extends Data.TaggedError("FrameMissing")<{
  readonly wanted: string;
}> {
  override get message() {
    return `The device socket sent no ${this.wanted} frame in time`;
  }
}
