# 0144: A Billy Page reads a connected service with a frozen read that moves with the day

Status: accepted

Date: 2026-12-24

Issue [#1168](https://github.com/kacperborowieckb/billy/issues/1168), part 5 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner decided on 2026-12-24 that a page can show connected services next to the records, with dates that move with the open, and that one failed source does not stop the others. A rule with the mark "chosen in this record" comes from the work on #1168. Terms follow [CONTEXT.md](../../CONTEXT.md).

## Decision

1. **A new Page Source kind `service` holds one frozen read of a connected service.** The version keeps the Connection, the tool, the arguments, and the Call Fingerprint of the tool. It is the frozen read of a Trigger ([0109](0109-trigger.md)), with one shared piece of code that runs it.
2. **Only dates in the arguments can move** (chosen in this record). A text argument can hold a relative date in double braces: `today`, `week` (its Monday), or `month` (its first day), a shift in days, weeks, or months, and a form (a date, the local midnight as an instant, or seconds). Code writes them for the day of the read in the Owner's time zone, which starts at 04:00 ([one day for all sources](../areas/billy-pages.md#page-sources)). Code refuses a date in braces that it does not know. All else is fixed, so the Owner and the gate know what each open reads.
3. **A service source has its own Script** (chosen in this record). The Script gets the result as `api.readResult`, and its values are what the page keeps and shows. It reads no records, and it has no Intents and no `api.call`.
4. **The first read is a call of Billy.** When Billy makes the page, code sends the read through the Call Runner as `call_mcp_tool`. So the gate decides it as Billy's own read, and the Turn becomes `untrusted` with that own account. A read that needs a tap does not run, and the page is not stored.
5. **An open sends the frozen read with no gate decision, no model, and no message to the Owner.** Code checks the state of the Connection, the arguments, the class (`Read` only), and the Call Fingerprint again before each read.
6. **An open uses the account that is connected now** (chosen in this record). A Trigger pauses when the sign-in changes, because it sends messages with no Owner present. A page shows its values only to the Owner who opens it.
7. **Values of a service are `untrusted`.** When a later Turn reads such a page, the page opens no write to the service, and it closes the web as a private read does.
8. **Each failure has a reason in plain words** and leaves the last value with its true time: no answer in time, an error, a needed sign-in, a missing permission, a lost Connection, a changed tool, and a result that is too large.
9. **Reminders are a new Snapshot source of a Script** (chosen in this record), so that a page about the week can show them next to the calendar. A repeating Reminder has one row for each time in the next 62 days.

## Reasons

- A page about "my week" with fixed dates shows an old week. A read that a model writes again at each open costs money and can change what it reads.
- The result of a service is large and has a shape of its own. The Script keeps only what the page shows, so the store holds little private text.
- One read function for the Trigger and the page means that both have the same checks before a call.

## Rejected options

- **A Script that writes the arguments at each open.** Then code cannot show or check what the page reads.
- **`api.call` in a page Script.** An open has no Turn, so no gate can decide a call.
- **A layout that uses the raw result.** The page would keep all of the service text, and the layout cannot filter or count.

## Known limits

- The Call Fingerprint includes the description of the tool. A service that changes only the words also stops the source until Billy makes the page again.
- A value of a service has no record ids, so a Forget of a record does not find it. The value is the data of the service. The next open reads it again, and the value goes with its version.
- A Reminder that was sent is not in the Snapshot.
- A relative date is always text. A tool that wants a number for a time cannot get a relative one.
- Only the service sources of a page name its own accounts. When Billy reads a service itself and writes its words into the layout, the version is `untrusted`, but a later read of the page names no account.

## Revisit if

- Pages stop often because a service changes only the words of a tool.
- Owners need a time of the day, or a period that starts on another weekday.
