import { Context } from "effect";
import type { Effect } from "effect";

import type {
  ServerQuestionForm,
  ServerQuestionValue,
} from "./mcp-server-form.ts";
import type { McpToolCopy } from "./mcp-tool-copy.ts";
import type { OAuthClientMode } from "./oauth-discovery.ts";
import type { McpLastError } from "./oauth-storage-keys.ts";

export interface McpCallRequest {
  readonly catalogId: string;
  readonly tool: string;
  readonly arguments: Readonly<Record<string, unknown>>;
  readonly expectedFingerprint: string;
  readonly connectTimeoutMillis: number;
  readonly callTimeoutMillis: number;
}

export type McpInputResponse =
  | {
      readonly action: "accept";
      readonly content: Readonly<Record<string, ServerQuestionValue>>;
    }
  | { readonly action: "decline" };

export interface McpInputAnswer {
  readonly inputKey: string;
  readonly requestState: string | undefined;
  readonly response: McpInputResponse;
}

export interface McpRetryRequest extends McpCallRequest {
  readonly answer: McpInputAnswer;
}

export type McpCallOutcome =
  | {
      readonly _tag: "Result";
      readonly isError: boolean;
      readonly text: string;
      readonly structured: unknown;
    }
  | {
      readonly _tag: "InputRequired";
      readonly form: ServerQuestionForm;
      readonly requestState: string | undefined;
      readonly sentArguments: Readonly<Record<string, unknown>>;
    }
  | {
      readonly _tag: "Failed";
      readonly reason:
        | "timed_out"
        | "failed"
        | "not_connected"
        | "needs_sign_in"
        | "insufficient_scope"
        | "definition_changed"
        | "input_unsupported";
      readonly liveTool?: McpToolCopy;
    };

export interface McpAddConnectionOutcome {
  readonly outcome: "added" | "unknown_catalog_entry" | "failed";
}

export interface McpRefreshOutcome {
  readonly outcome:
    | "refreshed"
    | "failed"
    | "timed_out"
    | "not_ready"
    | "unknown_catalog_entry";
}

export type McpRevocation = "revoked" | "failed" | "not_attempted";

export type McpDisconnectOutcome =
  | { readonly outcome: "disconnected"; readonly revocation: McpRevocation }
  | { readonly outcome: "unknown_catalog_entry" | "failed" };

export interface McpOAuthRequest {
  readonly catalogId: string;
  readonly redirectUrl: string;
  readonly clientMetadataUrl: string | undefined;
  readonly proofId: string;
}

export type McpConsentOutcome =
  | {
      readonly outcome: "ready_to_consent";
      readonly serverName: string;
      readonly authorizationServer: string;
      readonly clientMode: OAuthClientMode;
    }
  | {
      readonly outcome: "ready_for_api_key";
      readonly serverName: string;
      readonly serverOrigin: string;
    }
  | {
      readonly outcome:
        | "unknown_catalog_entry"
        | "already_connected"
        | "unavailable";
    };

export type McpOAuthStartOutcome =
  | {
      readonly outcome: "started";
      readonly serverName: string;
      readonly authorizationUrl: string;
    }
  | {
      readonly outcome:
        | "unknown_catalog_entry"
        | "already_connected"
        | "proof_used"
        | "unavailable";
    };

export interface McpApiKeyRequest {
  readonly catalogId: string;
  readonly proofId: string;
  readonly apiKey: string;
}

export type McpApiKeyOutcome =
  | {
      readonly outcome: "connected" | "failed";
      readonly serverName: string;
    }
  | {
      readonly outcome:
        | "unknown_catalog_entry"
        | "already_connected"
        | "proof_used"
        | "invalid_api_key"
        | "unavailable";
    };

export interface McpOAuthCallback {
  readonly nonce: string;
  readonly code: string | undefined;
  readonly iss: string | undefined;
  readonly error: string | undefined;
}

export type McpCallbackOutcome =
  | { readonly outcome: "connected"; readonly serverName: string }
  | {
      readonly outcome: "denied" | "failed" | "already_connected";
      readonly serverName: string;
    }
  | { readonly outcome: "not_started" };

export interface McpHubRpc {
  readonly describeConsent: (
    request: McpOAuthRequest
  ) => Promise<McpConsentOutcome>;
  readonly startOAuth: (
    request: McpOAuthRequest
  ) => Promise<McpOAuthStartOutcome>;
  readonly connectWithApiKey: (
    request: McpApiKeyRequest
  ) => Promise<McpApiKeyOutcome>;
  readonly completeOAuth: (
    callback: McpOAuthCallback
  ) => Promise<McpCallbackOutcome>;
  readonly addConnection: (
    catalogId: string,
    connectTimeoutMillis: number
  ) => Promise<McpAddConnectionOutcome>;
  readonly callTool: (request: McpCallRequest) => Promise<McpCallOutcome>;
  readonly retryTool: (request: McpRetryRequest) => Promise<McpCallOutcome>;
  readonly disconnect: (catalogId: string) => Promise<McpDisconnectOutcome>;
  readonly acknowledgeRemoval: (catalogId: string) => Promise<void>;
  readonly removeOwnerStorage: () => Promise<void>;
  readonly lastError: (catalogId: string) => Promise<McpLastError | undefined>;
  readonly refreshToolCatalog: (
    catalogId: string,
    connectTimeoutMillis: number
  ) => Promise<McpRefreshOutcome>;
}

export class McpHubPort extends Context.Service<
  McpHubPort,
  {
    readonly routingId: string;
    readonly callTool: (
      request: McpCallRequest
    ) => Effect.Effect<McpCallOutcome>;
    readonly retryTool: (
      request: McpRetryRequest
    ) => Effect.Effect<McpCallOutcome>;
    readonly disconnect: (
      catalogId: string
    ) => Effect.Effect<McpDisconnectOutcome>;
    readonly acknowledgeRemoval: (catalogId: string) => Effect.Effect<void>;
  }
>()("McpHubPort") {}
