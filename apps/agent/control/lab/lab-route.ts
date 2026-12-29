import type { OperatorInstance } from "../operator-request.ts";

export interface LabInstance extends OperatorInstance {
  readonly ownerId: string;
}

export interface LabAnswer {
  readonly status: number;
  readonly json: string;
}

export type LabRoute = (
  instance: LabInstance,
  query: URLSearchParams,
  body: string
) => Promise<LabAnswer>;

export type LabRoutes = Readonly<
  Record<`${"GET" | "POST"} /api/${string}`, LabRoute>
>;
