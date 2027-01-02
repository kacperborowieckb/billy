import type { LabRun, LabRunList } from "../../../src/lab/lab-run-schema.ts";
import { costText, element, localTime, paragraph, wordsOf } from "./dom.ts";
import { readFromLab } from "./lab-api.ts";
import { runAddressOf } from "./run-address.ts";
import { openRunPage } from "./run-page.ts";
import type { LabView } from "./view.ts";

const filterNames = ["kind", "outcome", "tool"] as const;

type FilterName = (typeof filterNames)[number];

const valuesOf: Readonly<
  Record<FilterName, (run: LabRun) => readonly string[]>
> = {
  kind: ({ kind }) => [kind],
  outcome: ({ outcome }) => [outcome],
  tool: ({ tools }) => tools,
};

const picked = new Map<FilterName, string>();

const passesFilters = (run: LabRun) =>
  filterNames.every((name) => {
    const value = picked.get(name);
    return value === undefined || valuesOf[name](run).includes(value);
  });

const filterElement = (
  name: FilterName,
  runs: readonly LabRun[],
  onPick: () => void
) => {
  const select = element("select");
  const values = new Set(runs.flatMap(valuesOf[name]));
  const current = picked.get(name);
  if (current !== undefined) {
    values.add(current);
  }
  select.append(
    new Option("all", ""),
    ...[...values].toSorted().map((value) => new Option(wordsOf(value), value))
  );
  select.value = current ?? "";
  select.addEventListener("change", () => {
    if (select.value === "") {
      picked.delete(name);
    } else {
      picked.set(name, select.value);
    }
    onPick();
  });
  return element("label", {}, `${wordsOf(name)} `, select);
};

const rowOf = (run: LabRun) =>
  element(
    "tr",
    {},
    element(
      "td",
      { className: "short" },
      element(
        "a",
        { href: runAddressOf({ runId: run.id }) },
        localTime(run.recordedAt)
      )
    ),
    element("td", {}, wordsOf(run.kind)),
    element(
      "td",
      { className: `outcome-${run.outcome}` },
      wordsOf(run.outcome)
    ),
    element("td", {}, run.reason ?? ""),
    element("td", {}, run.tools.join(", ")),
    element(
      "td",
      { className: "short" },
      run.costUsd === null ? "" : costText(run.costUsd)
    )
  );

const tableOf = (runs: readonly LabRun[]) =>
  element(
    "table",
    {},
    element(
      "thead",
      {},
      element(
        "tr",
        {},
        ...["Time", "Kind", "Outcome", "Reason", "Tools", "Cost"].map((title) =>
          element("th", {}, title)
        )
      )
    ),
    element("tbody", {}, ...runs.map(rowOf))
  );

const withOlder = ({ runs }: LabRunList, older: LabRunList): LabRunList => {
  const known = new Set(runs.map(({ id }) => id));
  return {
    runs: [...runs, ...older.runs.filter(({ id }) => !known.has(id))],
    hasOlder: older.hasOlder,
  };
};

const loadedText = ({ runs, hasOlder }: LabRunList, shown: number) =>
  `${shown} of ${runs.length} loaded runs.${hasOlder ? " The filters look only at the loaded runs." : " There are no older runs."}`;

const listElement = (first: LabRunList) => {
  const page = element("section");
  let list = first;
  const show = () => {
    const shown = list.runs.filter(passesFilters);
    page.replaceChildren(
      element("h1", {}, "Runs"),
      element(
        "div",
        { className: "filters" },
        ...filterNames.map((name) => filterElement(name, list.runs, show))
      ),
      paragraph(loadedText(list, shown.length), "quiet"),
      tableOf(shown),
      ...(list.hasOlder ? [olderButton()] : [])
    );
  };
  const loadOlder = async (button: HTMLButtonElement) => {
    button.disabled = true;
    const until = list.runs.at(-1)?.recordedAt;
    try {
      const older = await readFromLab<LabRunList>(
        "/api/runs",
        until === undefined ? {} : { until }
      );
      list = withOlder(list, older);
      show();
    } catch (error) {
      button.disabled = false;
      button.after(paragraph(String(error), "mark"));
    }
  };
  const olderButton = () => {
    const button = element("button", {}, "Load older runs");
    button.addEventListener("click", () => loadOlder(button));
    return button;
  };
  show();
  return page;
};

export const runsView: LabView = {
  id: "runs",
  title: "Runs",
  open: async ([runId, ownerId]) =>
    runId === undefined
      ? listElement(await readFromLab<LabRunList>("/api/runs"))
      : await openRunPage({ runId, ownerId }),
};
