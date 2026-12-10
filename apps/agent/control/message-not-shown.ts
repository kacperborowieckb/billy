import { Data } from "effect";

export class MessageNotShown extends Data.TaggedError("MessageNotShown")<{
  readonly seconds: number;
}> {
  override get message() {
    return `No further message came within ${this.seconds} s`;
  }
}
