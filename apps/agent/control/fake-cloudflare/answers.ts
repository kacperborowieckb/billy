export interface Refusal {
  readonly status: number;
  readonly code: number;
  readonly message: string;
}

export const answerJson = (body: unknown, status = 200) =>
  Response.json(body, { status });

export const accept = (result: unknown, resultInfo?: unknown) =>
  answerJson({
    success: true,
    errors: [],
    messages: [],
    result,
    ...(resultInfo === undefined ? {} : { result_info: resultInfo }),
  });

export const decline = (
  { status, code, message }: Refusal,
  repeated = 1
): Response =>
  answerJson(
    {
      success: false,
      errors: Array.from({ length: repeated }, () => ({ code, message })),
      messages: [],
      result: null,
    },
    status
  );

export const refusals = {
  wrongToken: {
    status: 400,
    code: 9106,
    message: "Authentication failed (status: 400)",
  },
  wrongModelToken: {
    status: 401,
    code: 10_000,
    message: "Authentication error",
  },
  noPermission: { status: 403, code: 10_000, message: "Authentication error" },
  noRoute: { status: 404, code: 10_404, message: "No route for that URI" },
  workerMissing: {
    status: 404,
    code: 10_007,
    message: "This Worker does not exist on your account.",
  },
  workflowMissing: {
    status: 404,
    code: 10_200,
    message: "workflows.api.error.workflow.not_found",
  },
  workflowPageTooLarge: {
    status: 400,
    code: 10_002,
    message: "workflows.api.error.body",
  },
  applicationMissing: {
    status: 404,
    code: 1609,
    message: '{"error":"APPLICATION_NOT_FOUND"}',
  },
  snapshotMissing: {
    status: 404,
    code: 1000,
    message: '{"error":"SNAPSHOT_NOT_FOUND"}',
  },
  bucketMissing: {
    status: 404,
    code: 10_006,
    message: "The specified bucket does not exist.",
  },
  bucketExists: {
    status: 409,
    code: 10_004,
    message: "The bucket you tried to create already exists, and you own it.",
  },
  databaseExists: {
    status: 400,
    code: 7502,
    message: "A database with that name already exists",
  },
  tableMissing: {
    status: 400,
    code: 7500,
    message: "no such table: owners: SQLITE_ERROR",
  },
  fileMissing: {
    status: 200,
    code: 10_007,
    message: "The specified key does not exist.",
  },
  fileCountOutOfRange: {
    status: 400,
    code: 10_027,
    message:
      "The number of keys in the request must be between 1 and 1000 inclusive.",
  },
  filePageTooLarge: {
    status: 400,
    code: 10_029,
    message: "per_page must be between 0 and 1000",
  },
} as const satisfies Record<string, Refusal>;

export const numberParameter = (url: URL, name: string, fallback: number) =>
  Number(url.searchParams.get(name) ?? fallback);

export const pageOf = <Item>(
  items: readonly Item[],
  url: URL,
  defaultPerPage: number
) => {
  const page = numberParameter(url, "page", 1);
  const perPage = numberParameter(url, "per_page", defaultPerPage);
  const shown = items.slice((page - 1) * perPage, page * perPage);
  return {
    shown,
    info: {
      count: shown.length,
      page,
      per_page: perPage,
      total_count: items.length,
    },
  };
};

export const cursorPageOf = <Item>(
  items: readonly Item[],
  url: URL,
  perPage: number
) => {
  const start = numberParameter(url, "cursor", 0);
  const end = start + perPage;
  return {
    shown: items.slice(start, end),
    nextCursor: end < items.length ? String(end) : undefined,
  };
};
