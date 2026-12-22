# Browser

The accepted design is [decision 0128](../decisions/0128-the-owner-computer-and-the-browser-engine.md), [0129](../decisions/0129-the-browser-task-and-its-step-classes.md), and [0130](../decisions/0130-site-identity.md), spec [#1080](https://github.com/kacperborowieckb/billy/issues/1080). Terms follow [CONTEXT.md](../../CONTEXT.md): Owner Computer, Browser Engine, and Browser Task.

This doc holds only the rules that are true in code. They come from the Browser Engine and the Owner Computer ([#1082](https://github.com/kacperborowieckb/billy/issues/1082)). No tool uses the engine yet: the Browser Task is part 3 of the spec ([#1083](https://github.com/kacperborowieckb/billy/issues/1083)). `read_page` does not use it and stays on the quick action of Browser Run ([Page read](mcp-connections.md#page-read)).

## The Browser Engine

- **One contract.** `BrowserEngine` opens a browser session for a visitor (the locale and the time zone). A session gives a look and runs one step. The end of the session closes the browser. The engine also states its price for an hour, the reasons with which it can fail, and whether it signs its requests.
- **One setting.** `BROWSER_ENGINE` is `computer` or `browser-run`, and nothing else changes with it. A missing or unknown value gives an error with the name of the setting and the permitted values. It never falls back to an engine. Each Turn reads the setting with the other settings of its environment, so a wrong value fails each Turn, as a wrong `WEB_SEARCH_PROVIDER` does. `pnpm control doctor` finds it before a deploy.
- **One driver.** Code in the Worker controls both engines through the Chrome DevTools Protocol. An engine only starts, connects, and stops a Chrome.
- **No headers in the contract.** No caller reads or sets a request header. What a browser tells a site about itself stays inside its engine, so a Site Identity can come later with no change of a caller.
- **Language and time zone.** Both engines show the language and the time zone of the Owner to a site. The computer starts its Chrome with them. `browser-run` sets them, with the `Accept-Language` header and a window of 1366 by 900, on its tab. It keeps the user agent of Browser Run.

## A look

- **Content.** The address, the title, the HTTP status, the visible text, the numbered elements, and a JPEG screenshot only when the caller asks for one.
- **Visible text.** Text that a person cannot see (transparent, hidden, cut to one pixel, or outside the start of the page) is not in the look. Crossed-out text is between `~~` marks.
- **Elements.** Each element has a number, a kind (`link`, `button`, `field`, `checkbox`, `radio`, `select`, `file_upload`), a name, and its states: `enabled`, or `disabled` and `crossed_out`, and also `selected`. A select has its options with their states. A field has its value. A password field never has one.
- **Page text is from a stranger.** The caller must treat each string of a look as Untrusted Content.

## A step

- **Steps.** `Open` (an `http` or `https` address), `Click`, `Type`, `Choose`, `Scroll`, and `Back`. After a step the engine waits until the page is quiet, for at most 8 seconds after the page is ready.
- **Real input.** A click is a mouse press at the place of the element. It fails when another part of the page covers the element.
- **Back** skips a page that did not open.
- **Numbers belong to the last look.** A step on a number that the last look does not have fails with `element_not_found`. A disabled element or option fails with `element_not_usable`.
- **One tab.** A page that opens a new window opens in the same tab. Downloads are refused, and code closes each dialog of a page with "Cancel".
- **Failures.** Each failure has one fixed reason: `engine_unavailable`, `rate_limited` (only `browser-run`), `connection_dropped`, `timed_out`, `page_unreachable`, `element_not_found`, `element_not_usable`, `no_earlier_page`, or `command_refused`.

## The Owner Computer

- **One for each Owner.** The Durable Object `OwnerComputer` has the Owner Id as its name and controls one container. Two Owners never share one.
- **A new machine for each session.** The machine starts when a session opens, and code destroys it with its disk when the session ends, also after a failure. So each session starts with a new Chrome profile. A second session of the same Owner waits until the first one ends.
- **No secret.** The machine gets two values from Billy: the time zone and the language. It has no key, no binding, and no code of Billy that decides something.
- **The sandbox.** Chrome runs with its own sandbox on, as a user without root rights.
- **The connection.** The Durable Object holds the connection to Chrome in its own running call for the full session. A machine with no running call stops by itself after 60 seconds.

## Known limits

- The content of a frame from another site is not in a look.
- There is no step for the Enter key or for a file upload.
- Local development runs with containers off, so there `computer` fails with `engine_unavailable`. Use `pnpm control browser` ([Browser](../verification/agent.md#browser)).

## Deploy

[Deploy the Owner Computer](../verification/agent.md#deploy-the-owner-computer) says what a deploy needs.

## Why

- A Chrome with its own computer opened 19 to 22 of 23 everyday sites, and Browser Run opened 18 ([0128](../decisions/0128-the-owner-computer-and-the-browser-engine.md)).
- A new machine for each session is the simplest way to a clean browser, and signing needs a new profile later ([0130](../decisions/0130-site-identity.md)).
