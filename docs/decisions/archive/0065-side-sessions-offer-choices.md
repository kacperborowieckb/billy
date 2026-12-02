# 0065: Scheduled and proactive runs offer Choices with make_proposal

Status: superseded by [0083](../0083-proposals-and-choices.md)

Date: 2026-11-30

Issue [#402](https://github.com/kacperborowieckb/billy/issues/402), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0015](../0015-scheduled-task-turn.md), [0020](../0020-follow-ups-set-by-the-agent.md), [0052](0052-proposals.md), [0056](0056-outcomes-of-proactive-proposals.md), [0058](0058-choice-proposals.md), [0061](0061-auto-review-of-choices.md), [0062](0062-local-changes-as-actions.md), and [0064](0064-service-calls-as-actions.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0056](0056-outcomes-of-proactive-proposals.md), "Who can propose": a Side Session proposes with one mechanism, the MCP write. It now has two: the MCP write and `make_proposal`.
- [0056](0056-outcomes-of-proactive-proposals.md), "Outcome": "Approve is `acted`, and Reject is `replied`." For a Proposal with Choices, a tap on a Choice with actions is `acted`. A tap on a Choice with no action and a tap on Reject are `replied`. The result of the actions does not change it.
- [0056](0056-outcomes-of-proactive-proposals.md), "No new Outcome": "A Pending Approval that the approved call or its reply Turn makes is not a Proposal." The reply Turn can make a Proposal with `make_proposal`. That Proposal belongs to no Proactive Message, so a tap on it records no Outcome.
- [0052](0052-proposals.md), "Other calls do not change": a local change in a Side Session can only run or be denied. It can now also be offered. A direct call keeps its rules.
- [0058](0058-choice-proposals.md), "The tool": `make_proposal` is in an Owner message Turn and in the reply Turn after an answer. It is now also in a Scheduled Task Turn and a Proactive Turn.
- [0062](0062-local-changes-as-actions.md), "Context of a tap": code resolves each action with the tool of the drafting Turn. In a Side Session, code resolves it with the tool of a tap.
- [0015](../0015-scheduled-task-turn.md), "Tools": the Turn also gets `list_open_loops` and `make_proposal`.
- [0020](../0020-follow-ups-set-by-the-agent.md), "Who set it" and "Deviation from the ticket wording": in a proactive Turn every `set_schedule` call is a follow-up, and code refuses a Schedule of the Owner there. These rules now cover only a direct call. An offered call follows the rules of a tap.

## Decision

- **Who can offer.** `make_proposal` is also in a Scheduled Task Turn and in a Proactive Turn (the Brief and a Follow-up). Compaction and the reviewer get no tool.
- **Action tools.** A Side Session has the action tools of an Owner message Turn, also `call_mcp_tool` with the rules of [0064](0064-service-calls-as-actions.md), and also a tool that the run cannot call directly, such as a close of an Open Loop in a Scheduled Task Turn. Code takes them from the tool set of a tap: the main Conversation tools with no Owner message Burst. So the draft and the tap resolve one action in the same way, and a new Note is refused at the draft because it has no Owner message as its source.
- **Server Question.** A direct call of a Side Session still makes none. A tap of a service action can make one, because the Owner is present at the tap ([0064](0064-service-calls-as-actions.md)).
- **Offered Schedule.** `set_schedule` as an action follows the rules of a tap, not the rules of the run. A call with Open Loops and no `ownerAskedForSchedule` is a follow-up that the agent set, and its line says so. Each other offered Schedule is a Schedule of the Owner, because the Owner sets it with the tap. A direct call in a Proactive Turn always sets a follow-up.
- **Open Loops.** A Scheduled Task Turn can list Open Loops, so that it can offer to close the stale ones.
- **Nothing runs before a tap.** This is true at each Trust Level. An `untrusted` Proposal gets the reviews of 0061.
- **Limit.** `maxProposalsPerRun` counts the Proposals of both mechanisms in one run.
- **Delivery.** The draft path, the expiry, the Write-back, Quiet Hours, the Budget, an unconfirmed send, and a failed send do not change.

## Why

The Brief and a Scheduled Task find old Open Loops and could only name them. The Owner is not present, so a tap is the one safe way to change the data. A run that cannot call a tool can still offer it, because the Owner decides. One tool set for the draft and the tap keeps the line that the Owner sees true.

## Rejected options

- **Resolve actions with the tools of the run.** A Proactive Turn sets only follow-ups with `set_schedule`, so the draft would refuse or describe a call that the tap runs in another way.
- **Keep each offered Schedule of a Proactive Turn a follow-up.** The Brief could then not offer a Reminder, which the run cannot set itself.
- **Give a Scheduled Task Turn the local change tools.** A scheduled run would change data while the Owner is away.
- **Remove `capture_note` from the actions of a Side Session.** It needs a second list of action tools. The refusal gives the reason.

## Known limits

- The model can set `ownerAskedForSchedule` in an offered call of a run in which the Owner asked for nothing. After the tap, that Schedule also runs in Quiet Hours and does not count against the send Budget. Its line does not say follow-up.
- The schema of `make_proposal` adds input tokens to each Side Session, which count against the daily token Budgets.
- A Side Session does not list the open Approvals, so it can offer again a change that an earlier Proposal still offers.
- No real model run shows when a real model offers in a run ([0037](../0037-agent-merge-and-automations.md)).

## Rollback

No new stored format. A version of 0062 to 0064 can answer a stored Proposal of a Side Session: it takes the tools of the tap from the origin and records the Outcome. It offers no new one in such a run.

## Revisit if

- A real model run shows that the Brief offers changes that Owners reject.
- Owners get the same offer again while an earlier one waits.
- The schema makes a Scheduled Task or the Brief reach its token Budget.
