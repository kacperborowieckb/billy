import type { FakeAccount } from "./account.ts";

export type ChangeKind =
  | "worker"
  | "workflow"
  | "container-application"
  | "image"
  | "d1-database"
  | "r2-files"
  | "r2-bucket";

export interface RouteCall {
  readonly account: FakeAccount;
  readonly url: URL;
  readonly name: string;
  readonly body: unknown;
  readonly change: (step: string, contents: FakeAccount["contents"]) => void;
}

export interface Route {
  readonly method: "DELETE" | "GET" | "HEAD" | "POST";
  readonly path: RegExp;
  readonly changes?: ChangeKind;
  readonly answer: (call: RouteCall) => Response;
}
