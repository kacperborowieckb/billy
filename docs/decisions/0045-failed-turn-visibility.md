# 0045: The Operator sees the kind of a failed Turn

Status: accepted

Date: 2026-11-28

## Decision

The Operator sees the kind of a failure, never the text of the Owner ([#285](https://github.com/kacperborowieckb/billy/issues/285)).

- **Failure kind.** Code gives each failed Turn one failure kind from a closed list, with the Turn kind, the HTTP status when there is one, and the model id. The `TurnFailed` Journal Entry keeps them. The full reason stays in the Journal and can quote a service.
- **Log line.** Each `TurnFailed` Entry writes one `Failed Turn` log line with the Owner Id, the Event id, the Turn kind, the failure kind, the HTTP status, and the model id.
- **Metric.** The data point of the failure has the failure kind in `blob7`. It is a Turn data point, or the reminder data point for a Reminder.
- **Command.** `pnpm control failures` reads an Operator route behind `OPERATOR_TOKEN`. The route gives a reason that code writes for the failure kind, the Event id, and the Trace ids. It never gives the stored reason, also for an Entry with no failure kind.
- **Owner message.** The fixed failure sentence of a reply, or the failure message of a Scheduled Task, plus a sentence that code writes for the kinds `model_timeout` and `step_limit`.
- **Order.** Code writes the log line and the metric before the Journal Entry. A reset can repeat them and does not lose them.
- **Not built.** A Trace viewer and a dashboard.

## Why

On 2026-11-28 a reply failed in a real chat, and nobody could read the cause: the log had no line, and no command read the Journal of a deployed Instance. An error text of a model service or of Telegram can repeat what the Owner wrote, so only values that code sets leave the Personal Agent.

## Revisit if

- A failure kind with its HTTP status does not name the cause of a real failed Turn. Then add a narrower kind.
- An Instance has Owners who are not the Operator (`apps/platform`). Then check who can run the command.
