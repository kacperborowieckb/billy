import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import {
  readMcpToolDefinitions,
  renderMcpToolDefinitions,
} from "./mcp-fingerprints.ts";
import { mcpProfileDirectory } from "./mcp-profile-file.ts";
import { writeMcpProfileDraft } from "./mcp-profile-write.ts";
import {
  localWorkerUrl,
  operatorTokenFor,
  operatorTokenSource,
} from "./operator.ts";

export const mcpFingerprints = Command.make(
  "mcp-fingerprints",
  {
    owner: Flag.String("owner").pipe(
      Flag.withDescription("The Owner Id that has the MCP Connection")
    ),
    connection: Flag.String("connection").pipe(
      Flag.withDescription("The catalog id of the MCP Connection")
    ),
    url: Flag.String("url").pipe(
      Flag.withDescription("The Worker URL"),
      Flag.withDefault(localWorkerUrl)
    ),
    writeProfile: Flag.Boolean("write-profile").pipe(
      Flag.withDescription(
        "Draft the tool list into the profile data file of the server and print only what changed since the last draft"
      ),
      Flag.withDefault(false)
    ),
  },
  ({ owner, connection, url, writeProfile }) =>
    Effect.gen(function* mcpFingerprintsCommand() {
      const token = yield* operatorTokenFor(url);
      const readDefinitions = readMcpToolDefinitions({
        workerUrl: url,
        token,
        ownerId: owner,
        catalogId: connection,
      });
      const report = writeProfile
        ? writeMcpProfileDraft({
            directory: mcpProfileDirectory,
            catalogId: connection,
            readDefinitions,
          })
        : readDefinitions.pipe(Effect.map(renderMcpToolDefinitions));
      yield* Console.log(yield* report);
    })
).pipe(
  Command.withDescription(
    `Fetch the tool list of a connected MCP server again through the Worker's Operator route. Print each tool definition with its fingerprint, or with --write-profile update the profile data file of the server. ${operatorTokenSource}`
  )
);
