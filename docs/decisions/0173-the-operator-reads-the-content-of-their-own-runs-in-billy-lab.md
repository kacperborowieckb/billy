# 0173: The Operator can read the content of their own runs in Billy Lab

Status: accepted

Date: 2026-12-29

Partly superseded: [0175](0175-a-try-runs-no-tool.md): the Lab writes a Moment that the Operator keeps to disk (rule 6). [0179](0179-feedback-shares-its-runs-with-the-operator.md): the Operator can open the runs that are attached to a Feedback, also of an Owner who joined with an Invite (rule 2).

Issue [#1335](https://github.com/kacperborowieckb/billy/issues/1335), of spec [#1333](https://github.com/kacperborowieckb/billy/issues/1333). The repository owner agreed on the spec. The mark **(chosen in this record)** shows a rule that the spec does not say. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Conversation and Turns](../areas/conversation-and-turns.md#billy-lab).

Before this record, no Operator route gave text of the Owner, an input value, or a result. The reports and the Trace skeleton keep that rule.

## Decision

1. **Two Operator routes give the content of runs, and they only read**: the list of the newest runs, and one open run.
2. **They work only for an Owner who did not join with an Invite.** For an Owner with an Invite, the answer is a refusal with no content. The check is in the Edge, before the Personal Agent is called.
3. **The content is masked again when it is read.** Secrets and Contact Details become a mark, also in a Trace from before the detail was stored.
4. **A gap shows as a gap.** A part that is missing, changed, removed by a Forget, or not kept has a mark. The Lab never fills it with the current text, and shows no text that does not have the hash of the sent one, except a part whose only difference is a removal mark.
5. **The page is served from the machine of the Operator.** The control command holds the token and asks the Worker. The page gets no token. The command listens only on the local address and answers only its own page: it refuses a foreign host name, a foreign origin, and a request with no header of the page.
6. **The Lab writes no content of a run to disk.**
7. **A wake that left no Trace is a run too** (chosen in this record). It comes from the Wake reasons, so silent work is in the same list as a reply.
8. **The gate decision is read from the Trace** (chosen in this record). The Trace keeps the call class, the result code, and the review, and not the decision itself. The Lab derives the decision from them.

## Reasons

- The Operator needs the exact request to improve Billy, and the content is their own.
- The Invite rule keeps the chats of friends private.

## Rejected options

- **Langfuse, LangSmith, or Braintrust.** They show and rerun a model call, but not the Map, the gate, or the on-demand tools. They put private chats into a store that Forget does not reach.
- **The logs of AI Gateway.** They show single calls and no run, and Forget does not reach them.
- **A page on the deployed Worker.** It puts private content on a public address.
- **Content in the reports of the Operator.** `pnpm control trace` stays safe to paste into an issue only while it holds no text.

## Known limits

- The requests of silent work are not kept yet, so they have a mark ([#1337](https://github.com/kacperborowieckb/billy/issues/1337)).
- A Trace from before 2026-12-11 sent the thinking of earlier Turns. The Lab leaves it out and says so.
- The Trace of an old run is deleted after the retention period, so the Lab does not show the run.

## Review when

- An Instance has an Operator who is not its Owner.
- A friend joins with no Invite.

## Rollback

Remove the two routes from `lab-edge-routes.ts` and the command `lab`. Nothing is stored for them.
