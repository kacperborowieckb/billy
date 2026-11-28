import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type {
  McpConnectionHealth,
  AccessOutcome,
} from "./mcp-connection-health.ts";
import { McpConnectionRemovedError } from "./mcp-connection-removed-error.ts";
import type { FetchFunction } from "./mcp-outbound-guard.ts";
import { McpRefreshUnavailableError } from "./mcp-refresh-unavailable-error.ts";
import { McpSignInRequiredError } from "./mcp-sign-in-required-error.ts";
import { credentialHeaderOf } from "./mcp-sign-in.ts";
import type { McpSignIn } from "./mcp-sign-in.ts";

export const mcpRequestDeadlineMillis = 120_000;

export interface McpAuthorizedFetchInput {
  readonly send: FetchFunction;
  readonly entry: McpCatalogEntry;
  readonly ownerId: string;
  readonly health: McpConnectionHealth;
  readonly queueWaitsOnConnect: () => boolean;
}

const challengeParameterPattern =
  /(?<name>[\w-]+)\s*=\s*(?:"(?<quoted>(?:[^"\\]|\\.)*)"|(?<bare>[^\s,"]*))/gu;

export const isInsufficientScope = (response: Response) =>
  response.status === 403 &&
  [
    ...(response.headers.get("WWW-Authenticate") ?? "").matchAll(
      challengeParameterPattern
    ),
  ].some(({ groups }) => {
    const { name, quoted, bare } = groups ?? {};
    return (
      name?.toLowerCase() === "error" &&
      (quoted ?? bare) === "insufficient_scope"
    );
  });

const credentialFrom = (outcome: AccessOutcome) => {
  if (outcome._tag === "SignInRequired") {
    throw new McpSignInRequiredError("The MCP Connection needs a new sign-in");
  }
  if (outcome._tag === "NotConnected") {
    throw new McpConnectionRemovedError("The MCP Connection was removed");
  }
  if (outcome._tag === "Unavailable") {
    throw new McpRefreshUnavailableError("The MCP sign-in is unavailable");
  }
  return outcome.credential;
};

interface Attempt {
  readonly base: Request;
  readonly signIn: McpSignIn | undefined;
  readonly credential: string | undefined;
}

const attemptOf = (
  send: FetchFunction,
  { base, signIn, credential }: Attempt
) => {
  const headers = new Headers(base.headers);
  if (credential !== undefined) {
    const { name, valuePrefix } = credentialHeaderOf(signIn);
    headers.set(name, `${valuePrefix}${credential}`);
  }
  const deadline =
    base.method === "GET"
      ? []
      : [AbortSignal.timeout(mcpRequestDeadlineMillis)];
  return send(
    new Request(base.clone(), {
      headers,
      signal: AbortSignal.any([base.signal, ...deadline]),
    })
  );
};

const refusedNote = (
  response: Response
):
  | {
      readonly reason: "unauthorized" | "insufficient_scope";
      readonly httpStatus: number;
    }
  | undefined => {
  if (response.status === 401) {
    return { reason: "unauthorized", httpStatus: 401 };
  }
  return isInsufficientScope(response)
    ? { reason: "insufficient_scope", httpStatus: 403 }
    : undefined;
};

export const authorizedFetch =
  ({
    send,
    entry,
    ownerId,
    health,
    queueWaitsOnConnect,
  }: McpAuthorizedFetchInput): FetchFunction =>
  async (input, init) => {
    const base = new Request(input, init);
    const holdsQueue = queueWaitsOnConnect();
    const used = credentialFrom(
      holdsQueue
        ? await health.storedCredential(entry, ownerId)
        : await health.credentialFor(entry, ownerId)
    );
    const { signIn } = entry;
    const first = await attemptOf(send, { base, signIn, credential: used });
    const firstRefusal = refusedNote(first);
    if (firstRefusal === undefined) {
      return first;
    }
    await first.body?.cancel();
    if (queueWaitsOnConnect()) {
      throw new McpRefreshUnavailableError(
        "The MCP server refused the sign-in"
      );
    }
    const recovered = credentialFrom(
      firstRefusal.reason === "unauthorized"
        ? await health.recoverFromRejection(entry, ownerId, used)
        : await health.confirmRejection({
            entry,
            ownerId,
            rejectedCredential: used,
            note: { phase: "request", ...firstRefusal },
          })
    );
    const second = await attemptOf(send, {
      base,
      signIn,
      credential: recovered,
    });
    const secondRefusal = refusedNote(second);
    if (secondRefusal === undefined) {
      return second;
    }
    await second.body?.cancel();
    credentialFrom(
      await health.confirmRejection({
        entry,
        ownerId,
        rejectedCredential: recovered,
        note: { phase: "request", ...secondRefusal },
      })
    );
    throw new McpSignInRequiredError("The MCP Connection needs a new sign-in");
  };
