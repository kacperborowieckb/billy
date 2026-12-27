# 0163: One errand keeps its page and its path

Status: accepted

Date: 2026-12-27

Issue [#1261](https://github.com/kacperborowieckb/billy/issues/1261), part of the spec [#1253](https://github.com/kacperborowieckb/billy/issues/1253). It says how item 5 of [0158](0158-form-actions-of-the-browser.md) works. It changes item 2 of [0161](0161-the-one-send-of-a-form.md): the send does not always open a new browser. The current rules are in [Browser](../areas/browser.md#the-open-page-of-an-errand).

## Decision

1. **The path is the truth, and the open page is only a faster way.** Each Prepared Form has its saved path in the store. The open page is only in the memory of the Personal Agent. When it is gone for any reason, code repeats the path with no model, and the result is the same.
2. **The page stays open for 15 minutes** (`browserPageHoldMillis`) after a Browser Task prepared a form. This is the time that the trial of [#1254](https://github.com/kacperborowieckb/billy/issues/1254) set.
3. **The page never blocks other work.** It is not a running task. Another Browser Task of the Owner closes it and starts at once.
4. **Only the same errand gets the page:** the same job, the same form, the same language, and the same time zone. A tap gets it only for the exact form that the page shows.
5. **The compare does not change.** On the open page, code runs the same compare before it types and after it types, with the same function. Only the way to the page is different. When the open page has no form any more or gives no answer in 30 seconds, code closes it and repeats the path. This can happen only before the claim of [0161](0161-the-one-send-of-a-form.md).
6. **One connection, one block, one page.** The block of the safe click lives in the connection to Chrome. So the hold keeps this one connection open, and code never connects a second time to a page. When the connection is lost, the machine is destroyed with the page.
7. **A request that the block stopped does not leave at the send.** A page can keep such a request and try it again when the way is open. Code remembers each request that it stopped before it types the values of the send, and refuses it at the gate of the send. One case is different: when the button of the card is the button that Billy clicked last with the block on, the request of that click is what the Owner taps for, so it can leave one time.
8. **Each end closes the machine:** the end of the hold time, a send, a Stop, a refusal that ends the job, each other end of the job, a Forget, another task, and a restart of the Personal Agent. A watcher in the Personal Agent asks each second if the job still runs. When it gets no answer, it closes the page.
9. **After a change in words, the errand can go on from the open page.** The withdrawn card can never send, because its claim fails, also while its page is open.
10. **The hold keeps the Personal Agent in memory.** It uses `keepAlive` of the Agents SDK, which rings an alarm each 30 seconds. The heartbeat ends with the hold.
11. **What is open has a name.** The held page says what it shows (`shows`, now only `PreparedForm`). So the page can also be held after the send, with a different name, for the code of [#1265](https://github.com/kacperborowieckb/billy/issues/1265).

## Reasons

- On the booking site with a real Chrome on the development machine, the time from the tap to the result was 7.5 seconds with the page open and 12.8 seconds with the page closed. A real machine also needs its start.
- On Cloudflare, a Durable Object that held a page with no heartbeat was removed from memory after about 5 minutes, and the page was lost with it. With the heartbeat, a page was still open and usable after 14 minutes and 20 seconds. The trial is in the [verification guide](../verification/agent.md#the-open-page-on-cloudflare).
- A second connection to an open page has no block at its start, and a page that used a safe click could then send. One connection for the life of the page needs no new rule.
- A hold in memory needs no clean-up after a restart: the machine ends with the call that holds it.
- Item 7 closes a gap that was there before this decision. In a real Chrome, a page of the booking site kept a stopped `POST` and tried it again at the click of the send. The site got it together with the form.

## Rejected options

- **Keep the page in the Owner Computer and connect again.** See item 6. It also needs a clean-up after each lost caller.
- **Keep the page for the life of the card.** A card can wait for 7 days, and the machine costs money.
- **Load the page again before the compare.** It loses the choices that are only in the page, and then the path is necessary again.
- **Hold more than one page.** One Owner has one machine.

## Known limits

- A restart of the Personal Agent during a hold loses the page, and the time of that machine is not in Usage.
- An open page shows what the site updates on it. A site that changes an offer and does not update open pages finds the difference itself when the form arrives, as for a person with an open tab.
- A request that the page makes while code types the values can leave one time at the click, only to the host of the card. This was so before this decision.
- When a card has more than one option, only the last prepared one is on the open page. Another option repeats its path.
- Code knows a stopped request by its method, address, and content. A page that changes the content of a request before it tries again makes a new request, and at the click it can go one time to the host of the card.
- The current screen shows no picture of a page that only waits.

## Revisit if

- The Owners tap mostly after more than 15 minutes, or mostly in the first minutes.
- The heartbeat of the Agents SDK no longer keeps a Durable Object in memory.

## Rollback

Set `browserPageHoldMillis` to 0. Each tap and each change then repeats the path or starts from the start page. There is no migration.
