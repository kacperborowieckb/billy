import type { OwnerId } from "../owner-id.ts";

export const fileObjectPrefix = "owners/{ownerId}/files/";

export const ownerObjectPrefixOf = (ownerId: OwnerId) => `owners/${ownerId}/`;

export const filePrefixOf = (ownerId: OwnerId, fileId: string) =>
  `${fileObjectPrefix.replace("{ownerId}", ownerId)}${fileId}/`;

export const fileObjectKeyOf = (
  ownerId: OwnerId,
  fileId: string,
  version: number
) => `${filePrefixOf(ownerId, fileId)}v${version}`;
