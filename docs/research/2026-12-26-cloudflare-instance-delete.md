# What Cloudflare leaves when an Instance is deleted

Date: 2026-12-26. Version: `wrangler` 4.162.0.

Issue: [#1235](https://github.com/kacperborowieckb/billy/issues/1235), spec [#189](https://github.com/kacperborowieckb/billy/issues/189). This record has no account id, no token, and no name of a resource that is not a throwaway one.

## Answer

**The login of `wrangler` can remove each kind of resource that an Instance has.** No kind needs a second token. A Worker delete removes the Worker, its secrets, its schedule, and its Durable Objects with their data. All other parts stay and need their own call.

Delete in this order:

1. Read the parts from the Worker, before any change ([where each name is](#where-the-names-of-the-parts-are)).
2. Delete the Worker. This stops all new work, and it ends the running jobs.
3. Delete the container application. A running machine goes on after the Worker is gone.
4. Delete the Workflow, the D1 database, the files, the bucket, and each image tag. These have no order between them, but the files go before their bucket.
5. Read the lists again.

One question is open for the repository owner: [the layers of a deleted image](#open-question-the-layers-of-a-deleted-image).

## Method

Two throwaway Instances, `billy-test-1235-a` and `billy-test-1235-b`, ran the real Worker code of `main` at `e2406ce62` with the real `wrangler.jsonc` under other names. A small entry file added test routes and replaced the job with one that sleeps for 6 hours. Each Instance had rows in a Durable Object, files in its bucket, a running job, the D1 database with its migrations, the container application with its image, and a running machine. They had no Telegram bot, no model key, and no Owner.

Each delete was one HTTP call with the OAuth token of `wrangler login`. A script refused each change to a resource without the test prefix. The run read all lists of the account 13 times, and after the other deletes it read the deleted resource alone.

Cost: about 6 minutes of one machine (1 vCPU, 4 GiB), less than 0.02 USD.

## What each delete removes

All paths start with `/client/v4/accounts/<account>`, except the image, which is on `registry.cloudflare.com`.

| Kind | Call | What it removes | What stays | A second call |
| --- | --- | --- | --- | --- |
| Worker | `DELETE /workers/scripts/<name>` | The Worker, its secrets, its schedule, its Durable Object namespaces with their data. Running jobs get the status `terminated` later: after 4 seconds and after 25 seconds | Workflow, container application, running machine, images, D1, bucket | 404, code 10007 |
| Durable Object namespace | none | Goes with the Worker |  | A read gives 404, code 10066 |
| Workflow | `DELETE /workflows/<name>` | The Workflow and its instances | The list of its instances answered for a short time more | 404, code 10200 |
| Container application | `DELETE /containers/applications/<id>` | The application and its machines. The answer says that the machines can need some time | Images | 404, code 1609 |
| Image | `DELETE /v2/<account>/<repository>/manifests/<tag>` | The tag and its manifest | Perhaps [the layers](#open-question-the-layers-of-a-deleted-image) | 404, `MANIFEST_UNKNOWN` |
| D1 database | `DELETE /d1/database/<id>` | The database, also when a Worker still uses it |  | 404, code 7404 |
| R2 files | `DELETE /r2/buckets/<name>/objects` with a JSON list of keys | From 1 to 1000 files in one call |  | 200 with `success: false`, code 10007 for each missing key |
| R2 bucket | `DELETE /r2/buckets/<name>` | The empty bucket, also when a Worker still uses it |  | 404, code 10006 |

### The resource list after each step

The account had 35 other resources. All 13 lists of the run had the same 35, and the last list was equal to the first.

| Step | Test resources in the account |
| --- | --- |
| Before the deploy | none |
| `a` deployed | Worker, 3 namespaces, Workflow, container application, D1, bucket, 1 image |
| `a`: Worker deleted | Workflow, container application, D1, bucket, 1 image |
| `b` deployed | Worker, 3 namespaces, Workflow, container application, D1, bucket, 1 image (and nothing of `a`) |
| `b`: image and container application deleted, Worker kept | Worker, 3 namespaces, Workflow, D1, bucket |
| `b`: Workflow, D1, and bucket deleted, Worker kept | Worker, 3 namespaces |
| `b`: Worker deleted | nothing except the image of one more deploy |
| After the last cleanup | none |

At the time of the fifth and sixth line, a second small Worker with its own bucket was also there, to test a similar name. It did not change until its own delete.

## Why the Worker goes first

On `b`, the Worker was the last part. Each call worked, but the account was in worse states between the calls:

- After the delete of the Workflow, its job still showed `running`, and the Worker could make one more job, also `running`. The Workflow was no longer in the list of Workflows, and a read of it gave 404. Only a read of its instances still showed the jobs.
- After the delete of the container application, the Durable Object still accepted a start of a machine and said that it ran. No list showed it. The run did not check if a machine really started.
- A live Worker can write a new file between the last file delete and the bucket delete.
- A deploy after such a half delete fails: the Worker keeps the id of the deleted database (code 7404).

The disadvantage of Worker first: a run that stops after it has lost the Worker, which is the list of the parts. The next section has the way to find them again.

## Where the names of the parts are

Two reads of the Worker give all of them:

- `GET /workers/scripts/<name>/settings`, in `bindings`: the D1 id (`database_id`), the bucket (`bucket_name`), the Workflow (`workflow_name`), and the namespaces (`namespace_id`). A secret shows its name and never its value.
- `GET /workers/services/<name>`, in `default_environment.script.containers`: the name of the container application and the image with its repository. The id of the container application is the id of the `OwnerComputer` namespace.

The Worker names only the image of the last deploy. The registry keeps a tag for each earlier image, so delete all tags of the repository `<Worker name>-ownercomputer-chrome`.

When the Worker is gone:

- The Workflow still names it (`script_name`, with `script_deleted: true`).
- The container application is `<Worker name>-ownercomputer`, and the image repository is that name with `-chrome`.
- The D1 database and the bucket have only their names. Compare the full expected name. A prefix is not safe: `billy` is also the start of `billy-2-files`.

## Rules for a client

- **Lists come in pages.** With no `per_page`, a page has 10 Workflows (100 at most, else 400), 20 Durable Object namespaces, 20 files (1000 at most, with a `cursor`), and 100 databases. The registry catalog gives its next page in a `Link` header.
- **The job counts of a Workflow are late.** The counts in `instances` showed 1 `queued` for a job that ran, and later 0 for each status. Do not use them to decide that no job runs.
- **Status 200 is not success.** A file delete with a missing key gives 200 and `success: false`, and it still deletes the other keys of the call.
- **An empty list is not proof.** The list of AI Gateways gives 200 and no gateway, but a read of one gateway gives 403 with code 7028. The login has no permission for AI Gateway, and the list does not say so. So `./billy delete` must not say that no gateway exists.
- **The registry list is late.** A new tag was not in the catalog a few seconds after its push. A deleted tag was gone from the catalog at once, but `tags/list` still had it.
- **The usage of a bucket is late.** `/r2/buckets/<name>/usage` showed 0 files just after five uploads. Count the files with the list.
- **A bucket with files** gives 409 with code 10008.
- **A Worker that a different Worker uses** through a service binding is not deleted: 400 with code 10142, which names the other Worker. The run did not try `force=true`, and an Instance does not need it.
- **An image delete needs a registry login with `push`.** `POST /containers/registries/registry.cloudflare.com/credentials` gives a short login. With only `pull`, the delete gives 401.
- **A refused login.** A wrong token gives 400 with code 9106. An account or a product that the login cannot use gives 403 with code 10000.

### A running machine

After the Worker delete, the container application still showed 1 active machine. The machine stopped by itself 63 seconds after its start, at the inactivity timeout of 60 seconds that Billy sets. After a delete of the container application, no call shows its machines any more, so the time of their stop is not measured.

### A new deploy after a half delete

These facts are for setup ([#1240](https://github.com/kacperborowieckb/billy/issues/1240)):

- When a deleted Worker left its container application, a new deploy with the same name uploads the Worker and then fails at the container settings. The old application belongs to a namespace that is gone. Delete it, and the next deploy works.
- When the Worker is gone and the D1 database and the bucket stay, a deploy finds them by name and uses them again.
- A deploy that lost the network left a new Worker next to the old container application.

These facts are from the real runs of #1240 and #1241:

- `wrangler deploy --containers-rollout none` keeps the container of the Worker, also when the config has no `containers`.
- `wrangler deploy` accepts a finished image only with its digest (`registry.cloudflare.com/<account id>/<repository>@sha256:<digest>`), not with a tag. The `Docker-Content-Digest` header of the manifest gives the digest.
- `PATCH /workers/scripts/<name>/settings` drops the container from the metadata of the Worker. `PUT /workers/scripts/<name>/secrets` keeps it.
- After `wrangler rollback`, `PUT .../secrets` fails with code 10215 until a new version is deployed.

## Open question: the layers of a deleted image

An image delete removes the manifest. After it, the registry still had the layers (394 MB for the Chrome image). This does not prove that unused layers stay, because an image that was in the account before uses the same layers. `wrangler containers images delete` sends one more call for them, `PUT /v2/gc/layers`. That call has no name in it: it asks the registry to remove each layer of the **account** that no image uses.

This run did not send it, because the run could change only its own resources. So these points are not proven: that the login may send it, what it removes, and if Cloudflare removes such layers by itself.

For the same reason, the throwaway images left nothing extra behind.

The documentation gives no price for stored images and a limit of 50 GB for each account ([limits](https://developers.cloudflare.com/containers/platform-details/limits/), read on 2026-12-26).

The question for the repository owner before [#1236](https://github.com/kacperborowieckb/billy/issues/1236): may `./billy delete` send this call? Recommended: yes, after the last tag is deleted, because it is the same call that the `wrangler` command sends, and it removes only layers that no image uses. The other choice is to leave the layers and say so on the last screen. Until the owner decides, `./billy delete` does the second: the call works on the whole account, and the command removes only what it can tie to the Instance.

## Plan, R2, and subdomain

`GET /entitlements` and `GET /workers/subdomain` answer before a deploy, with the same login and with no change.

| What setup must know | Call | Normal account (recorded) | New account (not proven) |
| --- | --- | --- | --- |
| Workers Paid plan | `GET /entitlements`, `containers.enabled` | `true`, with the same edit time as the other limits of the paid plan | Expected `false`. The documentation gives Containers only on the paid plan |
| R2 is turned on | `GET /entitlements`, `r2.enabled` | `true` | Expected `false` |
| R2 is turned on | `GET /r2/buckets` | 200 with the buckets | Expected 403 with code 10042 ([error codes](https://developers.cloudflare.com/r2/api/error-codes/)) |
| `workers.dev` subdomain | `GET /workers/subdomain` | 200 with `subdomain` | Expected code 10007. `wrangler` reads this code as "no subdomain" |

Not useful: the login cannot read subscriptions or billing (403, code 10000), or API tokens (403, code 9109). `/workers/account-settings` and `/workers/standard/usage-model` answer `standard`, which does not name the plan.

Because the answers of a new account are not proven, setup must treat an unknown answer as "cannot tell", not as "missing", and go on to the real error of the deploy.

## The fake Cloudflare API

[`apps/agent/control/fake-cloudflare`](../../apps/agent/control/fake-cloudflare/fake-cloudflare.ts) answers with the recorded shapes and codes, and it needs no network. A test gives the accounts with their contents, and gives `fetch` of the fake to the code under test.

- `instanceContents` makes the parts of one Instance. Two calls with similar names, or with other buckets and Workers, make the foreign resources.
- `stopAfterChanges(n)` lets `n` more changes through, and then each request fails as a lost network. `continueAgain` ends this.
- `refuse(kind)` answers 403 (401 for an image) to one kind of change.
- `resourcesOf(account)` lists what is in the account, and `changes` lists each change in its order.

It has only the routes that a delete, a setup, and an update need. Each other path answers 404 with code 10404, or 401 in the registry, also when the real API has it: for example the instances of a Workflow or of a container application, and the usage of a bucket.

The settings of a Worker that an update keeps are proven for logs, a CPU limit, and smart placement. These answers have the shape of the [API types](https://github.com/cloudflare/cloudflare-typescript) and are not proven: `cache_options`, `streaming_tail_consumers`, `tail_consumers`, `logpush`, placement with `hint`, `region`, `host`, `hostname`, or `target`, and `previews_enabled` after a deploy. The real run read the lists of deployments and versions, newest first. The state "uploaded and not deployed" is not proven.

What it cannot prove: the late lists of the registry, the machine that stops by itself, `PUT /v2/gc/layers` (it answers 401), and each answer in `unproven-answers.ts`. The value `false` of the entitlements is also not proven. A refused change uses the recorded answer of a refused read, because the login of the run could make each change.
