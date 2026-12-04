import { Data } from "effect";

export class SocketNotOpened extends Data.TaggedError("SocketNotOpened")<{
  readonly url: string;
}> {
  override get message() {
    return `The device socket did not open at ${this.url}`;
  }
}
