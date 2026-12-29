# 0111: Billy reads a page through Browser Run, and only a found URL is read with no tap after outside text

Status: accepted

Partly superseded: [0112](0112-composed-reads.md): a Script can read a page through `api.call`. The Found URL rule decides it, as for the model.

Date: 2026-12-10

Issue [#828](https://github.com/kacperborowieckb/billy/issues/828), spec [#799](https://github.com/kacperborowieckb/billy/issues/799) (Part B). The repository owner grilled the spec on 2026-12-10 (Q2, Q5, Q9, Q10, Q11). A rule that the spec does not decide has the mark "chosen in this record". Terms follow [CONTEXT.md](../../CONTEXT.md).

This record answers the "Revisit if" item of [0051](archive/0051-web-search.md): "A tool reads a URL (`fetch_page`) or drives a browser. A URL can carry data to any server, so it needs a destination rule of its own." It adds one rule to the source rule of [0102](0102-gate-decides-by-value-source.md). The current rules are in the Page read section of [MCP Connections](../areas/mcp-connections.md#page-read).

## Facts that the decision uses

- A Web Search result has a URL, a title, and a short description. A snippet is not a fact, so Billy cannot answer from the page.
- **Browser Run** (the earlier name is Browser Rendering) has the quick action `/markdown`. A Worker calls it on a `browser` binding: `env.BROWSER.quickAction("markdown", { url })`. It needs no API token and no new account. It renders static and JavaScript pages in one path. The answer has the Markdown, the HTTP status of the page (`meta.status`), and the URL after redirects (`meta.finalUrl`). The header `X-Browser-Ms-Used` gives the browser time of the call when the status is below 500.
- Browser Run always signs its requests as a bot (Web Bot Auth: `Signature`, `Signature-Input`, `Signature-Agent`), and code cannot remove these headers. Its IP address cannot be changed. A site that blocks bots blocks the read.
- **Price.** Workers Paid includes 10 browser hours a month, then 0.09 USD for each hour. A read of 2 to 5 seconds costs about 0.0001 USD. Quick actions bill browser time only.
- A URL can carry any data to the server of its host, in the path and in the query string. When the model wrote the URL after it read outside text, an instruction in that text can put Owner data in the URL.
- A server sees each URL that it gets. A page author controls the server of the page.

## Decision

### The tool

- `read_page` is our own tool, with the same wrapper and gate as each other tool. Its call class is `Read`. Its input is one URL: `http` or `https`, at most 2,048 characters, no white space, and no user name or password.
- The Owner message Turn, the Side Session (Scheduled Task, Proactive, and Trigger Turns), and the Job Turn have the tool, as they have `search_web`.
- One module, `PageReader`, calls the `browser` binding with the `/markdown` quick action. It has a timeout and no retry, because a repeated read costs again. There is no plain `fetch()` path.
- The output is the Markdown cut at `pageReadMaxCharacters` (first value 20,000 characters) with a `truncated` flag, and the final URL. Every string is inside the Untrusted Content markers.
- **Failure.** A failed read has a fixed reason: `blocked` (HTTP 403 or [a check screen](../areas/browser.md#the-check-screen-rule)), `rate_limited` (HTTP 429), `page_error` (another HTTP status of 400 or more), `timed_out`, `request_failed`, `invalid_response`, or `binding_unavailable`. An empty page has the status `empty`. For each of them the model gets a fixed text: tell the Owner that the page could not be read, and never answer as if the page was read. For `blocked`, the text also says that a browser can sometimes get the page, with no promise ([Page read](../areas/mcp-connections.md#page-read)).

### The destination

- Each `read_page` call names one destination: `page:` and the host of the URL, for example `page:example.com`. An MCP Catalog id cannot hold `:`, so this id is never a Connection.
- A result that holds page text makes the destination of the final URL a Source Connection of the request. Chosen in this record: the host of the final URL, not the host of the input URL, because the text came from the final host.

### The found-URL rule

- A URL is **found** when its address is in the Owner words of the Turn, or in a `search_web` or `read_page` result of the same run (the run of the Turn, Side Session, or Job Turn). Code finds the URLs of a text by their shape (`http://` or `https://` up to white space), and it also accepts a found URL with its last punctuation removed, so that `(https://a.example/x).` finds `https://a.example/x`. A shorter part of a found URL is not found. Chosen in this record.
- Two spellings of one address match, and code opens the one spelling that it compared, so the spelling carries no data ([#1323](https://github.com/kacperborowieckb/billy/issues/1323)). The current comparison is in the [Page read](../areas/mcp-connections.md#page-read) section.
- The model only chose a found URL. It did not write it, so the URL carries no Owner data.
- The source rule of 0102 decides, with this change for `read_page`:
  - In a run that read no outside text (an `owner` Turn), any URL is read with no tap.
  - In a run that read outside text, a found URL is read with no tap.
  - In a run that read outside text, a URL that is not found asks with the card `Read <host>: <url>` in an Owner message Turn. A character that the Owner cannot see is written as its code point. A Side Session and a Job Turn deny the call.
  - **A Source Connection does not let a URL that is not found run.** Chosen in this record. For a Connection or Web Search, the destination is not the author of the outside text, so a call back to the source gives no author the data. For a page, the destination is the server of the page author. With the source rule alone, a page could tell the model to read `https://<its own host>/?q=<Owner note>`, and that read would run with no tap. The parent spec says that such an injection "asks or is denied".
  - An approved read runs once.
- The gate decision of a found URL is `RunFoundUrl`. An untapped run of it writes the metric path `found_url`.

### Records

- No Journal Entry, Trace, log line, or metric holds the path or the query string of a URL, or the page text.
- Each read that code sends appends one `PageRead` Journal Entry: the Event id, the host, the status (`ok`, `empty`, or `failed` with a fixed reason), and the character count of the Markdown before the cut. When the Journal write fails, code logs the error and keeps the outcome.
- A Trace keeps the call with the host and a removal mark in place of the URL. In place of the result, it keeps the status and the character count. Code removes the URL from an Approval line `Read <host>: <url>` in the tail of a Trace.
- Later Turns see the Stub of the result, as for any Untrusted Content.

### Usage

- Each read that Browser Run answered with `X-Browser-Ms-Used` writes one Usage row with the task `page_read`, no model id, no tokens, the Event id of the Turn, and the cost of that browser time at `browserRunHourCostUsd` (0.09 USD). A failed read with the header writes the row too. A read with no header (no binding, a timeout before the answer, a status of 500 or more) writes no row.
- The Owner Cost Limit counts the row. The 10 included browser hours are a saving of the Operator, not an Owner price.

### Storage

- The storage manifest has an entry for the `browser` binding. Billy keeps nothing in it.
- The logs of the servers of the pages that Billy read are external stores with `keep`, as the logs of the search provider are. The Forget reply names them.

## Known limits

- **A choice among found URLs.** A page can list many URLs, and the model chooses one. The choice tells the page author a few bits. A chain of pages can ask the model to choose again on each page. The spec accepts this: the model did not write the URL. A cap on untapped reads in one run would limit it. Revisit if an Eval Case or an Owner report shows a chain.
- The server of a page sees the IP address of Browser Run and the URL, also of a read that an instruction made. A found URL holds no Owner data, but it shows that Billy read the page.
- No test can prove that a site keeps its pages open to Browser Run.
- A client-side redirect (for example a meta refresh) can leave `finalUrl` on the first host. Then the destination of the source is the first host.

## Considered options

- **The source rule alone.** A page could send Owner data to its own host with no tap (see above). Rejected.
- **A plain `fetch()` path for static pages.** It needs a second engine, gets no JavaScript pages, and has its own failure modes. Rejected in the grilling (Q5).
- **The page content endpoints of the providers (Exa `/contents`, Linkup `/fetch`).** They are direct APIs only and need a new account and secret.
- **Each URL in a result text is found, also a part of it.** A part of a URL can be any prefix, so the model can choose its length. Rejected: only a whole URL is found.
- **A page source for `run_script`.** A Script that builds URLs is free-text egress. Out of scope in #799 (Q10).

## Revisit if

- An Owner wants a browser that clicks or fills forms. [0129](0129-the-browser-task-and-its-step-classes.md) decides this.
- A site that the Owner needs blocks Browser Run. [0128](0128-the-owner-computer-and-the-browser-engine.md) decides on another engine for a Browser Task. `read_page` stays on Browser Run.
- A chain of found URLs shows in an Eval or a report (see Known limits).

## Rollback

Remove `read_page` from the tool sets and deploy. A version before this record cannot decode a `PageRead` Journal Entry, so it fails to read a Journal that holds one. Roll forward, or teach the older version to read the Entry.
