# 0117: The Operator removes an invited friend, and code deletes all their data after 30 days

Status: accepted

Date: 2026-12-16

The rules come from [#560](https://github.com/kacperborowieckb/billy/issues/560), which the repository owner approved. The ticket is [#1001](https://github.com/kacperborowieckb/billy/issues/1001).

It is the record that [0089](0089-forget-contract-and-storage-manifest.md) asks for: Forget-me for the account. It completes [0116](0116-invited-friends-share-the-instance.md).

## Decision

- **Only the Operator removes and undoes**, with the control CLI and the Operator token. Billy's chat has no tool for it.
- **A removal names an invite, not an Owner.** Only an Owner who joined with an invite can be removed. The Operator's own Owner comes from a [claim link](../areas/invites.md#the-first-owner) or `owner add` and has no invite, so no command can remove it.
- **The removal ends the access at once and deletes nothing.** The Directory suspends the Owner, so the Edge refuses each message and each Device. The Personal Agent also gets its own stop mark, because its alarm does not read the Directory. With the mark it runs no Turn, fires no Schedule, and has only silent Channels. Code aborts the work that runs at that time.
- **The friend gets one fixed text**, and an undo sends none.
- **The undo period is 30 days.** Until the deletion starts, an undo gives the same data, sign-ins, and paired Devices back.
- **A cron trigger deletes, not the Personal Agent.** Each hour, the Worker looks in the Directory for removals past their date. It deletes the Devices, the MCP Hub, the Personal Agent with its Background Jobs, the Files in R2, and at the end the Directory rows.
- **Each step can run again.** A failed step stops the deletion of that Owner, and the next run starts again at the first step. The Directory rows go last, so an Owner with data left always has a row that the next run finds and that `invite list` shows.
- **The whole storage goes, not each manifest entry.** Code deletes the whole storage of both Durable Objects and the R2 prefix of the Owner. A test checks the result against the [storage manifest](../areas/storage-and-forget.md).
- **The invite row goes too.** It holds the label of the friend. After the deletion, the Operator has no record of them.

The current rules are in [Invites](../areas/invites.md#remove-a-friend).

## Limits

The deletion covers what Billy stores. The messages in the Telegram chat, the data at connected services, and the logs of Cloudflare, AI Gateway, and the model providers stay. Code deletes the stored sign-ins, but it does not revoke them at the service. The friend can remove Billy there.

Cloudflare keeps the past states of D1 and of SQLite Durable Objects for at most 30 days for a point-in-time recovery. Code cannot shorten that time.

## Rejected options

- **Only the Directory status.** It stops messages to Billy, but the alarm of the Personal Agent continues, so Reminders and Briefs arrive.
- **An immediate deletion.** A mistake of the Operator would destroy the memory of a friend.
- **An alarm in the Personal Agent that deletes itself.** It deletes the only record that the deletion must run, so a failure in a later store has no retry and the Operator does not see it.
- **`owner remove --owner <Owner Id>`.** One wrong id would remove the Operator.
- **Delete each manifest entry.** A missing entry would leave data behind. A deletion of the whole storage has no list to keep current.
- **Unpair the Devices at the removal.** An undo must give the same access back.

## Revisit if

- An Owner can delete their own account, or the hosted product has accounts in `apps/platform`.
- A law or a service needs a revoke of the sign-ins at the deletion.
- One hourly run cannot delete all due Owners in the time limit of a cron trigger.
