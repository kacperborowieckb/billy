import { Effect } from "effect";

import type { FingerprintedMcpToolCopy } from "../src/mcp/mcp-tool-fingerprint.ts";
import {
  renderMcpToolDefinitions,
  withHiddenCharactersShown,
} from "./mcp-fingerprints.ts";
import { draftMcpProfile } from "./mcp-profile-draft.ts";
import type { McpProfileDraft } from "./mcp-profile-draft.ts";
import {
  mcpProfilePath,
  readMcpProfile,
  writeMcpProfile,
} from "./mcp-profile-file.ts";

const shownLinesOf = (items: readonly string[]) =>
  items.map((item) => withHiddenCharactersShown(`- ${item}`));

const changeReportOf = (
  path: string,
  { changes, toReview }: McpProfileDraft
) => {
  if (changes.length === 0) {
    return [`No change since the last draft of ${path}.`];
  }
  const report = [
    `Changes since the last draft of ${path}:`,
    ...shownLinesOf(changes),
  ];
  if (toReview.length > 0) {
    report.push(
      "Definitions to review:",
      renderMcpToolDefinitions(toReview),
      "Review these definitions and the diff of the file. Then edit only the exceptions."
    );
  }
  return report;
};

const refusedNameReportOf = ({ refusedNames }: McpProfileDraft) =>
  refusedNames.length === 0
    ? []
    : [
        "A profile cannot list these names, so the annotations decide their class:",
        ...shownLinesOf(refusedNames),
      ];

const renderMcpProfileDraft = (path: string, draft: McpProfileDraft) =>
  [...changeReportOf(path, draft), ...refusedNameReportOf(draft)].join("\n");

export const writeMcpProfileDraft = Effect.fnUntraced(
  function* writeMcpProfileDraft<E, R>({
    directory,
    catalogId,
    readDefinitions,
  }: {
    readonly directory: string;
    readonly catalogId: string;
    readonly readDefinitions: Effect.Effect<
      readonly FingerprintedMcpToolCopy[],
      E,
      R
    >;
  }) {
    const path = mcpProfilePath(directory, catalogId);
    const definitions = yield* readDefinitions;
    const profile = yield* readMcpProfile(path, catalogId);
    const draft = draftMcpProfile(profile, definitions);
    if (draft.changes.length > 0) {
      yield* writeMcpProfile(path, draft.profile);
    }
    return renderMcpProfileDraft(path, draft);
  }
);
