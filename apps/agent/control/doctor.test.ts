import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  diagnose,
  isHealthy,
  operatorMetricsDatasetOf,
  renderDiagnosis,
} from "./doctor.ts";
import { readFrictionCounts } from "./friction-counts.ts";
import { readHitRate } from "./hit-rate.ts";
import { operatorMetricSourceOf } from "./operator-metric-query.ts";
import { wranglerConfigPath } from "./workspace.ts";

const secretValues = {
  MCP_SEALING_KEYS: "value-of-sealing-keys-5d1e",
  AI_GATEWAY_TOKEN: "value-of-ai-gateway-token-7f3a",
  OPERATOR_TOKEN: "value-of-operator-token-2b6c",
  TELEGRAM_BOT_TOKEN: "value-of-telegram-bot-token-91c2",
  TELEGRAM_WEBHOOK_SECRET: "value-of-telegram-webhook-secret-4e8d",
  OWNER_PROOF_TOKEN_KEY: "value-of-owner-proof-token-key-6a0f",
};

const instanceWith = ({
  config = readFileSync(wranglerConfigPath, "utf-8"),
  devVars,
}: {
  readonly config?: string;
  readonly devVars: Record<string, string>;
}) => {
  const directory = mkdtempSync(nodePath.join(tmpdir(), "agent-doctor-"));
  mkdirSync(nodePath.join(directory, "src"));
  writeFileSync(nodePath.join(directory, "src", "index.ts"), "");
  writeFileSync(nodePath.join(directory, "wrangler.jsonc"), config);
  writeFileSync(
    nodePath.join(directory, ".dev.vars"),
    Object.entries(devVars)
      .map(([name, value]) => `${name}=${value}`)
      .join("\n")
  );
  return nodePath.join(directory, "wrangler.jsonc");
};

describe("doctor", () => {
  it("reports a complete configuration as healthy without printing secret values", () => {
    const diagnosis = diagnose(instanceWith({ devVars: secretValues }));
    const report = renderDiagnosis(diagnosis);

    expect(isHealthy(diagnosis)).toBe(true);
    for (const [name, value] of Object.entries(secretValues)) {
      expect(report).toContain(`${name} is set`);
      expect(report).not.toContain(value);
    }
  });

  it("names each missing secret", () => {
    const diagnosis = diagnose(
      instanceWith({
        devVars: { TELEGRAM_BOT_TOKEN: secretValues.TELEGRAM_BOT_TOKEN },
      })
    );
    const report = renderDiagnosis(diagnosis);

    expect(isHealthy(diagnosis)).toBe(false);
    expect(report).toContain("TELEGRAM_BOT_TOKEN is set");
    expect(report).toContain("TELEGRAM_WEBHOOK_SECRET is missing");
    expect(report).toContain("AI_GATEWAY_TOKEN is missing");
    expect(report).toContain("OPERATOR_TOKEN is missing");
    expect(report).not.toContain(secretValues.TELEGRAM_BOT_TOKEN);
  });

  it.each([
    {
      name: "no Workers AI binding",
      change: ['"ai": { "binding": "AI" },', ""],
      line: "problem  Workers AI binding AI: not bound",
    },
    {
      name: "no Web Search provider",
      change: ['"WEB_SEARCH_PROVIDER": "ceramic",', ""],
      line: "problem  WEB_SEARCH_PROVIDER: missing or not one of ceramic, exa, linkup",
    },
    {
      name: "an unknown Web Search provider",
      change: [
        '"WEB_SEARCH_PROVIDER": "ceramic",',
        '"WEB_SEARCH_PROVIDER": "google",',
      ],
      line: "problem  WEB_SEARCH_PROVIDER: missing or not one of ceramic, exa, linkup",
    },
  ])("reports $name as a problem", ({ change: [from = "", to = ""], line }) => {
    const shipped = readFileSync(wranglerConfigPath, "utf-8");
    const config = shipped.replace(from, to);
    const diagnosis = diagnose(instanceWith({ config, devVars: secretValues }));

    expect(config).not.toBe(shipped);
    expect(isHealthy(diagnosis)).toBe(false);
    expect(renderDiagnosis(diagnosis)).toContain(line);
  });

  it("reports a Personal Agent without SQLite storage as a problem", () => {
    const config = readFileSync(wranglerConfigPath, "utf-8").replace(
      '"new_sqlite_classes"',
      '"new_classes"'
    );
    const diagnosis = diagnose(instanceWith({ config, devVars: secretValues }));

    expect(isHealthy(diagnosis)).toBe(false);
    expect(renderDiagnosis(diagnosis)).toContain(
      "problem  Durable Object PERSONAL_AGENT: PersonalAgent without a SQLite migration"
    );
  });
});

const metricAnswer = (rows: readonly object[]) =>
  Response.json({ meta: [], data: rows, rows: rows.length });

const hitRateOf = async (answer: Response) => {
  const requests: Request[] = [];
  const result = await Effect.runPromise(
    readHitRate(
      operatorMetricSourceOf(
        {
          CLOUDFLARE_ACCOUNT_ID: "account-1",
          CLOUDFLARE_API_TOKEN: "value-of-cloudflare-api-token-5d1e",
          CLOUDFLARE_API_BASE_URL: "https://cloudflare.fake/client/v4",
        },
        "assistant_operator_metrics",
        (input, init) => {
          requests.push(new Request(input, init));
          return Promise.resolve(answer);
        }
      )
    )
  );
  const diagnosis = {
    ...diagnose(instanceWith({ devVars: secretValues })),
    hitRate: result,
  };
  return { requests, diagnosis, report: renderDiagnosis(diagnosis) };
};

describe("doctor Hit Rate check", () => {
  it("passes when both step groups are above their limits, and counts only calls with no planned miss", async () => {
    const { requests, diagnosis, report } = await hitRateOf(
      metricAnswer([
        { step_group: "in_turn", input_tokens: 10_000, cached_tokens: 9500 },
        {
          step_group: "cross_turn",
          input_tokens: "8000",
          cached_tokens: "7200",
        },
      ])
    );

    expect(isHealthy(diagnosis)).toBe(true);
    expect(report).toContain(
      "ok       Step 2 and later: 95.0% of 10000 input tokens (limit 90.0%)"
    );
    expect(report).toContain(
      "ok       Step 1 inside 60 minutes: 90.0% of 8000 input tokens (limit 80.0%)"
    );
    const [request] = requests;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe(
      "https://cloudflare.fake/client/v4/accounts/account-1/analytics_engine/sql"
    );
    expect(request?.headers.get("Authorization")).toBe(
      "Bearer value-of-cloudflare-api-token-5d1e"
    );
    const query = (await request?.text()) ?? "";
    expect(query).toContain("FROM assistant_operator_metrics");
    expect(query).toContain("blob1 = 'model_step'");
    expect(query).toContain("blob2 = 'none'");
    expect(query).toMatch(/ FORMAT JSON$/u);
    expect(query).toContain(
      "blob6 IN ('reply', 'scheduled_task', 'proactive')"
    );
    expect(query).toContain("INTERVAL '24' HOUR");
    expect(query).toContain("double9 >= 0 AND double9 <= 60");
    expect(report).not.toContain("value-of-cloudflare-api-token-5d1e");
  });

  it("fails when step 2 and later is below 90%", async () => {
    const { diagnosis, report } = await hitRateOf(
      metricAnswer([
        { step_group: "in_turn", input_tokens: 10_000, cached_tokens: 8999 },
        { step_group: "cross_turn", input_tokens: 1000, cached_tokens: 900 },
      ])
    );

    expect(isHealthy(diagnosis)).toBe(false);
    expect(report).toContain(
      "problem  Step 2 and later: 90.0% of 10000 input tokens (limit 90.0%)"
    );
    expect(report).toContain("Result: problems found");
  });

  it("fails when step 1 inside 60 minutes is below 80%", async () => {
    const { diagnosis, report } = await hitRateOf(
      metricAnswer([
        { step_group: "in_turn", input_tokens: 1000, cached_tokens: 1000 },
        { step_group: "cross_turn", input_tokens: 1000, cached_tokens: 790 },
      ])
    );

    expect(isHealthy(diagnosis)).toBe(false);
    expect(report).toContain(
      "problem  Step 1 inside 60 minutes: 79.0% of 1000 input tokens (limit 80.0%)"
    );
  });

  it("passes a step group with no calls", async () => {
    const { diagnosis, report } = await hitRateOf(metricAnswer([]));

    expect(isHealthy(diagnosis)).toBe(true);
    expect(report).toContain("ok       Step 2 and later: no calls");
  });

  it("fails when the metric cannot be read", async () => {
    const { diagnosis, report } = await hitRateOf(
      new Response("forbidden", { status: 403 })
    );

    expect(isHealthy(diagnosis)).toBe(false);
    expect(report).toContain(
      "problem  The Operator metric could not be read: HTTP 403"
    );
  });

  it("skips the check without Cloudflare credentials", async () => {
    const hitRate = await Effect.runPromise(
      readHitRate(operatorMetricSourceOf({}, "assistant_operator_metrics"))
    );
    const diagnosis = {
      ...diagnose(instanceWith({ devVars: secretValues })),
      hitRate,
    };

    expect(isHealthy(diagnosis)).toBe(true);
    expect(renderDiagnosis(diagnosis)).toContain(
      "skipped  Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN"
    );
  });

  it.each([
    {
      name: "an API address with plain http",
      environment: {
        CLOUDFLARE_API_BASE_URL: "http://cloudflare.example/client/v4",
      },
      dataset: "assistant_operator_metrics",
      reason: "CLOUDFLARE_API_BASE_URL must use https",
    },
    {
      name: "a binding with no dataset",
      environment: {},
      dataset: undefined,
      reason: "the OPERATOR_METRICS binding in wrangler.jsonc has no dataset",
    },
  ])(
    "fails with no request for $name",
    async ({ environment, dataset, reason }) => {
      const requests: Request[] = [];
      const hitRate = await Effect.runPromise(
        readHitRate(
          operatorMetricSourceOf(
            {
              CLOUDFLARE_ACCOUNT_ID: "account-1",
              CLOUDFLARE_API_TOKEN: "value-of-cloudflare-api-token-5d1e",
              ...environment,
            },
            dataset,
            (input, init) => {
              requests.push(new Request(input, init));
              return Promise.resolve(metricAnswer([]));
            }
          )
        )
      );
      const diagnosis = {
        ...diagnose(instanceWith({ devVars: secretValues })),
        hitRate,
      };

      expect(requests).toEqual([]);
      expect(isHealthy(diagnosis)).toBe(false);
      expect(renderDiagnosis(diagnosis)).toContain(
        `problem  The Operator metric could not be read: ${reason}`
      );
    }
  );

  it("reads the dataset of the Operator metric from the Wrangler config", () => {
    expect(operatorMetricsDatasetOf(wranglerConfigPath)).toBe(
      "assistant_operator_metrics"
    );
  });
});

const frictionCountsOf = async (answer: Response) => {
  const requests: Request[] = [];
  const frictionCounts = await Effect.runPromise(
    readFrictionCounts(
      operatorMetricSourceOf(
        {
          CLOUDFLARE_ACCOUNT_ID: "account-1",
          CLOUDFLARE_API_TOKEN: "value-of-cloudflare-api-token-5d1e",
          CLOUDFLARE_API_BASE_URL: "https://cloudflare.fake/client/v4",
        },
        "assistant_operator_metrics",
        (input, init) => {
          requests.push(new Request(input, init));
          return Promise.resolve(answer);
        }
      )
    )
  );
  const diagnosis = {
    ...diagnose(instanceWith({ devVars: secretValues })),
    frictionCounts,
  };
  return { requests, diagnosis, report: renderDiagnosis(diagnosis) };
};

const tapsRow = (
  week: string,
  ownerId: string,
  [kind, result, path, points]: readonly [
    string,
    string,
    string,
    number | string,
  ]
) => ({ owner_id: ownerId, week, kind, result, path, points });

describe("doctor Approval taps", () => {
  it("shows the taps and the share of approvals for each Owner and week, newest week first", async () => {
    const earlier = "2026-11-23 00:00:00";
    const later = "2026-11-30 00:00:00";
    const { requests, diagnosis, report } = await frictionCountsOf(
      metricAnswer([
        tapsRow(earlier, "owner-1", [
          "approval_answer",
          "approved",
          "button",
          1,
        ]),
        tapsRow(later, "owner-2", ["untapped_call", "ran", "auto_review", "3"]),
        tapsRow(later, "owner-1", ["approval_answer", "rejected", "button", 1]),
        tapsRow(later, "owner-1", ["untapped_call", "ran", "risk_class", 40]),
        tapsRow(later, "owner-1", ["approval_answer", "expired", "expiry", 4]),
        tapsRow(later, "owner-1", [
          "approval_answer",
          "approved",
          "button",
          "5",
        ]),
        tapsRow(later, "owner-1", ["receipt_item", "done", "", 7]),
        tapsRow(later, "owner-1", ["receipt_item", "saved", "", "2"]),
        tapsRow(later, "owner-1", ["receipt_item", "undone", "", 1]),
        tapsRow(later, "owner-1", ["undo", "undone", "", 1]),
        tapsRow(later, "owner-1", ["denied_call", "denied", "blocked_tool", 3]),
        tapsRow(earlier, "owner-1", ["receipt_item", "not_done", "", 1]),
      ])
    );

    expect(isHealthy(diagnosis)).toBe(true);
    expect(report).toContain(
      [
        "Approval taps, Receipt items, undos, and denied calls (Operator metric, per Owner and week from Monday 00:00 UTC, last 4 weeks)",
        "  week of 2026-11-30, Owner owner-1: 6 Approval taps, 83.3% approved",
        "    approval_answer: approved by button 5, expired by expiry 4, rejected by button 1",
        "    untapped_call: ran by risk_class 40",
        "    denied_call: denied by blocked_tool 3",
        "    receipt_item: done 7, saved 2, undone 1",
        "    undo: undone 1",
        "  week of 2026-11-30, Owner owner-2: 0 Approval taps",
        "    untapped_call: ran by auto_review 3",
        "  week of 2026-11-23, Owner owner-1: 1 Approval taps, 100.0% approved",
        "    approval_answer: approved by button 1",
        "    receipt_item: not_done 1",
      ].join("\n")
    );
    const query = (await requests[0]?.text()) ?? "";
    expect(query).toContain("SUM(_sample_interval) AS points");
    expect(query).toMatch(/ FORMAT JSON$/u);
    expect(query).toContain("toStartOfWeek(timestamp) AS week");
    expect(query).toContain(
      "blob1 IN ('approval_answer', 'untapped_call', 'denied_call', 'receipt_item', 'undo')"
    );
    expect(query).toContain("INTERVAL '21' DAY");
    expect(report).not.toContain("value-of-cloudflare-api-token-5d1e");
  });

  it("says when there are no data points", async () => {
    const { diagnosis, report } = await frictionCountsOf(metricAnswer([]));

    expect(isHealthy(diagnosis)).toBe(true);
    expect(report).toContain("no friction data points");
  });

  it("fails when the metric cannot be read", async () => {
    const { diagnosis, report } = await frictionCountsOf(
      new Response("forbidden", { status: 403 })
    );

    expect(isHealthy(diagnosis)).toBe(false);
    expect(report).toContain(
      "problem  The Operator metric could not be read: HTTP 403"
    );
  });

  it("skips the section without Cloudflare credentials", async () => {
    const frictionCounts = await Effect.runPromise(
      readFrictionCounts(
        operatorMetricSourceOf({}, "assistant_operator_metrics")
      )
    );
    const diagnosis = {
      ...diagnose(instanceWith({ devVars: secretValues })),
      frictionCounts,
    };

    expect(isHealthy(diagnosis)).toBe(true);
    expect(renderDiagnosis(diagnosis)).toContain(
      "skipped  Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN"
    );
  });
});
