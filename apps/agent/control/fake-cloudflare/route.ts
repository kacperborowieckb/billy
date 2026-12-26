import type { FakeAccount } from "./account.ts";

export type ChangeKind =
  | "worker"
  | "worker-secret"
  | "workflow"
  | "container-application"
  | "machine-snapshot"
  | "image"
  | "d1-database"
  | "r2-files"
  | "r2-bucket";

export interface RouteCall {
  readonly account: FakeAccount;
  readonly url: URL;
  readonly reference: string;
  readonly body: unknown;
}

export interface ChangeCall extends RouteCall {
  readonly change: (
    resource: string,
    contents: FakeAccount["contents"]
  ) => void;
}

interface ReadRoute {
  readonly method: "GET" | "HEAD" | "POST";
  readonly path: RegExp;
  readonly answer: (call: RouteCall) => Response;
}

interface ChangeRoute {
  readonly method: "DELETE" | "POST" | "PUT";
  readonly path: RegExp;
  readonly changes: ChangeKind;
  readonly answer: (call: ChangeCall) => Response;
}

export type Route = ReadRoute | ChangeRoute;

export const whenFound =
  <Item>(
    find: (call: RouteCall) => Item | undefined,
    answerMissing: (call: RouteCall) => Response
  ) =>
  <Call extends RouteCall>(answer: (item: Item, call: Call) => Response) =>
  (call: Call) => {
    const item = find(call);
    return item === undefined ? answerMissing(call) : answer(item, call);
  };
