import { labEdgeRoutes } from "./lab-edge-routes.ts";

export const edgeRoutes = [
  {
    method: "POST",
    path: "/telegram/webhook",
    access: "Telegram secret token in X-Telegram-Bot-Api-Secret-Token",
    purpose:
      "Receives a Telegram update, finds the Owner through the Directory, and stores the Event in the Owner's Personal Agent before it answers 200. For the claim link or an invite link, it sends a fixed text, and the press of Let's go adds the Owner and starts the first Turn.",
  },
  {
    method: "POST",
    path: "/operator/owners",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Adds an Owner with a Telegram Channel Identity through the Directory. Registration stays closed.",
  },
  {
    method: "POST",
    path: "/operator/claim",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Makes the claim link of an Instance with no Owner and answers with the Telegram link and its expiry. The first person who opens it and taps Let's go becomes the first Owner. It works once for 7 days, and a new link replaces an unused one. The Directory stores only the hash of the code in the link. An Instance with an Owner answers 409.",
  },
  {
    method: "GET",
    path: "/operator/claim",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Reads the state of the claim: no_link, waiting, expired, claimed, or owned_without_claim (an Owner came another way). For a claimed Instance it gives the Owner Id and the state of the first message of Billy: waiting, sent, or failed with the failed Turn. It holds no code, no hash, and no text.",
  },
  {
    method: "POST",
    path: "/operator/invites",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Makes an invite for one friend (JSON body friendLabel and inviterName) and answers with its Telegram link, which works once for 7 days. The Directory stores only the hash of the code in the link. It adds no Owner.",
  },
  {
    method: "GET",
    path: "/operator/invites",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Lists the invites: the invite id, the label of the friend, the state (waiting, joined, removed, cancelled, or expired), the expiry, and the Owner Id of a friend who joined. For a removed friend it gives the deletion date and, after a failed deletion, the count of failed attempts, the step, and the time. It holds no code, no hash, and no text of an Owner.",
  },
  {
    method: "POST",
    path: "/operator/invites/cancel",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Cancels one invite that nobody used (JSON body inviteId). An invite that a friend used answers 409 and stays as it is.",
  },
  {
    method: "POST",
    path: "/operator/invites/remove",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Removes the friend who joined with one invite (JSON body inviteId). It suspends the Owner, stops the Personal Agent, closes the device sockets, sends the friend one fixed text, and sets the deletion of all data for 30 days later. An Owner with no invite, such as the Operator, cannot be removed. After a failure, the same request goes on with what is left.",
  },
  {
    method: "POST",
    path: "/operator/invites/undo-removal",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Undoes the removal of one friend (JSON body inviteId) until the deletion starts. The Owner is active again with the same data and Devices. It sends no text.",
  },
  {
    method: "POST",
    path: "/operator/pairing-codes",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Makes a one-time pairing code for one Owner (JSON body ownerId) that is valid for 10 minutes. The Directory stores only the hash of the code. The Operator CLI puts the code and the Instance URL in a pairing link and a QR code.",
  },
  {
    method: "POST",
    path: "/app/pair",
    access:
      "Public, with rate limits for each IP address and each code. The pairing code in the JSON body is the proof",
    purpose:
      "Pairs a Device: it uses the one-time pairing code, adds the Device and its Channel Identity app:<deviceId> to the Owner in the Directory, and answers with the Device id and a random 256-bit device secret. The Directory stores only the hash of the secret. A wrong, expired, or used code pairs nothing.",
  },
  {
    method: "GET",
    path: "/app/socket",
    access:
      "The Device id and the device secret as Authorization: Bearer <deviceId>.<secret>, with rate limits for each IP address and each Device",
    purpose:
      "Checks the device secret against its hash in the Directory and forwards the WebSocket upgrade to the hibernating socket of the Personal Agent of the Device's Owner. The Personal Agent answers with the Connected frame of the contract, takes SendText (with an optional replied-to id), read, and ReadDocument frames, and sends the frames of the Display transcript.",
  },
  {
    method: "POST",
    path: "/app/files",
    access:
      "The Device id and the device secret as Authorization: Bearer <deviceId>.<secret>, with rate limits for each IP address and each Device",
    purpose:
      "Takes one attachment of the app as multipart form data (the upload metadata of the contract with a client message id, and the bytes) and gives it to the Personal Agent of the Device's Owner as an Owner message with a File, as for Telegram. A resend of one client message id makes one File. The Edge keeps nothing.",
  },
  {
    method: "POST",
    path: "/app/owner-proof-token",
    access:
      "The Device id and the device secret as Authorization: Bearer <deviceId>.<secret>, with rate limits for each IP address and each Device",
    purpose:
      "Makes an Owner proof token for the Device: it is signed with OWNER_PROOF_TOKEN_KEY for the Device and the Owner proof page of the JSON body edgePath (/mcp/connect or /app/connect), and it is valid for 2 minutes. The app opens the page with the token in an auth session.",
  },
  {
    method: "GET",
    path: "/app/devices",
    access:
      "The Device id and the device secret as Authorization: Bearer <deviceId>.<secret>, with rate limits for each IP address and each Device",
    purpose:
      "Lists the Devices of the Owner of this Device: the Device id, the device name, the time of the pair, and which one is this Device. A Device never sees the Devices of another Owner.",
  },
  {
    method: "POST",
    path: "/app/devices/revoke",
    access:
      "The Device id and the device secret as Authorization: Bearer <deviceId>.<secret>, with rate limits for each IP address and each Device",
    purpose:
      "Revokes one Device of the same Owner (JSON body deviceId), also this Device for an unpair. The Directory deletes the Device and its Channel Identity, and the Personal Agent sends DeviceRevoked to each open socket of that Device and closes it. A Device of another Owner answers 404 and changes nothing.",
  },
  {
    method: "GET",
    path: "/app/your-devices",
    access:
      "An Owner proof: the Telegram login data from the login_url button that the show_devices tool asks for (signed with the bot token, fresh, and from the Channel Identity of an active Owner), or an Owner proof token of a Device of an active Owner for this page, never both",
    purpose:
      "Shows the Your devices page: the Devices of the Owner, each with a Revoke button. It changes nothing.",
  },
  {
    method: "POST",
    path: "/app/your-devices",
    access:
      "The same Owner proof, in the form that the page sends, with rate limits for each IP address and each Owner. One login or one token revokes at most one Device",
    purpose:
      "Revokes the Device of the form field revoke, only when it belongs to the Owner of the proof, and closes its open sockets. The Directory stores the hash of the used proof.",
  },
  {
    method: "GET",
    path: "/app/connect",
    access:
      "An Owner proof: the Telegram login data from the login_url button that the connect_phone tool asks for (signed with the bot token, fresh, and from the Channel Identity of an active Owner), or an Owner proof token of a Device of an active Owner for this page, never both",
    purpose:
      "Shows the Connect your phone page with a button that asks for a pairing code. It makes no code.",
  },
  {
    method: "POST",
    path: "/app/connect",
    access:
      "The same Owner proof, in the form that the page sends, with rate limits for each IP address and each Owner. One login or one token gives at most one code",
    purpose:
      "Makes a one-time pairing code for the Owner of the login, valid for 10 minutes, and answers with a page that shows the pairing link as a QR code and as an Open in Billy link. The Directory stores only the hashes of the code and of the used login.",
  },
  {
    method: "GET",
    path: "/operator/devices",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Lists the Devices of one Owner (query ownerId): the Device id, the device name, and the time of the pair. It holds no secret and no hash.",
  },
  {
    method: "POST",
    path: "/operator/devices/revoke",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Revokes one Device of one Owner (JSON body ownerId and deviceId). The Directory deletes the Device and its Channel Identity, and the Personal Agent closes the open sockets of that Device.",
  },
  {
    method: "GET",
    path: "/operator/failures",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Reads the TurnFailed Journal Entries of one Owner (query ownerId, and since as an ISO 8601 time), newest first. Each has the Event id, the Turn kind, the failure kind, the HTTP status, the model id, a reason that code wrote, and the Trace ids. It holds no text of the Owner and no error text of a service.",
  },
  {
    method: "GET",
    path: "/operator/query-misses",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Reads the query misses of one Owner (query ownerId). It gives the count for each miss kind and for each Tracker id. Each count has the first and the last time recorded. A miss with no Tracker counts under a null Tracker id. A deleted or forgotten Tracker also gives a null Tracker id. It holds no text of the Owner.",
  },
  {
    method: "GET",
    path: "/operator/owners",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Lists the Owners of the Instance, oldest first: the Owner Id and the status (active or suspended). It holds no Channel Identity and no text of an Owner.",
  },
  {
    method: "GET",
    path: "/operator/goals-report",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Reads the goals report of one Owner (query ownerId, and release as an ISO 8601 time). It gives the requests of the Owner for the 2 weeks before and the 4 weeks after the release, the labels of the goal messages, the Goal Help in Briefs, the used share of the help that Billy starts alone, the Proactive Messages a day, and the cost of the work that Billy starts. It holds counts, costs, and times, and no text of the Owner.",
  },
  {
    method: "GET",
    path: "/operator/wake-reasons",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Reads why each wake of one Owner worked or stayed silent on one day (query ownerId, and day as YYYY-MM-DD in the time zone of the Owner). It gives the time and the Event id of each wake, the kind and the id of each subject (goal plan, Schedule, Trigger, or chat message), and one reason from a closed list. It holds no text of the Owner.",
  },
  {
    method: "GET",
    path: "/operator/running-version",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Answers with the Git commit that the running Worker was deployed from (commit), from the var DEPLOYED_COMMIT that the deploy command sets. A deploy without the var answers with a null commit. It reads no data of an Owner.",
  },
  {
    method: "POST",
    path: "/operator/telegram-webhook/set",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Points the webhook of the Telegram bot of this Instance to this Instance, for ./billy setup. It answers with set and the username of the bot. When the webhook points to a different address, it changes nothing and answers with other-address and that host, unless the JSON body has replaceOtherAddress true. When Telegram does not answer or refuses, it answers 502. It reads no data of an Owner.",
  },
  {
    method: "POST",
    path: "/operator/telegram-webhook/remove",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Removes the webhook of the Telegram bot of this Instance, before ./billy delete removes the Worker that holds the bot token. It answers with removed, not-set, or other-address: a webhook that points to a different address stays, because a different Instance can use the bot now. When Telegram does not answer, it answers 502. It reads no data of an Owner.",
  },
  {
    method: "POST",
    path: "/operator/chrome/prepare",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Makes sure that this Instance has a fresh snapshot of a machine with Chrome, for ./billy setup. It answers with ready after the snapshot exists, which takes about 70 seconds when it must be made, or with not-used when BROWSER_ENGINE is browser-run. When the snapshot cannot be made, it answers 502 with the reason. The hourly cron does the same. It reads no data of an Owner.",
  },
  {
    method: "GET",
    path: "/operator/deliveries",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Reads the Delivery of one Owner message (query ownerId and message, a Channel message id) from the Journal of its Turn. It answers pending while the Turn runs. After that it gives the outcome (replied, reacted, silent, or none) and the Channel message ids of the replies that the Turn sent. It holds no text of the Owner and no text of a reply.",
  },
  {
    method: "GET",
    path: "/operator/traces",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Reads one Turn Trace of one Owner as a Trace skeleton (query ownerId and trace). It gives the Turn kind, the result, the model id, the failure kind, and each step with its tool calls. For a Job Turn it also gives the job id, what started the job, and the ids of its parent. Each value is a stored id, a name that the Turn offered, a name of a reviewed profile, or a fixed code. It also lists the MCP calls of the Journal with their call class. It holds no text of the Owner, no input value, no result, and no text of a service.",
  },
  ...labEdgeRoutes,
  {
    method: "GET",
    path: "/operator/cost-limits",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Reads the Owner Cost Limit of one Owner (query ownerId). For the daily and the monthly window it gives the effective limit in USD or unlimited, its source (default or operator), the cost spent in the window, the start of the window, and the reset time. It holds no text of the Owner.",
  },
  {
    method: "POST",
    path: "/operator/cost-limits",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Sets the limit of one window for one Owner (JSON body ownerId, window, and limit as a USD number of 0 or more, unlimited, or null for the Behavior Config default) and answers with the same data as the read route. Only the Operator can change a limit.",
  },
  {
    method: "GET",
    path: "/operator/traces/newest",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Lists the newest Turn Traces of one Owner as Trace skeletons, oldest first (query ownerId, and since as an ISO 8601 time, last as a count, or both; at most 50). It gives each Trace what the route for one Trace gives, and the flag truncated when more Traces match since than it shows (only when last is absent). It holds no text of the Owner, no input value, no result, and no text of a service.",
  },
  {
    method: "POST",
    path: "/operator/mcp-connections",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Adds an MCP Connection with no sign-in for an Owner from the MCP Catalog through the Owner's MCP Hub. It serves the test-only catalog entry; a server that needs OAuth is connected from the chat.",
  },
  {
    method: "POST",
    path: "/operator/mcp-connections/refresh",
    access: "Operator token as Authorization: Bearer",
    purpose:
      "Asks the Owner's MCP Hub to fetch the tool list of a connected MCP server again and to send the new tool catalog copy to the Personal Agent. The answer also holds the sanitized last error of the MCP Connection (phase, reason, HTTP status, time) and, after a good fetch, each tool definition of the copy with its fingerprint, so the Operator can review the definitions and pin them in the MCP Catalog.",
  },
  {
    method: "GET",
    path: "/mcp/connect",
    access:
      "An Owner proof: the Telegram login data from a login_url button (signed with the bot token, fresh, and from the Owner's Channel Identity), or an Owner proof token of a Device of the Owner for this page, never both",
    purpose:
      "Shows the consent page for connecting an MCP server. It starts nothing.",
  },
  {
    method: "POST",
    path: "/mcp/connect",
    access:
      "The same Owner proof, in the form that the consent page sends. The MCP Hub uses up a login or a token at its first start",
    purpose:
      "Asks the Owner's MCP Hub to start OAuth with PKCE and answers with a page that goes on to the authorization server. For an entry that signs in with an API key, it gives the key from the form to the hub, which seals it and connects.",
  },
  {
    method: "GET",
    path: "/oauth/callback",
    access:
      "The state that the authorization server returns: the routing id of the Owner's MCP Hub and a single-use nonce",
    purpose:
      "Finds the MCP Hub from the routing id and asks it to check the nonce and the issuer, exchange the code, and finish the MCP Connection. A replay of a good callback shows the same result.",
  },
  {
    method: "GET",
    path: "/oauth/client-metadata.json",
    access: "Public",
    purpose:
      "Serves the OAuth Client ID Metadata Document of the agent. It exists on HTTPS only.",
  },
  {
    method: "GET",
    path: "/pages/open",
    access: "Public. It holds no data of an Owner",
    purpose:
      "Serves the shell of a live Billy Page for the Telegram Mini App, the same for each page and each person. The shell takes the login data that Telegram gives it and asks the routes below for the page. Its policy lets it reach only this Instance, and only Telegram can put it in a frame.",
  },
  {
    method: "GET",
    path: "/pages/list",
    access:
      "The secret of a paired Device of an active Owner as Authorization: Bearer <deviceId>.<secret>, with a rate limit for each IP address",
    purpose:
      "Lists the Billy Pages of that Owner for the app, the last used first: the page id, the name, and the time of the last use. The web has no list, so the login data of Telegram gets no answer here.",
  },
  {
    method: "POST",
    path: "/pages/last-values",
    access:
      "The login data of the Telegram Mini App as Authorization: tma <data> (signed with the bot token, fresh, and from the Channel Identity of an active Owner), or the secret of a paired Device of an active Owner as Authorization: Bearer <deviceId>.<secret>, with a rate limit for each IP address",
    purpose:
      "Opens one Billy Page of that Owner (JSON body pageId): the name, the layout, and the last value of each source with its time. It reads no source and calls no model. A page of another Owner answers 404.",
  },
  {
    method: "POST",
    path: "/pages/source",
    access: "The same proof as for /pages/last-values",
    purpose:
      "Reads one source of an open Billy Page now (JSON body pageId, version, and source), keeps the value, and answers with it. A source that cannot be read answers with its last value and the reason in plain words. It calls no model.",
  },
  {
    method: "POST",
    path: "/pages/share",
    access: "The same proof as for /pages/last-values, with its own rate limit",
    purpose:
      "Makes a dated copy of an open Billy Page (JSON body pageId, version, form, and the time and the problem of each source that the page shows). The copy is a File of Billy. With the login data of Telegram it goes into the Telegram chat of that Owner; with the secret of a Device the answer holds it for the share sheet. It answers with the reason in plain words when the shown values are not the last ones. It calls no model.",
  },
  {
    method: "POST",
    path: "/pages/ask",
    access:
      "The login data of the Telegram Mini App as for /pages/last-values, with its own rate limit",
    purpose:
      "Sends a message about one Billy Page of that Owner (JSON body pageId) into the Telegram chat, so that the next message there has the page as its context. The app asks in its own chat, so the secret of a Device gets no answer here. It calls no model.",
  },
  {
    method: "POST",
    path: "/pages/update",
    access: "The same proof and the same rate limit as for /pages/last-values",
    purpose:
      "Starts one Background Job that does the research of one Billy Page of that Owner again (JSON body pageId), and answers with the state of the Update. While that job runs, a second request starts no job. A page with no research answers 404.",
  },
  {
    method: "GET",
    path: "/live/open",
    access: "Public. It holds no data of an Owner",
    purpose:
      "Serves the shell of the live view of a Browser Task for the Telegram Mini App, the same for each job and each person. The shell takes the login data that Telegram gives it and asks the routes below. Its policy lets it reach only this Instance, and only Telegram can put it in a frame.",
  },
  {
    method: "POST",
    path: "/live/watch",
    access:
      "The login data of the Telegram Mini App as Authorization: tma <data> (signed with the bot token, fresh, and from the Channel Identity of an active Owner), with a rate limit for each IP address, or the watch pass of the last answer as Authorization: live <pass> (signed with the bot token for one person and one job, and valid for 10 minutes), or the secret of a paired Device of an active Owner as Authorization: Bearer <deviceId>.<secret>. A proof that is not valid counts for the rate limit of its IP address. Each request looks up the Owner again, before and after the wait",
    purpose:
      "Gives the live view of one Background Job of that Owner (JSON body jobId and seenPictureId): the next picture of the open browser and the line about the step, or what the job does when no browser is open, or that the job ended. It waits at most 2 seconds for a new picture. It keeps no picture, starts no machine, and calls no model. An unknown job and a job of another Owner answer the same 404.",
  },
  {
    method: "POST",
    path: "/live/stop",
    access: "The same proof as for /live/watch, always with a rate limit",
    purpose:
      "Stops one Background Job of that Owner (JSON body jobId) as the Stop button in the chat does, and answers with the words to show. They say it when the send of a form already started and Stop cannot take it back.",
  },
] as const;

export type EdgeRoute = (typeof edgeRoutes)[number];

type KeyOf<Route extends EdgeRoute> = Route extends EdgeRoute
  ? `${Route["method"]} ${Route["path"]}`
  : never;

export type EdgeRouteKey = KeyOf<EdgeRoute>;
