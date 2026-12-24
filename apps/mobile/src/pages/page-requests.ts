import {
  CurrentPageSourceSchema,
  currentPageSourcePath,
  lastPageValuesPath,
  LastPageValuesSchema,
  listPagesPath,
  PageListSchema,
  PageRefusalSchema,
  SharePageAnswerSchema,
  sharePagePath,
  UpdatePageAnswerSchema,
  updatePagePath,
} from "@repo/contracts/billy-page";
import type {
  CurrentPageSource,
  CurrentPageSourceRequest,
  LastPageValues,
  PageList,
  PageRefusal,
  SharePageAnswer,
  SharePageRequest,
  UpdatePageAnswer,
} from "@repo/contracts/billy-page";
import type { Pairing } from "@repo/contracts/device-socket";
import { Option, Schema } from "effect";

import { deviceRequest, postJson } from "../pairing/device-request.ts";

export type PageAnswer<Value> =
  | { readonly kind: "done"; readonly value: Value }
  | { readonly kind: "gone" }
  | { readonly kind: "notAllowed" }
  | { readonly kind: "noAnswer" };

export interface PageRequests {
  readonly list: () => Promise<PageAnswer<PageList>>;
  readonly lastValues: (pageId: string) => Promise<PageAnswer<LastPageValues>>;
  readonly currentSource: (
    request: CurrentPageSourceRequest
  ) => Promise<PageAnswer<CurrentPageSource>>;
  readonly update: (pageId: string) => Promise<PageAnswer<UpdatePageAnswer>>;
  readonly share: (
    request: SharePageRequest
  ) => Promise<PageAnswer<SharePageAnswer>>;
}

const refusedAnswers: Readonly<
  Record<PageRefusal, Exclude<PageAnswer<never>, { kind: "done" }>>
> = {
  invalid_request: { kind: "noAnswer" },
  too_many_attempts: { kind: "noAnswer" },
  not_allowed: { kind: "notAllowed" },
  no_such_page: { kind: "gone" },
};

const answerOf = async <Value>(
  response: Response | null,
  schema: Schema.Codec<Value, unknown>
): Promise<PageAnswer<Value>> => {
  const body: unknown = await response?.json().catch(() => null);
  if (response?.ok === true) {
    return Option.match(Schema.decodeUnknownOption(schema)(body), {
      onNone: () => ({ kind: "noAnswer" }),
      onSome: (value) => ({ kind: "done", value }),
    });
  }
  return Option.match(Schema.decodeUnknownOption(PageRefusalSchema)(body), {
    onNone: () => ({ kind: "noAnswer" }),
    onSome: ({ refusal }) => refusedAnswers[refusal],
  });
};

export const pageRequestsOf = (pairing: Pairing): PageRequests => ({
  list: async () =>
    await answerOf(
      await deviceRequest(pairing, listPagesPath, { method: "GET" }),
      PageListSchema
    ),
  lastValues: async (pageId) =>
    await answerOf(
      await deviceRequest(pairing, lastPageValuesPath, postJson({ pageId })),
      LastPageValuesSchema
    ),
  currentSource: async (request) =>
    await answerOf(
      await deviceRequest(pairing, currentPageSourcePath, postJson(request)),
      CurrentPageSourceSchema
    ),
  update: async (pageId) =>
    await answerOf(
      await deviceRequest(pairing, updatePagePath, postJson({ pageId })),
      UpdatePageAnswerSchema
    ),
  share: async (request) =>
    await answerOf(
      await deviceRequest(pairing, sharePagePath, postJson(request)),
      SharePageAnswerSchema
    ),
});
