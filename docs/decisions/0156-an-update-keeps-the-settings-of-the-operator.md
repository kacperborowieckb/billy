# 0156: An update keeps the settings of the Operator

Status: accepted

Date: 2026-12-26

Issue [#1240](https://github.com/kacperborowieckb/billy/issues/1240), part of the spec [#189](https://github.com/kacperborowieckb/billy/issues/189). The current rules are in [Self-hosting](../areas/self-hosting.md#update).

## Decision

`./billy setup` on an Instance that exists updates it to the version of the clone. For each setting it compares three values: the one that the Worker has now, the one that the last setup shipped, and the one that this version ships.

- The Operator did not change it: the Instance gets the value of the version.
- The Operator changed it: the value of the Operator stays, also when the version changed the same setting. Setup then names the setting and says how to get the value of the version.

The Worker itself keeps what the last setup shipped, in the variable `SETUP_RECORD`: the commit, and one short hash for each setting.

## Why

- A deploy replaces all variables of a Worker. Without a comparison, an update resets each setting that the Operator changed.
- With only two values, setup cannot tell a change of the Operator from a change of the version. It must then lose one of them.
- The record is in the Worker, so an update works from each computer, and the record cannot disagree with the Instance that it describes.
- The value of the Operator wins because a silent reset can cost money or change the behavior of Billy, and the Operator cannot see it.

## Rejected

- **Keep all variables of the Worker** (`keep_vars`). New values of a version never arrive, for example a better model route.
- **A record on the computer of the Operator.** It is lost with the computer, and a second computer does not have it.
- **A question for each conflict.** Most people cannot answer it, and an update must not stop for it.

## Consequences

- `MODEL_ROUTES` is compared for each route and each task, so one changed route does not stop the others.
- An update changes the engine only one time, when it adds the first Chrome. Later it can bring a new image ([0157](0157-setup-adds-the-real-chrome-after-the-first-message.md)).

## Revisit if

- `SETUP_RECORD` comes near 5 KB, the limit of one variable. It has about 1.1 KB now.
- Operators ask often for the shipped value after a conflict. Then a flag that takes all shipped values can be better than a step in the dashboard.
- Billy gets settings that are not in variables of the Worker.
