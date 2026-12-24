import { mkdirSync } from "node:fs";
import nodePath from "node:path";

import { Data, Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

export class OpenPageFailed extends Data.TaggedError("OpenPageFailed")<{
  readonly step: string;
  readonly detail: string;
}> {
  override get message() {
    return `Open page failed at ${this.step}: ${this.detail}`;
  }
}

export const askedWith = (workerUrl: URL, authorization: string) =>
  Effect.fnUntraced(function* askedWithProof(path: string, body: object) {
    const client = yield* HttpClient.HttpClient;
    const response = yield* client.execute(
      HttpClientRequest.post(new URL(path, workerUrl)).pipe(
        HttpClientRequest.setHeader("Authorization", authorization),
        HttpClientRequest.bodyJsonUnsafe(body)
      )
    );
    return { status: response.status, body: yield* response.text };
  });

export const decodedAs =
  <Value>(step: string, schema: Schema.Codec<Value, unknown>) =>
  ({ status, body }: { readonly status: number; readonly body: string }) =>
    Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(body).pipe(
      Effect.mapError(
        () => new OpenPageFailed({ step, detail: `${status} ${body}` })
      )
    );

export const callerFolderOf = (out: string) => {
  const folder = nodePath.resolve(process.env["INIT_CWD"] ?? ".", out);
  mkdirSync(folder, { recursive: true });
  return folder;
};
