import { Data } from "effect";

export class InstanceUrlRefused extends Data.TaggedError("InstanceUrlRefused")<{
  readonly url: string;
}> {
  override get message() {
    return `${this.url} is not an Instance URL. Give an origin with no path: https, or http only for this machine or a private network address, for example https://billy.example.com or http://192.168.1.20:8787.`;
  }
}
