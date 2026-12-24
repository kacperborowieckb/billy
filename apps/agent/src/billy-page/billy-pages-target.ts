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
import type { BillyPages, StoredPage } from "./billy-pages.ts";

type Pages = Pick<BillyPages["Service"], "byId" | "list">;

export const unknownPageMessage =
  "No page has this id. Call billy_pages with op list and use an id that it returns.";

type ChangeOp = "change" | "delete";

export type PagesTarget =
  | {
      readonly op: ChangeOp;
      readonly call: BillyPagesCall;
      readonly page: StoredPage;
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

export const targetOfCall = (
  pages: Pick<Pages, "byId">,
  call: BillyPagesCall
) => {
  const { op } = call;
  return changesStoredPage(op)
    ? Effect.map(pageNamed(pages, call), (page): PagesTarget => ({
        op,
        call,
        page,
      }))
    : Effect.succeed<PagesTarget>({ op: "other", otherOp: op, call });
};

export const decidingValuesOf = (
  pages: Pick<Pages, "list">,
  call: BillyPagesCall
) =>
  isChangeOfPage(call)
    ? pages.list.pipe(
        Effect.map((stored) => [
          ...targetArguments(
            "pageId",
            [call.pageId],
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
      return `Delete the page ${targetTitle(target.page.name)}`;
    }
    case "other": {
      return "Work with the pages";
    }
    default: {
      return target satisfies never;
    }
  }
};

export const targetStateOf = (target: PagesTarget) =>
  target.op === "other"
    ? undefined
    : {
        pageId: target.page.pageId,
        version: target.page.version,
        forgetCount: target.page.forgetCount,
      };

export const targetLabelOf = (target: PagesTarget): TargetLabel => {
  if (target.op === "other") {
    return {};
  }
  const { name } = target.page;
  return sameTarget(
    `page ${targetTitle(name)}`,
    spokenChange(target.op, `the page ${targetTitle(name)}`, [
      spokenNameOf(name),
    ])
  );
};

export const changeWordsOf = ({ op }: BillyPagesCall) => {
  if (op === "change") {
    return changing("change to a page");
  }
  return op === "delete" ? changing("delete of a page") : undefined;
};
