import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import {
  refuseForgottenServices,
  servicesOfPage,
} from "../../src/billy-page/left-out-services.ts";
import type { ServiceLeftOut } from "../../src/billy-page/left-out-services.ts";
import type { DeclaredSource } from "../../src/billy-page/page-source.ts";
import { testMcpCatalogEntry } from "../../src/mcp/mcp-test-catalog.ts";

const calendar = {
  ...testMcpCatalogEntry(""),
  catalogId: "calendar",
  displayName: "Calendar",
  description: "Events",
};

const wiki = {
  ...calendar,
  catalogId: "wiki",
  displayName: "Wiki",
  description: "Pages and events",
};

const bothReady = {
  catalog: [calendar, wiki],
  states: new Map([
    ["calendar", "ready"],
    ["wiki", "ready"],
  ] as const),
};

const calendarSource: DeclaredSource = {
  kind: "service",
  name: "week",
  label: "Calendar",
  read: { connection: "calendar", tool: "list_events", arguments: {} },
  script: "",
};

const leftOut = (
  connection: string,
  because: ServiceLeftOut["because"] = "holds_nothing_for_this_page"
): ServiceLeftOut => ({ connection, because });

const isRefused = (sources: readonly DeclaredSource[]) =>
  Exit.isFailure(
    Effect.runSyncExit(
      refuseForgottenServices(bothReady, {
        sources,
        servicesLeftOut: [leftOut("wiki")],
        readByJob: ["calendar"],
      })
    )
  );

describe("the connected services that the look gets", () => {
  it("has a service of a source on the page, so no second service is asked for", () => {
    expect(
      servicesOfPage(bothReady, {
        sources: [calendarSource],
        servicesLeftOut: [leftOut("wiki")],
      })
    ).toEqual({
      onPage: ["Calendar"],
      notOnPage: [
        {
          service: "Wiki",
          holds: "Pages and events",
          because: "holds_nothing_for_this_page",
        },
      ],
    });
  });

  it("does not name a service whose read failed or that is not ready, because no repair can add it", () => {
    expect(
      servicesOfPage(
        { ...bothReady, states: new Map([["calendar", "ready"]] as const) },
        {
          sources: [],
          servicesLeftOut: [
            leftOut("calendar", "read_failed"),
            leftOut("wiki"),
          ],
        }
      )
    ).toEqual({ onPage: [], notOnPage: [] });
  });
});

describe("a service that only the job of the page read", () => {
  it("needs a source or a reason on a page with no research, because nothing on the page can hold it", () => {
    expect(isRefused([])).toBe(true);
  });

  it("can stand in the result of the research", () => {
    expect(
      isRefused([
        { kind: "research", name: "found", label: "Found", data: { days: 1 } },
      ])
    ).toBe(false);
  });
});
