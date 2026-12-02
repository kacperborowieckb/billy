# 0050: Server Questions (MCP form elicitation)

Status: superseded by the [MCP Connections area doc](../../areas/mcp-connections.md)

Date: 2026-11-29

Issue [#341](https://github.com/kacperborowieckb/billy/issues/341). The repository owner chose a generic primitive in a design session on 2026-11-29, not a workaround for Google only. This record extends [0027](0027-actions-and-approval.md), [0036](0036-mcp-connections.md), and [0042](0042-confirmed-calls-and-failed-call-text.md). All rules of the named records stay in force.

Extended: [0081](0081-live-test-fixes-507.md) gives the header of a Server Question after an approved call the Owner Summary of that Approval, with no id.

## Facts that the decision uses

Read on 2026-11-29 from Google's elicitation guide, the Calendar MCP guide, and the MCP elicitation specification. No request to Google was made.

- Google's Calendar server asks the person in the middle of some calls: a delete of an event, an event with external guests, and some reads of shared data. A client that declares no elicitation capability gets JSON-RPC error -32021 `MissingRequiredClientCapability`.
- Google's guide targets MCP 2026-07-28. `tools/call` can return `resultType: "input_required"` with `inputRequests` (each an `elicitation/create` request in form mode) and an opaque `requestState`. The client sends the same call again with `inputResponses` and the byte-exact `requestState`. A `requestBinding` in the state ties the answer to the exact arguments. Google tells clients to store the state durably when the person answers later. Google states no server timeout.
- Google's form is one required enum field, `approval_choice`, with `enumNames` labels. A deny comes back as a complete result with `isError: true` and the reason `UserDeniedAction`.
- The client declares the capability per request in `_meta["io.modelcontextprotocol/clientCapabilities"]`.
- The specification requires the client to show which server asks, to give a clear decline, and to let the person review the answer before it is sent.
- `@modelcontextprotocol/client` 2.4.0 (under `agents` 0.33.0) negotiates the era with `server/discover` (`versionNegotiation: auto`). With `inputRequired: { autoFulfill: false }` and the call option `allowInputRequired: true`, the caller gets the `input_required` payload and sends the retry itself.
- A recorded call to the fake test server in its modern mode shows that the SDK negotiates `2026-07-28` and attaches the `_meta` envelope to each request. With no change, the envelope declares no capability (`clientCapabilities: {}`). Which era Google negotiates with Billy is not proven yet.

## Decision

### The MCP Hub

- Billy supports the 2026-07-28 `input_required` flow only. The Hub never waits for the Owner inside a call, and `mcpCallTimeoutMillis` stays.
- The client sets `inputRequired: { autoFulfill: false }` and registers no elicitation handler, so the `initialize` handshake of a 2025-era server declares no capability. On a connection that negotiated the modern era, each call adds `_meta["io.modelcontextprotocol/clientCapabilities"] = { elicitation: { form: {} } }`.
- The call outcome has a case `InputRequired` with the one form, the `requestState`, and the arguments as sent. The Hub contract has `retryTool`: the frozen sent call, the `requestState`, and one input response (`accept` with content, or `decline`).
- The retry takes the same Hub path as a call: the connection state checks and the Call Fingerprint check against the live tool (0036). A retry on a connection that is not in the modern era sends nothing and fails.
- The Hub gives the SDK the live tool definition with no `outputSchema`. The SDK then does not check `structuredContent` against the output schema, which it cannot do for an `input_required` result. Billy treats each result as Untrusted Content and does not use that check.
- The MCP call log names the outcome `input_required` and marks a retry. It holds no form text.
- On an API-key connection, code removes the key from the server message only. The `requestState`, the input key, the field, and the values go back to the server, so code never changes them, and the labels must stay as the distinctness check saw them. When one of them, or a label, holds the key, the question is unsupported and code sends nothing, so the key is never stored with the question.

### Supported forms

- Supported: exactly one input request, which is a form-mode `elicitation/create` whose schema has exactly one field. The field is a single-select enum (`enum` with optional `enumNames` of the same length, or `oneOf` with `const` and `title`) with 1 to 10 values, or a boolean. A `required` list can name only that field. Two labels must differ after code cleans them and cuts them at 120 characters (the text that the message lists), so the Owner can always tell the choices apart.
- Every other shape is unsupported: several requests, several fields, a text or number field, a multi-select, sampling, roots, URL mode, or a `requestState` with no request. The Hub sends nothing again, no Server Question is made, and the model gets a fixed reason.

### The Server Question

- A **Server Question** is a kind of Pending Approval (`kind = 'server_question'`). It keeps every rule of a Pending Approval: it starts as a draft and becomes `pending` only when the Delivery of its Turn is `Sent` or `Unconfirmed`; a text message never answers it; it has an expiry; the answer is an `ApprovalAnswered` Event; code runs the retry with no model call; then one reply Turn answers from the outcome.
- Its record (`server_question`) holds the catalog id, the tool, the service name, the form, the `requestState`, the sent arguments, and the round. Its frozen input is the call with the sent arguments, which include a Confirmation Argument that an Approve press set (0042). The retry sends those arguments, not the model's input.
- The choices are every value that the server offers, in its order. A boolean field shows Yes and No from code. Billy always adds its own Decline button. A choice sends `accept` with the value; Decline sends `decline`. The answer is stored in `server_answer`.
- The callback data of a button holds an index (`choose<n>`) or `decline`, and the id. It never holds server text. An `approve` or `reject` press never answers a Server Question, and a `choose` or `decline` press never answers an Approval.
- Expiry follows the rule of a Pending Approval: the default of 24 hours (`pendingApprovalExpiryMillis`). An expired Server Question sends nothing.
- A retry that gets a new `input_required` makes a new Server Question for the same call. Round 4 fails the call with a fixed reason.
- A Billy Approval whose run gets `input_required` ends in the new state `asked` ("Approved, the service asks a question").

### Where a Server Question starts

- In a model Turn: the tool result to the model is a code line, and the draft belongs to the Turn. After each model call, the Turn takes the new drafts of its calls and gives them the current Trust Level of the Turn. So the Delivery of the Turn sends them with their buttons, and the rules that refuse silence or a reaction while an Approval waits apply. A Restart, a failed model call, or a failed send deletes the draft.
- In the run after an Approve press or after an answer: no model call runs. The draft belongs to the reply Turn of the answer Event, and it keeps the Trust Level of the answered Pending Approval. The recovery before that reply Turn keeps the drafts that this run made (their tool call id is the id of the answered Pending Approval) and drops all others, as before.
- A call that both gates ask gets two taps: Billy's Approve, then the Server Question. A call that only the server asks gets one tap.
- A Side Session cannot ask, so it makes no Server Question. The model gets a fixed reason, and the Write-back names the service and the tool: `not done, needs the Owner's answer: <service> <tool>`.

### What the Owner and the model see

- The Owner's message has Billy's code line for the call (the summary template of 0036), then the server message: Markdown removed, cleaned as in [0049](0049-owner-summary-from-service-reads.md), cut at 600 characters, in quotes, and named by the service: `Google Calendar asks: "..."`. Button labels from the server are cleaned and cut at 32 characters. When two labels look the same after the cut, a label looks like Decline, or a label is cut, code numbers the buttons and lists each label (up to 120 characters) under the question. The service name is cut at 64 characters. Billy's line is at most 1,500 characters, else code shows the generic line, and the question part (the server message and the listed labels) is at most 2,000 UTF-16 code units, the measure of Telegram. When the question part is longer, for example with many emoji, the question is unsupported and code sends nothing. So each message, with its status line, fits one Telegram message. Unit tests build the largest message that fits and an emoji question that does not.
- The model gets only code text: `<service> asks the Owner to confirm <tool>`, the id, and the rule not to try the action again with another write tool after a deny. It never gets the server message or the labels.
- The model and the Owner's status line get a **choice number** that code writes: `choice <n> of <m>`, in the order of the server, or `decline`. They never get the value of the server, so a server cannot put an instruction in a value, also not a plain code word such as `IGNORE_PREVIOUS_INSTRUCTIONS`. The repository owner chose this on 2026-11-29 in the review of PR #344, in place of the value code that the issue names. Code checks the action, not the text, so a server value named `decline` is not a Decline.
- The Journal keeps the **value code** for audit: the value when it is a plain code (1 to 64 letters, digits, `_`, `.`, or `-`, for example `ALLOW_ONCE`), else the fixed text `a value that code does not show`. Decline has the value code `decline`. The Journal never goes to the model.
- The reply Turn after an answer gets the choice number and the outcome: `executed`, `failed` with the error text inside the Untrusted Content markers (0042), `unconfirmed`, or `asked`.
- The Owner's status line after an answer shows the choice number: `Answered choice 1 of 2, done`, or `Declined`.

### Billy's gate

- Billy's gate runs first and does not change (0027, 0036, 0039, 0040, 0042, 0046, 0049).
- Code never answers a Server Question from an Approve press, from Auto-review, from a rule, or from the model. Auto-review never reviews a Server Question, because no gate step makes one.

### The Journal

- `ApprovalPending` of a Server Question holds the catalog id, the tool, and the field name. `ApprovalAnswered` also holds the value code. Neither holds the server message or the labels.

## Why

The server decides per call whether it asks, so only a question that it sends can carry its own binding. Billy's own Approval cannot replace it, and an Approve press cannot answer it: the Owner must see the server's question to answer it. A kind of Pending Approval reuses the delivery, expiry, answer, and reply rules that already keep an Owner from getting a button that code cannot honor.

## Rest risk

- The server text and the labels come from the service. The quotes and the name show them as service text, and they cannot make them true.
- An "always" choice stores a grant at the server, outside Billy. Billy's gate still asks for marked calls.
- The value code can come from the server. Only a plain code reaches the Journal, and no value reaches the model.

## Known limits

- No request to Google was made. The real Google run belongs to [#317](https://github.com/kacperborowieckb/billy/issues/317), with the Operator Client and the approval of the repository owner. The era that Google negotiates with this SDK is not proven.
- Google's server-side expiry of `requestState` is not stated and is not tested. A late answer that the server refuses is a failed call with the error text of the service.
- The Trace keeps no copy of the form. The `server_question` column keeps it as Untrusted Content until the Pending Approval rows are deleted. A later Forget flow must delete it.
- A model Turn takes the Trust Level at the end of each model call for the new Server Questions of its own calls. A Server Question that the run after a press made keeps the Trust Level of the answered Pending Approval.
- A Turn that becomes `untrusted` after the call in the same model call marks its own question `untrusted` too.

## Rejected options

- **A profile mark "server confirms" that skips Billy's Approval.** The server decides per call and may not ask.
- **Answer the server question from the Approve press.** Code would answer a question that the Owner did not see.
- **Answer inside the open call.** The Owner can answer hours later.
- **The 2025-era in-stream `elicitation/create` flow.** It needs the call to stay open.

## Revisit if

- Google or another server needs a text field: add the Edge form page.
- A server's `requestState` expires before the Pending Approval in practice.
- The SDK changes its multi-round-trip API.
