import { Data } from "effect";

export class InstanceUrlRefused extends Data.TaggedError("InstanceUrlRefused")<{
  readonly url: string;
}> {
  override get message() {
    return `${this.url} is not an Instance URL. Give the origin only, for example https://billy.example.com or http://192.168.1.20:8787.`;
  }
}
