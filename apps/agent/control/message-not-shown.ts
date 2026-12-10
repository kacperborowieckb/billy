import { Data } from "effect";

export class MessageNotShown extends Data.TaggedError("MessageNotShown")<{
  readonly text: string;
}> {
  override get message() {
    return `No message with "${this.text}" came in time`;
  }
}
