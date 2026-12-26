import { Effect, Option } from "effect";

import { Outbox } from "../approval/outbox.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BillyPages } from "../billy-page/billy-pages.ts";
import { queuedSendOfferIdOf } from "../channels/undo-offer.ts";
import { ContactDetails } from "../contact-details/contact-details.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { isPinnedStoredTool } from "../mcp/mcp-stored-pin.ts";
import { FollowUpHabits } from "../night-review/follow-up-habits.ts";
import { Notes } from "../notes/notes.ts";
import { PlannedJobs } from "../planned-job/planned-jobs.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { Profile } from "../profile/profile.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import type { RecordedUndo, UndoableItem } from "../receipt/change-undos.ts";
import { spokenName } from "../receipt/service-change-text.ts";
import { isInverseStillValid } from "../receipt/undo-inverse-state.ts";
import { undoReceiptItemToolName } from "../receipt/undo-output.ts";
import { Routines } from "../routine/routines.ts";
import { Schedules } from "../schedule/schedules.ts";
import { WorkLog } from "../work-log/work-log.ts";
import type { Burst } from "./burst.ts";

const undoPageSize = 50;

export const undoItemsRule = `These changes can still be undone, also a change that the Owner asked for. When the Owner asks in words to undo one, call ${undoReceiptItemToolName} with its id as itemId. Code puts back exactly that change. Each line shows only the id and the kind of change. When the Owner does not say which change and more than one line fits, ask which one, and never guess an id:`;

const itemLine = ({ itemId, ownerLine }: UndoableItem) =>
  `- ${itemId}: ${ownerLine}`;

const waitingLinesOf = Effect.fnUntraced(function* waitingLinesOf() {
  const outbox = yield* Outbox;
  const waiting = yield* outbox.waitingSends;
  const sends = yield* Effect.forEach(waiting.toReversed(), ({ sendId }) =>
    outbox.find(sendId)
  );
  return sends
    .flatMap(Option.toArray)
    .map(
      ({ sendId, catalogId, tool }) =>
        `- ${queuedSendOfferIdOf(sendId)}: ${spokenName(tool)} in ${spokenName(catalogId)}, which did not run yet. An undo stops it.`
    );
});

const repliedNoLongerUndoableLine =
  'The message that the Owner replies to held changes that can no longer be undone. When the Owner says "undo that", do not undo another item. Say that it cannot be undone.';

const repliedLine = (items: readonly UndoableItem[]) =>
  `The message that the Owner replies to holds ${items.map(({ itemId }) => itemId).join(", ")}. An undo of "that" means ${items.length === 1 ? "this item" : "one of these items"}.`;

const repliedLinesOf = (valid: readonly UndoableItem[], heldCount: number) => {
  if (valid.length > 0) {
    return [repliedLine(valid)];
  }
  return heldCount > 0 ? [repliedNoLongerUndoableLine] : [];
};

export const undoItemsSection = Effect.fnUntraced(function* undoItemsSection(
  behavior: BehaviorConfig,
  repliedToChannelMessageIds: readonly string[]
) {
  const undos = yield* ChangeUndos;
  const mcpConnections = yield* McpConnections;
  const services = {
    isPinnedServiceTool: (catalogId: string, tool: string) =>
      isPinnedStoredTool(mcpConnections, catalogId, tool),
    schedules: yield* Schedules,
    notes: yield* Notes,
    preferences: yield* OwnerPreferences,
    profile: yield* Profile,
    contactDetails: yield* ContactDetails,
    routines: yield* Routines,
    followUpHabits: yield* FollowUpHabits,
    goalPlans: yield* GoalPlans,
    plannedJobs: yield* PlannedJobs,
    workLog: yield* WorkLog,
    billyPages: yield* BillyPages,
  };
  const validOf = (recorded: readonly RecordedUndo[]) =>
    Effect.all(
      recorded.map((item) =>
        isInverseStillValid(services, item.inverse).pipe(
          Effect.orDie,
          Effect.map((valid) => (valid ? [item] : []))
        )
      )
    ).pipe(Effect.map((kept) => kept.flat()));
  const newestValid = Effect.fnUntraced(function* newestValid() {
    const found: RecordedUndo[] = [];
    for (
      let offset = 0;
      found.length < behavior.maxListedUndoItems;
      offset += undoPageSize
    ) {
      const page = yield* undos
        .undoablePage({ limit: undoPageSize, offset })
        .pipe(Effect.orDie);
      if (page.length === 0) {
        break;
      }
      found.push(...(yield* validOf(page)));
    }
    return found.slice(0, behavior.maxListedUndoItems);
  });
  const repliedItems = (yield* Effect.all(
    repliedToChannelMessageIds.map((channelMessageId) =>
      undos.changesOfReplyTo(channelMessageId).pipe(Effect.orDie)
    )
  )).flat();
  const named = yield* validOf(repliedItems.filter(({ undone }) => !undone));
  const items = [
    ...named,
    ...(yield* newestValid()).filter(
      (item) => !named.some(({ itemId }) => itemId === item.itemId)
    ),
  ].slice(0, behavior.maxListedUndoItems);
  const repliedLines = repliedLinesOf(named, repliedItems.length);
  const lines = [...(yield* waitingLinesOf()), ...items.map(itemLine)];
  if (lines.length === 0 && repliedLines.length === 0) {
    return [];
  }
  return [
    [
      ...(lines.length === 0 ? [] : [undoItemsRule, ...lines]),
      ...repliedLines,
    ].join("\n"),
  ];
});

export const repliedToIdsOf = (burst: Burst) =>
  burst.flatMap((event) =>
    event.repliedToChannelMessageId === undefined
      ? []
      : [event.repliedToChannelMessageId]
  );
