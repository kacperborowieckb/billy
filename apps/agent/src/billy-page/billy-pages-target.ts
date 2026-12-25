import { Effect, Option } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import {
  noDecidingValues,
  targetArguments,
  textArgument,
} from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import type { BillyPagesCall } from "./billy-pages-input.ts";
import {
  deleteNeedsPagesMessage,
  unknownPagesOfDeleteMessage,
} from "./billy-pages-messages.ts";
import type { BillyPages, StoredPage } from "./billy-pages.ts";

type Pages = Pick<BillyPages["Service"], "byId" | "list">;

export const unknownPageMessage =
  "No page has this id. Call billy_pages with op list and use an id that it returns.";

type ChangeOp = "change" | "delete";

type DeletedPages = readonly [StoredPage, ...StoredPage[]];

export type PagesTarget =
  | {
      readonly op: "change";
      readonly call: BillyPagesCall;
      readonly page: StoredPage;
    }
  | {
      readonly op: "delete";
      readonly pages: DeletedPages;
    }
  | {
      readonly op: "other";
      readonly otherOp: Exclude<BillyPagesCall["op"], ChangeOp>;
      readonly call: BillyPagesCall;
    };

const changesStoredPage = (op: BillyPagesCall["op"]): op is ChangeOp =>
  op === "change" || op === "delete";

export const isChangeOfPage = ({ op }: BillyPagesCall) => changesStoredPage(op);

export const pageNamed = Effect.fnUntraced(function* pageNamed(
  pages: Pick<Pages, "byId">,
  { pageId }: Pick<BillyPagesCall, "pageId">
) {
  const page =
    pageId === undefined
      ? Option.none<StoredPage>()
      : yield* pages.byId(pageId);
  return Option.isNone(page)
    ? yield* new ToolFailed({ message: unknownPageMessage })
    : page.value;
});

const pageIdsToDelete = ({
  pageId,
  pageIds = [],
}: Pick<BillyPagesCall, "pageId" | "pageIds">) => [
  ...new Set([...(pageId === undefined ? [] : [pageId]), ...pageIds]),
];

export const deletesSeveralPages = (call: BillyPagesCall) =>
  call.op === "delete" && pageIdsToDelete(call).length > 1;

const pagesToDelete = Effect.fnUntraced(function* pagesToDelete(
  pages: Pick<Pages, "byId">,
  call: BillyPagesCall
) {
  const pageIds = pageIdsToDelete(call);
  const found = (yield* Effect.forEach(pageIds, pages.byId)).flatMap(
    Option.toArray
  );
  const unknownIds = pageIds.filter(
    (pageId) => !found.some((page) => page.pageId === pageId)
  );
  if (unknownIds.length > 0) {
    return yield* new ToolFailed({
      message: unknownPagesOfDeleteMessage(unknownIds),
    });
  }
  const [first, ...rest] = found;
  return first === undefined
    ? yield* new ToolFailed({ message: deleteNeedsPagesMessage })
    : ([first, ...rest] satisfies DeletedPages);
});

export const targetOfCall = Effect.fnUntraced(function* targetOfCall(
  pages: Pick<Pages, "byId">,
  call: BillyPagesCall
) {
  const { op } = call;
  switch (op) {
    case "change": {
      const page = yield* pageNamed(pages, call);
      return { op, call, page } satisfies PagesTarget;
    }
    case "delete": {
      const deleted = yield* pagesToDelete(pages, call);
      return { op, pages: deleted } satisfies PagesTarget;
    }
    default: {
      return { op: "other", otherOp: op, call } satisfies PagesTarget;
    }
  }
});

export const decidingValuesOf = (
  pages: Pick<Pages, "list">,
  call: BillyPagesCall
) =>
  isChangeOfPage(call)
    ? pages.list.pipe(
        Effect.map((stored) => [
          ...targetArguments(
            call.pageIds === undefined ? "pageId" : "pageIds",
            call.op === "delete" ? pageIdsToDelete(call) : [call.pageId],
            stored.map(({ pageId, name }) => ({
              recordId: pageId,
              labels: [name],
            }))
          ),
          ...textArgument(
            "request",
            call.op === "change" ? call.request : undefined
          ),
        ])
      )
    : noDecidingValues();

export const summaryOf = (target: PagesTarget) => {
  switch (target.op) {
    case "change": {
      return [
        `Change the page ${targetTitle(target.page.name)}`,
        ...(target.call.request === undefined
          ? []
          : [`To show: ${quoted(target.call.request)}`]),
      ].join("\n");
    }
    case "delete": {
      const [{ name }, ...more] = target.pages;
      return more.length === 0
        ? `Delete the page ${targetTitle(name)}`
        : [
            `Delete ${target.pages.length} pages:`,
            ...target.pages.map((page) => `- ${targetTitle(page.name)}`),
          ].join("\n");
    }
    case "other": {
      return "Work with the pages";
    }
    default: {
      return target satisfies never;
    }
  }
};

const stateOfPage = ({ pageId, version, forgetCount }: StoredPage) => ({
  pageId,
  version,
  forgetCount,
});

export const targetStateOf = (target: PagesTarget) => {
  switch (target.op) {
    case "change": {
      return stateOfPage(target.page);
    }
    case "delete": {
      return { pages: target.pages.map(stateOfPage) };
    }
    case "other": {
      return;
    }
    default: {
      return target satisfies never;
    }
  }
};

const labelOfPage = (op: ChangeOp, { name }: StoredPage) =>
  sameTarget(
    `page ${targetTitle(name)}`,
    spokenChange(op, `the page ${targetTitle(name)}`, [spokenNameOf(name)])
  );

const labelOfDelete = ([first, ...more]: DeletedPages) => {
  if (more.length === 0) {
    return labelOfPage("delete", first);
  }
  const count = more.length + 1;
  const pages = `${count} pages`;
  return sameTarget(pages, spokenChange("delete", pages, [String(count)]));
};

export const targetLabelOf = (target: PagesTarget): TargetLabel => {
  switch (target.op) {
    case "change": {
      return labelOfPage("change", target.page);
    }
    case "delete": {
      return labelOfDelete(target.pages);
    }
    case "other": {
      return {};
    }
    default: {
      return target satisfies never;
    }
  }
};

export const changeWordsOf = ({ op }: BillyPagesCall) => {
  if (op === "change") {
    return changing("change to a page");
  }
  return op === "delete" ? changing("delete of a page") : undefined;
};
