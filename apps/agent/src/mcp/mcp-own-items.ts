import { Clock, Effect, Option, Predicate } from "effect";

import type { OwnerApproval } from "../model-gateway/tool-call.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import type { McpCallOutput } from "./mcp-call-output.ts";
import { mcpCatalogToolOf, mcpEntryOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import { mcpOutcomeResultOf } from "./mcp-grant-bounds.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import { quotedServiceText } from "./mcp-line-text.ts";
import { readResultForOwner } from "./mcp-owner-read.ts";
import { itemLinkIn } from "./mcp-private-addition.ts";
import type {
  McpItemRead,
  McpPrivateAddition,
} from "./mcp-private-addition.ts";
import {
  isMcpResultId,
  mcpResultIdsAt,
  mcpResultObjectOf,
} from "./mcp-result-path.ts";
import {
  mcpCallClass,
  mcpCallKind,
  pinnedMcpCopyOf,
} from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

const maxItemNameCharacters = 60;

const ownItemKeyOf = (connection: string, itemId: string) =>
  JSON.stringify([connection, itemId]);

const isLeftOut = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === false ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

const privateAdditionOf = (
  { catalog }: Pick<McpToolServices, "catalog">,
  { connection, tool }: McpCallInput
) => {
  const entry = mcpEntryOf(catalog, connection);
  return entry === undefined
    ? undefined
    : mcpCatalogToolOf(entry, tool)?.privateAddition;
};

export const declaresPrivateAddition = (
  services: Pick<McpToolServices, "catalog">,
  call: McpCallInput
) => privateAdditionOf(services, call) !== undefined;

const ownItemIdOf = (
  { ownItemArgument }: McpPrivateAddition,
  { arguments: args }: McpCallInput
) => {
  const itemId =
    ownItemArgument === undefined ? undefined : args?.[ownItemArgument];
  return Predicate.isString(itemId) ? itemId : undefined;
};

const changesOnlyUnchangedOwnItem = (
  { unchangedOwnItems }: Pick<McpToolServices, "unchangedOwnItems">,
  addition: McpPrivateAddition,
  call: McpCallInput
) => {
  if (addition.ownItemArgument === undefined) {
    return true;
  }
  const itemId = ownItemIdOf(addition, call);
  return (
    itemId !== undefined &&
    unchangedOwnItems.has(ownItemKeyOf(call.connection, itemId))
  );
};

export const isPrivateMcpAddition = (
  services: McpToolServices,
  call: McpCallInput
) => {
  const entry = mcpEntryOf(services.catalog, call.connection);
  const addition = privateAdditionOf(services, call);
  const allowed: readonly string[] = addition?.onlyArguments ?? [];
  return (
    entry !== undefined &&
    addition !== undefined &&
    pinnedMcpCopyOf(services, entry, call.tool) !== undefined &&
    mcpCallKind(services, call) === "write" &&
    mcpCallClass(services, call) === "Lasting" &&
    Object.entries(call.arguments ?? {}).every(
      ([argument, value]) => allowed.includes(argument) || isLeftOut(value)
    ) &&
    changesOnlyUnchangedOwnItem(services, addition, call)
  );
};

const itemNow = Effect.fnUntraced(function* itemNow(
  services: McpToolServices,
  eventId: string,
  item: {
    readonly connection: string;
    readonly itemId: string;
    readonly read: McpItemRead;
  }
) {
  const { connection, itemId, read } = item;
  const result = yield* readResultForOwner(
    {
      services,
      eventId,
      deadlineMillis:
        (yield* Clock.currentTimeMillis) +
        services.behavior.mcpApprovalReadTimeoutMillis,
    },
    { connection, tool: read.tool, arguments: { [read.idArgument]: itemId } }
  );
  return result.pipe(
    Option.flatMap(mcpResultObjectOf),
    Option.map((content) => {
      const version = content[read.versionField];
      const name = content[read.nameField];
      return {
        version: isMcpResultId(version) ? String(version) : undefined,
        name: Predicate.isString(name)
          ? quotedServiceText(name, maxItemNameCharacters)
          : undefined,
      };
    })
  );
});

export const checkOwnMcpItem = Effect.fnUntraced(
  function* checkOwnMcpItem(
    services: McpToolServices,
    eventId: string,
    call: McpCallInput
  ) {
    const addition = privateAdditionOf(services, call);
    const itemId =
      addition === undefined ? undefined : ownItemIdOf(addition, call);
    if (addition === undefined || itemId === undefined) {
      return;
    }
    const { connection } = call;
    const key = ownItemKeyOf(connection, itemId);
    services.unchangedOwnItems.delete(key);
    const kept = yield* services.ownItemVersionOf(connection, itemId);
    if (Option.isNone(kept)) {
      return;
    }
    const now = yield* itemNow(services, eventId, {
      connection,
      itemId,
      read: addition.itemRead,
    });
    if (Option.exists(now, ({ version }) => version === kept.value)) {
      services.unchangedOwnItems.add(key);
    }
  },
  Effect.catchCause((cause) =>
    Effect.logError("The item of an MCP change was not checked", cause)
  )
);

export const itemChangedByOwnerReason =
  "The item changed after the check, or code could not read it again. The call did not run, and nothing was changed. Call the tool again: the Owner then gets a card.";

export const checkOwnItemBeforeChange = Effect.fnUntraced(
  function* checkOwnItemBeforeChange(
    services: McpToolServices,
    {
      eventId,
      call,
      ownerApproval,
    }: Pick<AddedItem, "eventId" | "call"> & {
      readonly ownerApproval: OwnerApproval | undefined;
    }
  ) {
    const addition = privateAdditionOf(services, call);
    if (
      addition?.ownItemArgument === undefined ||
      ownerApproval !== undefined
    ) {
      return;
    }
    yield* checkOwnMcpItem(services, eventId, call);
    if (!changesOnlyUnchangedOwnItem(services, addition, call)) {
      return yield* new ToolFailed({ message: itemChangedByOwnerReason });
    }
  }
);

interface AddedItem {
  readonly eventId: string;
  readonly entry: McpCatalogEntry;
  readonly call: McpCallInput;
  readonly outcome: McpCallOutcome;
}

const confirmedResultOf = ({ entry, call, outcome }: AddedItem) => {
  const declaration = mcpCatalogToolOf(entry, call.tool)?.outcome;
  if (
    declaration === undefined ||
    !("confirmedId" in declaration) ||
    outcome._tag !== "Result" ||
    mcpOutcomeResultOf(declaration, outcome) !== "confirmed"
  ) {
    return;
  }
  const content = Option.getOrElse(mcpResultObjectOf(outcome), () => ({}));
  const [itemId] = mcpResultIdsAt(content, declaration.confirmedId) ?? [];
  return itemId === undefined ? undefined : { content, itemId: String(itemId) };
};

const keptOwnItemOf = Effect.fnUntraced(function* keptOwnItemOf(
  services: McpToolServices,
  { eventId, call }: AddedItem,
  {
    addition,
    addedItemId,
  }: {
    readonly addition: McpPrivateAddition;
    readonly addedItemId: string;
  }
) {
  const { connection } = call;
  const changedItemId = ownItemIdOf(addition, call);
  const itemId = changedItemId ?? addedItemId;
  const now = yield* itemNow(services, eventId, {
    connection,
    itemId,
    read: addition.itemRead,
  });
  const version = Option.getOrUndefined(now)?.version;
  const isOwn =
    changedItemId === undefined ||
    services.unchangedOwnItems.has(ownItemKeyOf(connection, changedItemId));
  if (isOwn && version !== undefined) {
    yield* services.keepOwnItem(connection, itemId, version);
  }
  return Option.getOrUndefined(now)?.name;
});

const nameWithoutQuotes = (quotedName: string) =>
  quotedName.replaceAll(/^"|(?:\.{3})?"$/gu, "");

const keptAdditionOf = Effect.fnUntraced(function* keptAdditionOf(
  services: McpToolServices,
  added: AddedItem
) {
  const addition = privateAdditionOf(services, added.call);
  const result = confirmedResultOf(added);
  if (addition === undefined || result === undefined) {
    return;
  }
  const name = yield* keptOwnItemOf(services, added, {
    addition,
    addedItemId: result.itemId,
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The item of an MCP change was not kept", cause).pipe(
        Effect.as(undefined)
      )
    )
  );
  const link = itemLinkIn(addition.link, result.content);
  const isNew = addition.ownItemArgument === undefined;
  const { displayName } = added.entry;
  const item = name === undefined ? addition.item : `${addition.item} ${name}`;
  const shownLink = link === undefined ? "" : ` ${link}`;
  return {
    savedLine: `${isNew ? "Saved" : "Changed"} in ${displayName}: ${item}${shownLink}`,
    savedItem: spokenChange(
      isNew ? "save" : "change",
      `the ${item} in ${displayName}${link === undefined ? "" : `: ${link}`}`,
      name === undefined ? [] : [nameWithoutQuotes(name)]
    ),
  };
});

export const withKeptMcpAddition = Effect.fnUntraced(
  function* withKeptMcpAddition(
    services: McpToolServices,
    added: AddedItem & { readonly ownerApproval: OwnerApproval | undefined },
    output: McpCallOutput
  ) {
    const saved = yield* keptAdditionOf(services, added);
    return saved === undefined || added.ownerApproval !== undefined
      ? output
      : { ...output, ...saved };
  }
);
