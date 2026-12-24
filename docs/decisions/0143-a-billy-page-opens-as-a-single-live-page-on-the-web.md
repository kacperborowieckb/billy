# 0143: A Billy Page opens as a single live page on the web

Status: accepted

Date: 2026-12-24

Issue [#1165](https://github.com/kacperborowieckb/billy/issues/1165), part 2 of spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). The repository owner decided on 2026-12-24 that the Owner opens a page inside Telegram and that Billy still has no web app for Owners. A rule with the mark "chosen in this record" comes from the work on #1165. Terms follow [CONTEXT.md](../../CONTEXT.md). It changes the non-goal "a web app for Owners" of the [vision](../product/vision.md#non-goals).

## Decision

1. **The Edge serves single pages.** Each one opens from its card. There is no list, no navigation, no sign-in page, and no account on the web.
2. **The address holds no secret and gives no data.** `GET /pages/open` answers the same document for each page id. The data comes only after a proof of the Owner.
3. **In Telegram, the proof is the signed login data of the Mini App,** checked with the bot token on each request, not older than the limit of the other Telegram login (chosen in this record: one limit for both). The Directory gives the Owner of that Telegram account, and only an active Owner gets an answer.
4. **The Owner Id comes from the proof and never from the request.** The page id is looked up in the Personal Agent of that Owner. So a forwarded card opens nothing for another person, and an unknown page and a page of another Owner give the same answer.
5. **One function finds the Owner of a request** (chosen in this record), so the Device proof of the app is one more branch and the routes stay the same.
6. **The last values come first, then each source on its own request.** The Owner sees the page at once with the time of its values.
7. **The app opens a page with its Device authorization** (added in [#1167](https://github.com/kacperborowieckb/billy/issues/1167)). The same routes answer it. `GET /pages/list` takes only that proof, so the web still has no list. The list is an HTTP route and not a socket frame, because an unknown frame closes the socket when the server is older than the app.

## Reasons

- A page with current values cannot live inside a chat message. A picture is out of date after the next log.
- Telegram signs the login data for each open, so the Owner types nothing and no link with a secret can leak.
- A single page keeps the product in the chat. A web app would need its own sign-in, navigation, and state.

## Rejected options

- **A link with a secret in it.** Whoever gets the link gets the data, and a forwarded card would carry it.
- **A session cookie after the first proof.** It is a second credential to end and to protect. The signed data is there on each open.
- **A static page that code writes at each change.** The values would be in a store outside the Personal Agent, which a Forget would have to reach.

## Known limits

- Telegram makes the login data at the open. A page that stays open longer than the limit shows its last values and needs a new open.
- The document permits a frame of `https://web.telegram.org` only. The phone and desktop apps show it in their own web view.

## Revisit if

- Owners want to share a live page with another person. That needs its own proof and its own decision.
