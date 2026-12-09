import { Data } from "effect";

export class UploadRefused extends Data.TaggedError("UploadRefused")<{
  readonly status: number;
}> {
  override get message() {
    return `The Worker did not take the upload (${this.status})`;
  }
}
