import { Data } from "effect";

const refusedLoginCode = 10_000;

const newLoginAdvice =
  " The Cloudflare login does not have this permission, or it is old. Run pnpm exec wrangler login in the folder apps/agent.";

export class CloudflareRefused extends Data.TaggedError("CloudflareRefused")<{
  readonly status: number;
  readonly code: number | undefined;
  readonly detail: string;
}> {
  override get message() {
    const code = this.code === undefined ? "" : `, code ${this.code}`;
    const advice = this.code === refusedLoginCode ? newLoginAdvice : "";
    return `Cloudflare refused it: ${this.detail} (${this.status}${code}).${advice}`;
  }
}
