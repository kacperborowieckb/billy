import { DateTime, Effect } from "effect";

import { keepChromeReady } from "../browser/keep-chrome-ready.ts";
import { Directory } from "../directory/directory.ts";
import { deleteRemovedOwners } from "../owner-removal/delete-removed-owners.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { runLogged } from "../tracing/worker-logs.ts";
import {
  handleAskAboutPage,
  handleCurrentPageSource,
  handleLastPageValues,
  handleListPages,
  handleOpenPage,
  handleSharePage,
  handleUpdatePage,
} from "./billy-page-routes.ts";
import { handleListDevices, handleRevokeDevice } from "./device-management.ts";
import {
  handleAddPairingCode,
  handleDeviceSocket,
  handlePairDevice,
} from "./device-routes.ts";
import {
  handleOpenLiveView,
  handleStopLiveView,
  handleWatchLiveView,
} from "./live-view-routes.ts";
import { handleClientMetadata, handleMcpConnect } from "./mcp-connect.ts";
import { handleOAuthCallback } from "./oauth-callback.ts";
import { handlePrepareChrome } from "./operator-chrome-route.ts";
import {
  handleAddClaimLink,
  handleReadClaim,
} from "./operator-claim-routes.ts";
import {
  handleOperatorListDevices,
  handleOperatorRevokeDevice,
} from "./operator-device-routes.ts";
import {
  handleListOwners,
  handleReadGoalsReport,
} from "./operator-goals-routes.ts";
import {
  handleAddInvite,
  handleCancelInvite,
  handleListInvites,
} from "./operator-invite-routes.ts";
import {
  handleCloseFeedback,
  handleListFeedback,
  handleListLabRuns,
  handleOpenLabRun,
} from "./operator-lab-routes.ts";
import {
  handleRemoveFriend,
  handleUndoRemoval,
} from "./operator-removal-routes.ts";
import {
  handleAddMcpConnection,
  handleAddOwner,
  handleListFailedTurns,
  handleReadCostLimits,
  handleSetCostLimit,
  handleListNewestTraces,
  handleReadDelivery,
  handleReadQueryMisses,
  handleReadTrace,
  handleRefreshMcpConnection,
} from "./operator-routes.ts";
import { handleReadRunningVersion } from "./operator-running-version-route.ts";
import {
  handleRemoveTelegramWebhook,
  handleSetTelegramWebhook,
} from "./operator-telegram-webhook-route.ts";
import { handleReadWakeReasons } from "./operator-wake-reasons-route.ts";
import { handleOwnerProofToken } from "./owner-proof-token-route.ts";
import { handlePhonePairing } from "./phone-pairing.ts";
import type { EdgeRouteKey } from "./routes.ts";
import { handleTelegramUpdate } from "./telegram-webhook.ts";
import { handleUpload } from "./upload-route.ts";
import { handleYourDevices } from "./your-devices-page.ts";

const handlers: Record<
  EdgeRouteKey,
  (
    request: Request,
    env: Env
  ) => Effect.Effect<Response, unknown, Directory | OperatorMetrics>
> = {
  "POST /telegram/webhook": handleTelegramUpdate,
  "POST /operator/owners": handleAddOwner,
  "POST /operator/claim": handleAddClaimLink,
  "GET /operator/claim": handleReadClaim,
  "POST /operator/invites": handleAddInvite,
  "GET /operator/invites": handleListInvites,
  "POST /operator/invites/cancel": handleCancelInvite,
  "POST /operator/invites/remove": handleRemoveFriend,
  "POST /operator/invites/undo-removal": handleUndoRemoval,
  "POST /operator/pairing-codes": handleAddPairingCode,
  "POST /app/pair": handlePairDevice,
  "GET /app/socket": handleDeviceSocket,
  "POST /app/files": handleUpload,
  "POST /app/owner-proof-token": handleOwnerProofToken,
  "GET /app/devices": handleListDevices,
  "POST /app/devices/revoke": handleRevokeDevice,
  "GET /app/your-devices": handleYourDevices,
  "POST /app/your-devices": handleYourDevices,
  "GET /app/connect": handlePhonePairing,
  "POST /app/connect": handlePhonePairing,
  "GET /operator/devices": handleOperatorListDevices,
  "POST /operator/devices/revoke": handleOperatorRevokeDevice,
  "GET /operator/failures": handleListFailedTurns,
  "GET /operator/query-misses": handleReadQueryMisses,
  "GET /operator/owners": handleListOwners,
  "GET /operator/goals-report": handleReadGoalsReport,
  "GET /operator/wake-reasons": handleReadWakeReasons,
  "GET /operator/running-version": handleReadRunningVersion,
  "POST /operator/telegram-webhook/set": handleSetTelegramWebhook,
  "POST /operator/telegram-webhook/remove": handleRemoveTelegramWebhook,
  "POST /operator/chrome/prepare": handlePrepareChrome,
  "GET /operator/deliveries": handleReadDelivery,
  "GET /operator/traces": handleReadTrace,
  "GET /operator/lab/runs": handleListLabRuns,
  "GET /operator/lab/run": handleOpenLabRun,
  "GET /operator/lab/feedback": handleListFeedback,
  "POST /operator/lab/feedback/close": handleCloseFeedback,
  "GET /operator/cost-limits": handleReadCostLimits,
  "POST /operator/cost-limits": handleSetCostLimit,
  "GET /operator/traces/newest": handleListNewestTraces,
  "POST /operator/mcp-connections": handleAddMcpConnection,
  "POST /operator/mcp-connections/refresh": handleRefreshMcpConnection,
  "GET /mcp/connect": handleMcpConnect,
  "POST /mcp/connect": handleMcpConnect,
  "GET /oauth/callback": handleOAuthCallback,
  "GET /oauth/client-metadata.json": handleClientMetadata,
  "GET /pages/open": handleOpenPage,
  "GET /pages/list": handleListPages,
  "POST /pages/last-values": handleLastPageValues,
  "POST /pages/source": handleCurrentPageSource,
  "POST /pages/ask": handleAskAboutPage,
  "POST /pages/share": handleSharePage,
  "POST /pages/update": handleUpdatePage,
  "GET /live/open": handleOpenLiveView,
  "POST /live/watch": handleWatchLiveView,
  "POST /live/stop": handleStopLiveView,
};

const isRouteKey = (key: string): key is EdgeRouteKey =>
  Object.hasOwn(handlers, key);

const handleRequest: ExportedHandlerFetchHandler<Env> = (request, env) => {
  const key = `${request.method} ${new URL(request.url).pathname}`;
  if (!isRouteKey(key)) {
    return new Response("Not Found", { status: 404 });
  }
  return runLogged(
    handlers[key](request, env).pipe(
      Effect.provide(Directory.layer(env.DIRECTORY)),
      Effect.provide(OperatorMetrics.layer(env.OPERATOR_METRICS)),
      Effect.catchCause((cause) =>
        Effect.as(
          Effect.logError("The Edge could not handle a request", cause),
          new Response(null, { status: 500 })
        )
      )
    )
  );
};

const renewChrome = (env: Env) =>
  keepChromeReady(env).pipe(
    Effect.catchTag("BrowserFailed", ({ detail }) =>
      Effect.logError("Chrome of the Owner Computer is not ready", detail)
    )
  );

const handleScheduled: ExportedHandlerScheduledHandler<Env> = (
  { scheduledTime },
  env
) =>
  runLogged(
    deleteRemovedOwners(env, DateTime.makeUnsafe(scheduledTime)).pipe(
      Effect.provide(Directory.layer(env.DIRECTORY)),
      Effect.ensuring(renewChrome(env))
    )
  );

export const edge = {
  fetch: handleRequest,
  scheduled: handleScheduled,
} satisfies ExportedHandler<Env>;
