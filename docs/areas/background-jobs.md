# Background Jobs

The Instance has no Workflow binding, job store, job tool, or Job Turn. One part is built: a caller outside the Personal Agent can run the model step loop while each tool call runs in the Personal Agent, through the [Tool Host](approvals-and-trust.md#the-tool-host).

The accepted design is [decision 0108](../decisions/0108-background-job.md), spec [#768](https://github.com/kacperborowieckb/billy/issues/768). It plans the first Workflow binding of an Instance. Terms follow [CONTEXT.md](../../CONTEXT.md): Background Job, Job Turn, Job Turn tool set, and job notepad.

Each ticket of #768 adds here the rules that it builds.

## Why

- Long work must not block the chat, and a Workflow keeps checkpoints and waits with no compute ([0008](../decisions/0008-workers-paid-plan.md), [0108](../decisions/0108-background-job.md)).
