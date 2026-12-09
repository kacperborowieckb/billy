import { readFile } from "node:fs/promises";
import nodePath from "node:path";

import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { DeviceCredential } from "@repo/contracts/device-socket";
import type { InstanceUrl } from "@repo/contracts/pairing";
import type { ClientMessageId } from "@repo/contracts/transcript";
import {
  uploadFileField,
  uploadMetadataField,
  uploadMetadataText,
  uploadPath,
} from "@repo/contracts/upload";
import { Effect } from "effect";

import { UploadRefused } from "./upload-refused.ts";

const mediaTypes: Readonly<Record<string, string>> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".png": "image/png",
};

export const uploadAttachment = Effect.fnUntraced(function* uploadAttachment({
  instanceUrl,
  device,
  clientMessageId,
  caption,
  path,
}: {
  readonly instanceUrl: InstanceUrl;
  readonly device: DeviceCredential;
  readonly clientMessageId: ClientMessageId;
  readonly caption: string;
  readonly path: string;
}) {
  const bytes = yield* Effect.promise(() => readFile(path));
  const mediaType =
    mediaTypes[nodePath.extname(path).toLowerCase()] ??
    "application/octet-stream";
  const form = new FormData();
  form.append(
    uploadMetadataField,
    uploadMetadataText({
      clientMessageId,
      mediaType,
      byteSize: bytes.byteLength,
      recordedByOwner: false,
      caption,
    })
  );
  form.append(
    uploadFileField,
    new Blob([new Uint8Array(bytes)]),
    nodePath.basename(path)
  );
  const response = yield* Effect.promise(() =>
    fetch(`${instanceUrl}${uploadPath}`, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: deviceAuthorizationOf(device) },
      body: form,
    })
  );
  if (response.status !== 200) {
    return yield* new UploadRefused({ status: response.status });
  }
  return `App upload ${clientMessageId}: ${mediaType}, ${bytes.byteLength} bytes, caption "${caption}" -> stored`;
});
