# 0045: The Operator sees the kind of a failed Turn

Status: superseded by the [Conversation and Turns area doc](../../areas/conversation-and-turns.md)

Date: 2026-11-28

## Decision

The Operator sees the kind of a failure, never the text of the Owner ([#285](https://github.com/kacperborowieckb/billy/issues/285)).

- **Failure kind.** Code gives each failed Turn one failure kind from a closed list, with the Turn kind, the HTTP status when there is one, and the model id. The `TurnFailed` Journal Entry keeps them. The full reason stays in the Journal and can quote a service.
- **Log line.** Each `TurnFailed` Entry writes one `Failed Turn` log line with the Owner Id, the Event id, the Turn kind, the failure kind, the HTTP status, and the model id.
- **Metric.** The data point of the failure has the failure kind in `blob7`. It is a Turn data point, or the reminder data point for a Reminder.
- **Command.** `pnpm control failures` reads an Operator route behind `OPERATOR_TOKEN`. The route gives a reason that code writes for the failure kind, the Event id, and the Trace ids. It never gives the stored reason, also for an Entry with no failure kind.
- **Owner message.** The fixed failure sentence of a reply, or the failure message of a Scheduled Task, plus a sentence that code writes for the kinds `model_timeout` and `step_limit`.
- **Order.** Code writes the log line and the metric before the Journal Entry. A reset can repeat them and does not lose them.
- **Trace skeleton (#346).** `pnpm control trace` reads one Trace through the Operator route `GET /operator/traces`. It shows what the Turn did. It gives the Turn kind, the result, the model id, the outcome kind, the failure kind, and each step with its tool calls. Each value is one of these:
  - a tool name that the Turn offered (from the stored tool definitions of its Trace);
  - a catalog id or an MCP tool that the reviewed profile lists;
  - an argument name of a stored tool copy whose definition is the one that the Operator reviewed (its pin or its last draft);
  - a fixed code: an MCP status, `failed`, or a failure code;
  - a failure code comes from a closed list. Code matches the list against its own failure texts. Any other text gives `other`.

  A tool copy comes from the server, so its other names are not trusted. The skeleton also lists the `McpToolCalled` Journal Entries of the Event. Each Entry has the Risk Class and the status from the time of the call.

  Any other name shows as `unknown`. The route never gives the Owner's text, an input value, a result, or a text of a service. A name that the model chose can hold Owner text, so code checks each name against a trusted set. A failure text can quote a value without quotes, so the route gives no failure text at all. The first real Google Calendar run on 2026-11-29 had four `step_limit` Turns. Their failure kind did not show why the model looped.

- **A failed input (#352).** For an input that does not decode, the skeleton names the field and the problem, `missing` or `invalid`. A problem inside a field, for example a missing key in `arguments`, makes that field `invalid`. It names a field only when the input schema of that tool, as the Turn offered it, has it, else `unknown`. The AI SDK error text holds the input, so the skeleton shows no other part of it.
- **Not built.** A full Trace viewer and a dashboard.

## Why

On 2026-11-28 a reply failed in a real chat, and nobody could read the cause: the log had no line, and no command read the Journal of a deployed Instance. An error text of a model service or of Telegram can repeat what the Owner wrote, so only values that code sets leave the Personal Agent.

## Revisit if

- A failure kind with its HTTP status does not name the cause of a real failed Turn. Then add a narrower kind.
- An Instance has Owners who are not the Operator (`apps/platform`). Then check who can run the command.
