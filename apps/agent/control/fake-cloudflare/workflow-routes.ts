import type { FakeWorkflow } from "./account-contents.ts";
import {
  accept,
  decline,
  numberParameter,
  pageOf,
  refusals,
} from "./answers.ts";
import { fakeUuid } from "./fake-ids.ts";
import type { Route, RouteCall } from "./route.ts";

const largestPage = 100;

const shownWorkflow = (workflow: FakeWorkflow) => ({
  name: workflow.name,
  id: fakeUuid(workflow.name),
  script_name: workflow.workerName,
  class_name: workflow.className,
  ...(workflow.isWorkerDeleted ? { script_deleted: true } : {}),
  instances: { queued: 0, running: workflow.runningJobs, terminated: 0 },
});

const withWorkflow =
  (answer: (workflow: FakeWorkflow, call: RouteCall) => Response) =>
  (call: RouteCall) => {
    const workflow = call.account.contents.workflows.find(
      ({ name }) => name === call.name
    );
    return workflow === undefined
      ? decline(refusals.workflowMissing)
      : answer(workflow, call);
  };

export const workflowRoutes: readonly Route[] = [
  {
    method: "GET",
    path: /^workflows$/u,
    answer: ({ account, url }) => {
      if (numberParameter(url, "per_page", 10) > largestPage) {
        return decline(refusals.workflowPageTooLarge);
      }
      const { shown, info } = pageOf(account.contents.workflows, url, 10);
      return accept(shown.map(shownWorkflow), info);
    },
  },
  {
    method: "GET",
    path: /^workflows\/(?<name>[^/]+)$/u,
    answer: withWorkflow((workflow) => accept(shownWorkflow(workflow))),
  },
  {
    method: "DELETE",
    path: /^workflows\/(?<name>[^/]+)$/u,
    changes: "workflow",
    answer: withWorkflow(({ name }, { account: { contents }, change }) => {
      change(name, {
        ...contents,
        workflows: contents.workflows.filter(
          (workflow) => workflow.name !== name
        ),
      });
      return accept({ status: "ok" });
    }),
  },
];
