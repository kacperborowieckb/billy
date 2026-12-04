import { Data } from "effect";

export class DeviceNotPaired extends Data.TaggedError("DeviceNotPaired")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not pair the Device (${this.status}): ${this.detail}`;
  }
}
