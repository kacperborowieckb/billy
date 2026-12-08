import { Data } from "effect";

export class EditNotShown extends Data.TaggedError("EditNotShown")<{
  readonly seconds: number;
}> {
  override get message() {
    return `No message edit came within ${this.seconds} s`;
  }
}
