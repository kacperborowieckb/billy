import { Schema } from "effect";

import type { billyPageValues } from "./billy-page-schema.ts";
import type { ReadSource } from "./read-page-source.ts";

export interface PageValue extends Omit<ReadSource, "_tag"> {
  readonly source: string;
  readonly ownAccounts: readonly string[];
}

type ValueRow = typeof billyPageValues.$inferSelect;

const DataJson = Schema.fromJsonString(Schema.Json);

const TextListJson = Schema.fromJsonString(Schema.Array(Schema.String));

const encodeData = Schema.encodeSync(DataJson);

const decodeData = Schema.decodeUnknownSync(DataJson);

export const encodeTextList = Schema.encodeSync(TextListJson);

export const decodeTextList = Schema.decodeUnknownSync(TextListJson);

export const valueColumnsOf = ({
  data,
  readAt,
  trustLevel,
  readUntrustedFileText,
  recordIds,
  ownAccounts,
}: PageValue) => ({
  data: encodeData(data),
  readAt,
  trustLevel,
  readUntrustedFileText,
  recordIds: encodeTextList(recordIds),
  ownAccounts: encodeTextList(ownAccounts),
});

export const pageValueOf = ({
  source,
  data,
  readAt,
  trustLevel,
  readUntrustedFileText,
  recordIds,
  ownAccounts,
}: ValueRow): PageValue => ({
  source,
  data: decodeData(data),
  readAt,
  trustLevel,
  readUntrustedFileText,
  recordIds: decodeTextList(recordIds),
  ownAccounts: decodeTextList(ownAccounts),
});
