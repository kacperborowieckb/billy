# Background Jobs

The design is [decision 0108](../decisions/0108-background-job.md), spec [#768](https://github.com/kacperborowieckb/billy/issues/768). Terms follow [CONTEXT.md](../../CONTEXT.md).

**Nothing of this area is built yet.** No Workflow binding, job store, or job tool exists. Each ticket of #768 adds here the rules that it builds, with their code, and removes them from the list of planned rules.

## Planned rules

The record holds each rule and its reason. This list says where to find it.

| Rule | In short | Record section |
| --- | --- | --- |
| Engine | A Cloudflare Workflow runs Job Turns. Owner data, the gate, and the Call Runner stay in the Personal Agent. | [2](../decisions/0108-background-job.md#2-engine) |
| Job Turn | A fixed context with the job notepad, the Job Turn tool set, and its own limits. | [3](../decisions/0108-background-job.md#3-job-turn) |
| Start | No card, a Stop button, an origin, at most 3 running jobs. | [4](../decisions/0108-background-job.md#4-start) |
| Trust | One Trust Level for the job, no Owner words, no Grant, and a tap for every call that is not `Read` or `Blocked`. | [5](../decisions/0108-background-job.md#5-trust-and-the-gate) |
| Cards and waits | Batch cards that expire after 7 days. The job parks with no compute and starts no reply Turn. | [6](../decisions/0108-background-job.md#6-cards-and-waits) |
| Limits | Hidden cost, step, and time limits with "Keep going?". The job waits at the Owner Cost Limit. | [7](../decisions/0108-background-job.md#7-cost-and-limits) |
| Messages | One result message with a File, held only by Quiet Hours. List and steering tools. | [8](../decisions/0108-background-job.md#8-talking-to-the-owner) |
| Stop and failure | 3 retries, no call twice, no partial result after Stop. | [9](../decisions/0108-background-job.md#9-stop-and-failure) |
| Storage and Forget | A job row, `instance.delete()` at the end, a manifest entry and a Forget step for each store. | [10](../decisions/0108-background-job.md#10-storage-forget-and-trace) |

## Why

- Long work must not block the chat, and a Workflow keeps checkpoints and waits with no compute ([0008](../decisions/0008-workers-paid-plan.md), [0108](../decisions/0108-background-job.md)).
- A job reads outside text while nobody watches, so each change waits for the Owner.
