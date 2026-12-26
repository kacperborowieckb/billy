# 0160: Chrome starts from a machine snapshot, with no Docker

Status: accepted

Date: 2026-12-26

Issue [#1263](https://github.com/kacperborowieckb/billy/issues/1263), part of the spec [#189](https://github.com/kacperborowieckb/billy/issues/189). The current rules are in [Browser](../areas/browser.md#the-snapshot-with-chrome) and [Self-hosting](../areas/self-hosting.md#chrome). This replaces [0157](archive/0157-setup-adds-the-real-chrome-after-the-first-message.md), and in [0128](0128-the-owner-computer-and-the-browser-engine.md) decision 7, the known limits about Docker and Chrome updates, and the rollback.

## Decision

- No step uses Docker. The container of the Worker has no image of ours. Billy starts the Linux image that Cloudflare keeps ready (`cloudflare/debian-trixie`), installs Chrome in it, and keeps a machine snapshot. Each session of each Owner starts from this snapshot.
- One object of the class `OwnerComputer`, `chrome-snapshot-keeper`, makes the snapshot and stores its id. It belongs to no Owner, and the snapshot is made before any Owner uses the machine. So the snapshot holds no Owner data.
- The snapshot is made when it is first necessary, by setup after the first message, and by the hourly cron when it is older than 7 days. When Cloudflare lost it, the session makes a new one and tries one time more.
- The container and the engine `computer` are in the first deploy.

## Why

- Docker was the one large program that an Operator needed only for Billy.
- A snapshot starts as fast as an image. The trial below found no difference that a person can see.
- The weekly snapshot brings the current Chrome with no work of the Operator. An image got a new Chrome only when its files changed.
- One snapshot for all Owners costs one install each week, not one for each Owner.

## What the trial showed

Two temporary Workers ran on 2026-12-26, one with the image and one with a snapshot, with the same Chrome 159. Both are deleted.

| Check | Image | Snapshot |
| --- | --- | --- |
| Contract on the test site | 31 of 31 | 31 of 31 |
| The 23 sites, opened in three runs | 20, 20, 20 | 21, 20, 20 |
| Start of the machine with Chrome | 2.8 to 3.7 s | 3.1 to 3.7 s |
| A session of 5 minutes | no drop | no drop |
| Sandbox of the page processes | no capability, Seccomp filter, not root | the same |
| Deploy | 254 s | 16 s, and 69 s for the first snapshot |

Some sites open or block by the place of the machine, with both. The first start in a new place took 7 to 28 seconds.

The code of this decision then ran on a temporary Worker, on a computer where Docker could not be reached. The first look took 64 to 104 seconds with the making of the snapshot, and later looks 6 to 7 seconds. Two times the stored id was replaced with one that does not exist: the next look made a new snapshot and gave the page, after 98 and 77 seconds.

## Rejected

- **Keep Docker.** It gives nothing that the snapshot does not give.
- **An image that this project publishes.** The project then ships a Chrome that it must keep safe and current.
- **An install at each start.** Each session would wait more than one minute.
- **A snapshot for each Owner.** It costs one install for each Owner and gives nothing, because the machine starts empty for each session.
- **`browser-run` when the snapshot is not ready.** An engine that changes by itself opens fewer sites, and nobody knows why.

## Consequences

- Without a snapshot, the first look of an Instance waits about 70 to 100 seconds. Setup makes it before the person needs it.
- Billy depends on two outside servers when he makes a snapshot: the package servers of Debian and of Google. When one fails in the weekly renewal, the earlier snapshot goes on, until Cloudflare removes it after 30 days. After an update with new install commands, there is no earlier one to use.
- The version of Chrome is not pinned. A bad version of Chrome reaches each Instance in at most a week. Nothing checks that Chrome starts before the new snapshot replaces the good one.
- An earlier snapshot stays at Cloudflare until it is 30 days old, because a Worker cannot delete one.
- A snapshot stays when its container application is deleted. So `./billy delete` deletes the snapshots first.

## Revisit if

- Cloudflare changes or ends snapshots or the ready images.
- A new Chrome breaks the driver. Then pin the version.
- Making a snapshot fails often.

## Rollback

Set `BROWSER_ENGINE` to `browser-run`.
