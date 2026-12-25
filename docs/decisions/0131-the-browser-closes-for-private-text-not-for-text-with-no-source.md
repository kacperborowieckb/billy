# 0131: The browser closes for text that can be private, not for each text with no source

Status: accepted

Partly superseded: [0151](0151-a-job-gets-the-results-of-earlier-jobs-and-a-web-result-keeps-its-sources.md): decision 4 and "Text that lost its source": the File of an ended job that read outside text only from the web.

Date: 2026-12-23

Issue [#1086](https://github.com/kacperborowieckb/billy/issues/1086). The repository owner decided the rule. A rule that the owner did not decide has the mark "chosen in this record". Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Browser](../areas/browser.md#the-browser-task) and [Background Jobs](../areas/background-jobs.md#trust).

It supersedes in part, for `run_browser_task` only:

- [0129](0129-the-browser-task-and-its-step-classes.md) decision 3: the goal does not follow the source rule of a Web Search query.
- [0125](0125-own-accounts-together-and-the-web-after-private-text.md), "Text with no source opens nothing": such text alone does not close the browser. For a Web Search, a Page read, and an MCP call, that rule stays.

## Context

The Owner asked in their own words for a look-up on a site. Code refused the browser, because the job listed an `untrusted` Routine, and that text names no source. The gate read "no known source" as "read a private account". A forwarded message or a File gave the same refusal. The Owner then had to ask again, and got the same answer.

## Decision

1. **Text with no source does not close the browser.** An `untrusted` Routine label, an `untrusted` chat, a forwarded message, a File of the Owner, an open Pending Approval, and earlier Owner messages do not refuse a look-up.
2. **Two checks decide after such text.** The goal is an exact part of the Owner words, and each URL is a Found URL. Text of a stranger can add no word to the goal, and a URL in a forward or a File is not a Found URL. These checks do not change.
3. **Private text still closes the browser.** After a read of an own account or of another private Connection, the call is refused for the rest of the job.
4. **Code keeps one fact for it: the run may hold private text** (`mayHoldPrivateText`). Only named results keep it false: a Web Search, a Page read, a Browser Task, a File that the Owner sent or forwarded, a Script that read none of the stored `untrusted` rows, and a read of [Work Log](../areas/work-log.md#trust) entries that all have the fact false. Each other result with Untrusted Content makes it true. A start that does not state the fact counts as true. A Background Job keeps it in the column `may_hold_private_text`. Chosen in this record.
5. **The job corrects a refused call.** After a refusal for the goal or for a URL, the reason tells the model how to correct the call, and the job goes on in the same step.

## Text that lost its source

A stored text can come from a private Connection, and its row does not say so. An empty source list was a refusal by accident for these reads. Now the fact of point 4 refuses them:

- an `untrusted` Note, from a search, from a link, or as an Open Loop
- a File that a job made
- a Script result over `untrusted` Notes, File text, or Trackers
- an MCP call that does not name its Connection
- a read of a Connection in a run that also got File text, which hides the source list.

## Reasons

- The Owner asked for the action in their own words. The two checks already stop a stranger from choosing the goal or the site.
- A list of safe results is safer than a list of private results: a new tool closes the browser until a person decides.

## Rejected options

- **Only leave the Routine label out of the job.** A forward or a File gives the same refusal. The label is also left out, but the rule does not need it.
- **Find the source of each stored Note and File.** It needs a source on each row, and old rows have none. It can come later, and then fewer look-ups are refused.
- **Allow the browser after each text with no source.** A Note or a job File can hold the text of a mail.

## Known limits

- A look-up after a read of an `untrusted` Note is refused, also when the Note came from a forward. The system text tells the job to look up first.
- A job that saved a File with outside text and then read it cannot browse in the rest of that job.
- With the exact words of the Owner as goal, outside text can still choose which part of these words, and which Found URL, goes to the browser.
- A job that ran during the deploy counts as true, so its browser closes after outside text.

## Revisit if

- A real look-up is refused after a read of a Note or a File that holds no private text. Then store the source on each row.
- Billy gets logins or actions in the browser.

## Rollback

Deploy the version before. It ignores the column `may_hold_private_text`.
