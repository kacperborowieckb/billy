# 0151: A job gets the results of earlier jobs, and a result from the web keeps its sources

Status: accepted

Date: 2026-12-25

Issue [#1173](https://github.com/kacperborowieckb/billy/issues/1173), the proof of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160) on the real Instance. Each rule is chosen in this record. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Background Jobs](../areas/background-jobs.md#start).

It supersedes in part:

- [0108](0108-background-job.md) section 4: the start context also names the results of earlier jobs.
- [0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md) decision 4 and "Text that lost its source": a File that a job made does not always close the browser.

## Context

The Owner asked Billy to compare the things that he found. The first list came from a job that read the web, so its text was not in the chat history. The new job got only the words of the Owner, and its rule told it to look the things up again. The new search found another list. One thing was replaced by another one with a similar name and other numbers, and the message did not say so.

A job could not read the first list without a loss: code did not know the source of a File that a job made, so the read closed the browser and the search, and its links were not Found URLs.

## Decision

1. **The start names the earlier results.** Code gives a job that the Owner asked for the File id and the name of each result since the oldest of the earlier Owner messages, at most `jobEarlierOwnerMessages` of the newest. It gives no text. The job reads a File only when the goal is about it.
2. **The job works with exactly those things.** It keeps their links and looks up only the missing facts. It says when a thing is gone, and it puts no other thing in its place. With no earlier result, it looks again and says that the list can differ.
3. **An Update of a page gets the results that the job of the page read**, because its goal is the same ([0147](0147-a-page-from-research-keeps-its-result-and-update-is-a-job-with-the-same-goal.md) point 3 keeps the rest of the request). The page does not keep the other names, so a Forget of an unrelated result does not take the page.
4. **A result from the web keeps its sources.** `read_file` gives the Source Connections and the links of the job that made the File, when that job ended as done and read outside text only from the web: `mayHoldPrivateText` is false ([0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md)), and it got no `untrusted` File text and read no own account. The new job then has the reach of the first job and no more: the Owner's own Notes and a forward do not change this, as in one job. Then the search and the browser stay open, and its links are Found URLs. The text stays Untrusted Content.
5. **The job row keeps the links of the result after the end.** Code keeps only links that the job found and that stand in the result. A Forget of the job deletes them.

## Reasons

- A replaced thing with right-looking numbers is worse than no answer.
- A list of names is small, and an unread result cannot change the Trust Level of the job.
- The trust facts of the job stand in its row. This is the source that 0131 asks for in "Revisit if".

## Rejected options

- **Put the text of the results in the start.** One result from a mail then closes the web for each new job.
- **Let the chat read the File and write the goal.** The model then writes the text of a job, which [0108](0108-background-job.md) does not allow.
- **Trust each link in a result.** The text of a private job can hold a link from a mail.

## Known limits

- A job that ended before this rule has no kept links. A new job reads its result and finds the links again.
- A Forget of a named result also stops a running job that did not read it, because its start names the File.
- A File that a running job saved still closes the browser for that job.

## Rollback

Deploy the version before. It ignores the new field of the start context and the kept links.
