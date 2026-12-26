# 0157: Setup adds the real Chrome after the first message

Status: superseded by [0160](../0160-chrome-starts-from-a-machine-snapshot.md)

Date: 2026-12-26

Issue [#1241](https://github.com/kacperborowieckb/billy/issues/1241), part of the spec [#189](https://github.com/kacperborowieckb/billy/issues/189). The current rules are in [Self-hosting](../../areas/self-hosting.md#chrome). This replaces the consequence of [0156](../0156-an-update-keeps-the-settings-of-the-operator.md) that an update never changes the container of the Owner Computer.

## Decision

- Billy starts on `browser-run`. After "Billy is alive", setup builds the image of the Owner Computer, sends it to Cloudflare, and deploys the Worker with the container. Only after that, a second deploy changes the engine to `computer`.
- The tag of the image is a hash of the files in `owner-computer`. `SETUP_RECORD` keeps the tag of the Instance. An update builds a new image only when the hash differs.
- Setup runs `docker build` itself and gives `wrangler` the finished image.
- No Docker is a success: Billy stays on the engine that he has, and a later run adds Chrome. A build or a deploy that fails gives exit code 1 after the last screen.

## Why

- The build takes minutes and needs Docker. The first message needs neither.
- The container can fail in ways that setup cannot see before it tries. With the engine in its own deploy, each failure before it leaves a Billy who can use the web.
- A hash of the files says if two images are the same without a build, on each computer.
- `wrangler deploy` builds in a process that Ctrl+C does not stop, and it keeps the image on the computer. An own build stops with setup and leaves no image.

## Rejected

- **One deploy with the container and the engine.** `wrangler` uploads the Worker before it makes the container application. A failure between them leaves the engine `computer` with no computer.
- **A new image with each update.** It costs each Operator minutes and Docker for a version that did not change the image.
- **An image that this project publishes.** It removes Docker, but then the project ships a Chrome that it must keep safe and current. It can come later behind the same step.

## Consequences

- An Operator who has Chrome and sets `BROWSER_ENGINE` back to `browser-run` keeps it. Setup adds Chrome only one time.
- An update without Docker keeps the earlier image and says so.
- A new version of Chrome alone does not change the hash. It comes with the next change of `owner-computer`.
- Earlier images of the Instance stay at Cloudflare until `./billy delete`.

## Revisit if

- Many Operators have no Docker.
- An old Chrome in a deployed image becomes a risk before the image files change.
