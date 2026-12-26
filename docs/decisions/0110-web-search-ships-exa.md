# 0110: Web Search ships with the provider Exa

Status: accepted

Date: 2026-12-10

Issue [#826](https://github.com/kacperborowieckb/billy/issues/826), spec [#799](https://github.com/kacperborowieckb/billy/issues/799). The repository owner grilled the spec on 2026-12-10 (Q4, Q8, Q12). Terms follow [CONTEXT.md](../../CONTEXT.md).

This record changes one rule of [0051](archive/0051-web-search.md): the shipped value of `WEB_SEARCH_PROVIDER`. The other rules of Web Search do not change. The current rules are in the Web Search section of [MCP Connections](../areas/mcp-connections.md#web-search).

Extended by [0153](0153-a-second-model-path-with-an-anthropic-key.md): `WEB_SEARCH_PROVIDER` also takes `off`.

## Facts that the decision uses

- `ceramic` is a lexical (keyword) search engine. The model sends whole sentences.
- **Test of 2026-12-10.** 15 real questions in Polish and English (local, travel, government, shopping, tech, news). Each question ran as a sentence and as keywords through each provider, with the REST endpoint of the Cloudflare Web Search API on the production gateway: 90 searches, all HTTP 200, about 0.37 USD.

  | Provider | Useful top 5 (of 30) | Empty | Mean time | Price / 1,000 | Zero data retention |
  | --- | --- | --- | --- | --- | --- |
  | `ceramic` | about 4 | 7 | 0.4 s | 0.25 USD | yes |
  | `exa` | 30 | 0 | 1.2 s | 7 USD | no |
  | `linkup` | about 26 | 0 | 1.2 s | 5 USD | yes |

  For "ramen in Wrocław", `ceramic` gave ramen in Leeds and Madrid. For a passport, PIT, or Biedronka question it gave nothing. Keywords gave more empty results than sentences. `exa` gave official sources first (apple.com/pl, gov.pl, opener.pl, GitHub releases). `linkup` gave more SEO blogs and some old pages.

- **Re-run of 2026-12-10, before this change.** The 15 sentence questions with `exa` only, through the same endpoint and gateway: 15 searches, all HTTP 200, a relevant top 5 for each of the 15, mean time 1.0 s, about 0.11 USD. The result is in the [verification doc](../verification/agent.md).
- The provider table of the Cloudflare Web Search API says "No" for zero data retention of Exa.

## Decision

- `WEB_SEARCH_PROVIDER` ships as `exa`. `ceramic` and `linkup` stay valid values.
- `linkup` is the Operator choice for zero data retention.
- Code sends the query that the model writes. It does not rewrite it to keywords: in the test, keywords made `ceramic` worse and did not change `exa`.

## Trade-off

- Exa keeps the queries that it gets. A query can hold words of the Owner. The Forget reply already says that the logs of the search provider stay.
- A search costs about 28 times more (7 USD against 0.25 USD for 1,000 searches). The Usage row for each search comes in a later ticket of #799.

## Revisit if

- The provider table of the Cloudflare Web Search API gives Exa zero data retention. Then remove the trade-off.
- A test shows that `linkup` or another provider is as relevant as `exa` with zero data retention. Then ship that provider.

## Rollback

Set `WEB_SEARCH_PROVIDER` to `ceramic` and deploy. No stored data depends on the provider.
