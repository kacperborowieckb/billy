# 0153: A second model path: Anthropic direct, with the key as a Worker secret

Status: accepted

Date: 2026-12-26

Issue [#1237](https://github.com/kacperborowieckb/billy/issues/1237), part of the spec [#189](https://github.com/kacperborowieckb/billy/issues/189). The spec gives the decision. The rules marked "(chosen in this record)" are choices of this record. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Configuration](../verification/agent.md#configuration), [Secrets](../verification/agent.md#secrets), and [Web Search](../areas/mcp-connections.md#web-search).

It supersedes in part:

- [0005](0005-model-transport-and-billing.md): "All model calls go through Cloudflare AI Gateway" is true only for the path `ai-gateway`.
- [0110](0110-web-search-ships-exa.md): `WEB_SEARCH_PROVIDER` also takes `off`. The shipped value stays `exa`.

## Context

A person who hosts their own Billy logs in to Cloudflare one time. That login has no AI Gateway permission. So each path through AI Gateway needs a second token that the person makes by hand. Many people already have an Anthropic key.

## Decision

1. **Two model paths.** `MODEL_PATH` is `ai-gateway` (shipped) or `anthropic`. The path `anthropic` calls the Anthropic API with the Worker secret `ANTHROPIC_API_KEY`. The Model Gateway stays the only interface to models, and its callers see no difference.
2. **Only the values of the chosen path are required.** A Turn on the path `anthropic` reads no gateway value, and a Turn on the path `ai-gateway` reads no Anthropic value. `AI_GATEWAY_TOKEN` left `secrets.required`, because that list stops a deploy that lacks one of its secrets (chosen in this record). `pnpm control doctor` checks the secret of the chosen path.
3. **One route table for both paths.** The path `anthropic` takes only Claude routes. Code makes the name of the direct API from the name of the route: `anthropic/claude-haiku-5.5` is `claude-haiku-5-5` (chosen in this record). Usage and Traces keep the name of the route, so prices and reports do not depend on the path.
4. **The same request.** Both paths send the same body, with the same cache breakpoints, except the name of the model. The path `anthropic` sends the key as `Authorization: Bearer`, as the Anthropic documentation says, and no Owner Id.
5. **Web Search is a setting of its own.** `WEB_SEARCH_PROVIDER` is `off` or a provider (chosen in this record). Web Search needs Cloudflare credits and the gateway on both paths. With `off`, no run gets `search_web`, the system text says that Billy cannot search the web, and no research job starts for a goal.
6. **The stored provider key stays.** `ai-gateway` with `MODEL_BILLING: "byok"` works as before. Setup does not offer it.

## Why

- The Cloudflare login has no AI Gateway permission, so each gateway path costs one manual step.
- A tool that always fails costs a model step in each request, and the model can then answer as if it had searched. A run with no tool and one clear rule cannot.

## Rejected

- **Only AI Gateway.** One more manual step for everyone.
- **Only a key.** No choice, and no easy Web Search.
- **All compatible providers.** Billy is not tested on them.

## Consequences

- On the path `anthropic` there are no gateway logs, no spend limit of the gateway, and no metadata of the Owner at the provider. The Owner Cost Limit and Usage are in our own storage and do not change.
- A failed call of the direct API has the failure kind `gateway_error`, because Traces store this name (chosen in this record).
- A deploy no longer stops when `AI_GATEWAY_TOKEN` is not set. Each Turn then fails and names the value, and `doctor` reports it before.
- A key that covers a whole organization needs one more header, which Billy does not send. Use a key of one workspace.

## Undo

Set `MODEL_PATH` to `ai-gateway`, set `AI_GATEWAY_TOKEN` and `AI_GATEWAY_URL`, and deploy. No stored data depends on the path.

## Revisit if

- The Cloudflare login gets an AI Gateway permission.
