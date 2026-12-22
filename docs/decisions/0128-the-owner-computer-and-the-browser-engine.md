# 0128: Each Owner has a computer with its own Chrome, and one setting picks the Browser Engine

Status: accepted

Date: 2026-12-22

Issue [#1081](https://github.com/kacperborowieckb/billy/issues/1081), part 1 of spec [#1080](https://github.com/kacperborowieckb/billy/issues/1080). The repository owner chose this design and started the work on 2026-12-22. Terms follow [CONTEXT.md](../../CONTEXT.md). The built rules are in the area doc [Browser](../areas/browser.md). What Billy may do in the browser is in [0129](0129-the-browser-task-and-its-step-classes.md), and what Billy tells a site about itself is in [0130](0130-site-identity.md).

This record moves "a computer for each Owner" in the [vision](../product/vision.md#direction-after-the-mvp) from "not soon" to the base of the browser. It answers the "Revisit if" items of [0111](0111-page-read-and-found-url.md) about a browser that clicks and about a site that blocks Browser Run.

## Decision

1. **Each Owner has one Owner Computer.** It is a Linux machine in a Cloudflare Container that a Durable Object of that Owner controls. It starts when a task needs it and sleeps after. Two Owners never share one. A visible Chrome is its first ability; a shell, files, and saved logins can come later.
2. **The Owner Computer is untrusted**, because it opens pages that strangers wrote. It holds no key, no binding, and no Owner data that the task does not need.
3. **One Operator setting picks the Browser Engine:** `computer` (default, the Chrome on the Owner Computer) or `browser-run` (Browser Run). An unknown value fails with a clear message. No task changes its engine while it runs.
4. **Billy's code controls each engine from the Worker side** through the Chrome DevTools Protocol. The machine has no code of Billy that decides something. So one driver serves each engine.
5. **Chrome runs with its own sandbox on**, as a user without root rights. The flag `--no-sandbox` is not permitted.
6. **The Durable Object holds the browser connection itself**, inside the call that does the work. It does not pass the connection to a different client (see Dropped connections).
7. **A machine snapshot is not a store of Owner data.** A Worker cannot delete a snapshot, a snapshot works only with its own image version, and it expires after 30 days.
8. **`read_page` stays on Browser Run** ([0111](0111-page-read-and-found-url.md)). It is cheaper and faster for plain text.

## What the trial showed

A temporary Worker ran on 2026-12-22 and was deleted after. It used Chrome 159 on Debian, on a machine with 2 vCPU and 6 GiB of memory.

### The Worker controls Chrome

A Durable Object did one filtered search on Otodom through the DevTools Protocol: open the list of flats to rent in Warsaw, answer the cookie question, type 3000 as the highest price, choose 2 rooms, search, look again, and take a screenshot. The page showed 913 flats with both filters set.

### The 23 sites

The deployed Worker opened each site of the list one time in each run. The agent that ran the trial compared each screenshot with its line. For the computer they agree. For Browser Run the script printed 20, but two of those pages (Decathlon with status 403 and Wizz Air with status 405) were block pages. The number below is the corrected one, and the script now has a rule for such a page.

| Engine | Runs | Opened | Blocked |
| --- | --- | --- | --- |
| `computer` | 3 | 22 of 23 in each run | Allegro (it asks to confirm that you are a human) |
| `browser-run`, with a Polish locale and a normal user agent | 1 | 18 of 23 | Allegro, Decathlon, Etsy, TheFork, Wizz Air |

The normal user agent on Browser Run is only for this comparison. It is not a decision for the product.

The computer opened Booksy, ZnanyLekarz, OLX, Otodom, Ceneo, Media Expert, Zalando, Booking, Airbnb, Ryanair, Wizz Air, PKP Intercity, OpenTable, TheFork, Ticketmaster, Skyscanner, IKEA, Decathlon, Cinema City, Pyszne, Tripadvisor, and Etsy. The target of the spec was about 21.

The tool for this check stays in the repository ([Browser site list](../verification/agent.md#browser-with-real-engines)), so that a later change of the engine or the image gets the same check. It is not a part of the product Worker.

### Dropped connections

The test before this trial lost one connection in each run. The cause is the inactivity timeout of the container. Cloudflare counts the activity of the Durable Object, not the traffic of the connection. That test passed the connection through the Durable Object to a client outside, so the Durable Object had no work, and the machine stopped 180 seconds after the last request.

The trial measured one connection in each case, with a command every 2 seconds:

| Who holds the connection | Timeout | Result |
| --- | --- | --- |
| A client outside, through the Durable Object | 60 s | closed at 59.9 s (code 1006) |
| A client outside, through the Durable Object | 120 s | closed at 119.9 s |
| A client outside, and a request to the Durable Object every 20 s | 60 s | still open at 200 s, the end of the test |
| The running call of the Durable Object (three full site lists) | 60 s | open for 224 s, 226 s, and 230 s, no drop |

In one more run the trial stopped the machine on purpose. The site that was open failed with a clear reason, a new connection was open after about 4 seconds, and the next sites opened.

Two rules follow. The Durable Object holds the connection in its own running call, and each task sets the timeout again when it connects. A connection can still drop, for example at a deploy, so a task must handle it.

### The sandbox

`chrome://sandbox` on the Owner Computer says "You are adequately sandboxed": namespace sandbox, PID and network namespaces, and Seccomp-BPF are on. The page processes have no capability and a Seccomp filter. The machine is a virtual machine that permits user namespaces, so Chrome needs no flag and no more rights.

- The two Yama rows of the page say "No". They are a second guard against `ptrace` between processes, and Chrome does not count them for this result.
- Docker on a developer machine blocks user namespaces by default, and Chrome then stops at its start. A local test needs `--security-opt seccomp=unconfined`.
- A command that code starts in the machine has the rights of root, also with another user name (Cloudflare documents this). So Chrome starts from the start script, through `su`.

### Start time and price

The machine and Chrome were ready 2 to 10 seconds after a cold start. The first start after the first deploy of a new image took about 2 minutes, because Cloudflare must copy the image first. The price of this machine is at most about 0.20 USD for each hour that it runs. Browser Run costs 0.09 USD for each hour.

## Rejected options

- **Browser Run alone.** It always signs as a bot, and it opened 18 of the 23 sites here and 17 in an earlier test, both with adjusted settings.
- **An outside browser vendor as the default.** It is one more account, secret, and cost for each self-hoster. It can be one more engine later.
- **A full desktop that the model controls by screenshots.** It is slower, costs more, and code cannot check a step.
- **Snapshots as the store of logins**, because of decision 7.
- **The driver inside the machine.** It was the second plan if a Worker could not control Chrome. The trial did not need it, and code on an untrusted machine cannot enforce a rule.

## Known limits

- The site results come from one place, one day, and a few visits to each site. A site can change its rules on any day. Later on the same day, Ceneo, Etsy, and TheFork also asked for a human check, so 19 of 23 sites opened ([Browser](../verification/agent.md#browser-with-real-engines)).
- The container policy that lets a Durable Object pick the image (`durable_object`) is in public beta.
- A deploy needs Docker, or an image that is already in a registry.
- We must update Chrome ourselves: a new image for each Chrome release.

## Revisit if

- The site list opens 18 or fewer of 23 sites in two runs, which is the result of Browser Run.
- Cloudflare changes or ends the `durable_object` policy.
- A task loses its connection while its Durable Object holds it, and a deploy is not the cause.

## Rollback

Set the engine to `browser-run`, and delete the container application and its images.
