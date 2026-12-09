import {
  maxTakenFileBytes,
  uploadFileField,
  uploadMetadataField,
  uploadMetadataOfText,
} from "@repo/contracts/upload";
import type {
  UploadMetadata,
  UploadRefusal,
  UploadStored,
} from "@repo/contracts/upload";
import { Clock, DateTime, Effect, Option } from "effect";

import {
  appFileMessageOf,
  appReceivedFileOf,
} from "../channels/app/app-upload.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import { authorizeDevice } from "./device-authorization.ts";

const uploadLimitKeyPrefix = "files-";

const multipartOverheadBytes = 64 * 1024;

const refuseUpload = () =>
  Response.json({ refusal: "invalid_request" } satisfies UploadRefusal, {
    status: 400,
  });

interface Upload {
  readonly metadata: UploadMetadata;
  readonly bytes: Uint8Array;
}

const bytesOfPart = (part: File | string | null) =>
  part === null || typeof part === "string"
    ? Promise.resolve(new Uint8Array())
    : part.arrayBuffer().then((buffer) => new Uint8Array(buffer));

const uploadOf = Effect.fnUntraced(function* uploadOf(request: Request) {
  const length = Number(request.headers.get("Content-Length") ?? 0);
  if (length > maxTakenFileBytes + multipartOverheadBytes) {
    return Option.none<Upload>();
  }
  const form = yield* Effect.tryPromise(() => request.formData()).pipe(
    Effect.option
  );
  if (Option.isNone(form)) {
    return Option.none<Upload>();
  }
  const metadata = uploadMetadataOfText(form.value.get(uploadMetadataField));
  if (Option.isNone(metadata)) {
    return Option.none<Upload>();
  }
  const bytes = yield* Effect.tryPromise(() =>
    bytesOfPart(form.value.get(uploadFileField))
  );
  const isMissingBytes =
    bytes.byteLength === 0 && metadata.value.byteSize <= maxTakenFileBytes;
  return isMissingBytes
    ? Option.none<Upload>()
    : Option.some({ metadata: metadata.value, bytes });
});

export const handleUpload = Effect.fnUntraced(function* handleUpload(
  request: Request,
  env: Env
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const device = yield* authorizeDevice(
    request,
    { limiter: env.DEVICE_SOCKET_RATE_LIMIT, keyPrefix: uploadLimitKeyPrefix },
    startedAt
  );
  if (device._tag === "Refused") {
    return new Response(null, { status: device.status });
  }
  const upload = yield* uploadOf(request);
  if (Option.isNone(upload)) {
    return refuseUpload();
  }
  const { metadata, bytes } = upload.value;
  const sentAt = DateTime.formatIso(yield* DateTime.now);
  const personalAgent = yield* Effect.tryPromise(() =>
    personalAgentFor(env.PERSONAL_AGENT, device.ownerId)
  );
  yield* Effect.tryPromise(() =>
    personalAgent.receive(
      appFileMessageOf(metadata, sentAt),
      appReceivedFileOf(metadata, bytes, sentAt)
    )
  );
  return Response.json({
    clientMessageId: metadata.clientMessageId,
  } satisfies UploadStored);
});
