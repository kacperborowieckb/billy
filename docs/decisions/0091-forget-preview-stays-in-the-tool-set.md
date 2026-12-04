# 0091: forget_preview stays in the tool set of the main Conversation and refuses by itself

Status: accepted

Date: 2026-12-04

Issue [#572](https://github.com/kacperborowieckb/billy/issues/572), part of [#138](https://github.com/kacperborowieckb/billy/issues/138). It supersedes one sentence of section 4 of [0089](0089-forget-contract-and-storage-manifest.md): "Code refuses `forget_preview` in a Scheduled Task Turn, a Proactive Turn, and an `untrusted` Turn, and does not offer the tool there." Everything else in 0089 stays.

## Decision

- **A Scheduled Task Turn and a Proactive Turn do not have the tool.** Their tool sets are separate lists, and the tool is in neither.
- **The main Conversation keeps one tool set.** An Owner message Turn, a Turn that answers a forwarded message (an `untrusted` Burst), and the reply Turn after a tap all have `forget_preview` with the same definition.
- **Code refuses it where it must not run.** The gate denies the tool in an `untrusted` run and in a run that is not in `AskOwner` mode (denial code `owner_turn_only`). The tool itself refuses in a Turn that answers a forwarded message and in the reply Turn after a tap. No Forget Plan exists after such a call.

Reason: the tool definitions are part of the prefix of the prompt cache. A tool set that changes with the trust of a Burst makes a cache miss for a forwarded message and another one for the next message, and the Hit Rate metric would name both as a deploy. A refusal by code gives the same safety as an absent tool, because an `untrusted` Turn cannot start a Forget in either case.

Rejected: hiding the tool in an `untrusted` Burst, as 0089 says. It costs two cache misses for each forwarded message.

## Revisit if

- A real Eval shows that the model calls the tool in a forwarded Turn often enough to waste steps. Then hide it and name the cache miss as a planned reason.
