import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { Pairing } from "@repo/contracts/device-socket";
import {
  uploadFileField,
  uploadMetadataField,
  uploadMetadataText,
  uploadPath,
} from "@repo/contracts/upload";
import { fetch } from "expo/fetch";

import { storedFileOf } from "./attachment-store";
import { uploadMetadataOf } from "./pending-file";
import type { PendingUpload } from "./pending-messages";

export type UploadResult = "stored" | "rejected" | "tryLater";

const rejectedStatuses = new Set([400, 413]);

const formOf = (pending: PendingUpload) => {
  const { file } = pending;
  const form = new FormData();
  form.append(
    uploadMetadataField,
    uploadMetadataText(uploadMetadataOf(pending))
  );
  if (file.storedName !== undefined) {
    const stored = storedFileOf(file.storedName);
    if (!stored.exists) {
      return;
    }
    form.append(uploadFileField, stored as unknown as Blob);
  }
  return form;
};

export const uploadFile = async (
  pairing: Pairing,
  pending: PendingUpload
): Promise<UploadResult> => {
  const body = formOf(pending);
  if (body === undefined) {
    return "rejected";
  }
  const response = await fetch(`${pairing.instanceUrl}${uploadPath}`, {
    method: "POST",
    redirect: "error",
    headers: { Authorization: deviceAuthorizationOf(pairing) },
    body,
  }).catch(() => null);
  if (response?.ok) {
    return "stored";
  }
  return response !== null && rejectedStatuses.has(response.status)
    ? "rejected"
    : "tryLater";
};
