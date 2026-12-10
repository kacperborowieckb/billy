import { chosenMcpCallOf } from "../mcp/mcp-call-connection.ts";
import { callRefusalOf } from "../mcp/mcp-tool-services.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { pageDestinationOf } from "../page-read/page-read-names.ts";
import { pageHostOf } from "../page-read/page-url.ts";
import type { ReadInput } from "./watched-read.ts";

interface WatchDestinationInput {
  readonly op: string;
  readonly read?: ReadInput | undefined;
  readonly page?: { readonly url: string } | undefined;
}

export const watchDestinationsOf = (
  mcp: McpToolServices,
  { op, read, page }: WatchDestinationInput
): readonly string[] => {
  if (op !== "set_up" && op !== "change") {
    return [];
  }
  if (page !== undefined) {
    return [pageDestinationOf(pageHostOf(page.url))];
  }
  if (read === undefined) {
    return [];
  }
  const chosen = chosenMcpCallOf(mcp, read);
  return chosen._tag === "Success" &&
    callRefusalOf(mcp, chosen.success) === undefined
    ? [chosen.success.connection]
    : [];
};
