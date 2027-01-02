import type { Moment, OpenedLabRun } from "../../../src/lab/lab-run-schema.ts";
import type {
  InexactPart,
  KeptMoment,
  KeptMoments,
  ListedMoment,
  PlannedMoment,
  TryModels,
  TryPlan,
  TryProgress,
  TryRequest,
  Variant,
} from "../../../src/lab/try-schema.ts";
import {
  button,
  costText,
  element,
  errorText,
  folded,
  labelled,
  localTime,
  markLine,
  paragraph,
  textBlock,
  unfolded,
  wordsOf,
} from "./dom.ts";
import { readFromLab, sendToLab } from "./lab-api.ts";
import { momentOfStep } from "./moment-of-step.ts";
import { momentElement, partMarkTexts } from "./moment-part.ts";
import { runQueryOf } from "./run-address.ts";
import type { RunPlace } from "./run-address.ts";
import { resultsElement } from "./try-results.ts";
import { variantForm } from "./variant-form.ts";
import type { LabView } from "./view.ts";

interface TriedMoment {
  readonly name: string;
  readonly kind: string;
  readonly note: string;
  readonly keptId: string | null;
  readonly moment: Moment;
  readonly variant: Variant | null;
}

const progressPauseMillis = 700;

const dayMillis = 24 * 60 * 60 * 1000;

const ageText = (keptAt: string) => {
  const days = Math.floor((Date.now() - Date.parse(keptAt)) / dayMillis);
  return days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} old`;
};

const momentLink = (id: string, name: string) =>
  element("a", { href: `#/try/kept/${id}` }, name);

const keptRow = ({ id, kept }: ListedMoment) => {
  const row = element(
    "tr",
    {},
    element(
      "td",
      {},
      kept === null
        ? "This version of the Lab cannot read it."
        : momentLink(id, kept.name)
    ),
    element("td", {}, kept === null ? "" : wordsOf(kept.kind)),
    element("td", {}, kept?.note ?? ""),
    element(
      "td",
      { className: "short" },
      kept === null ? "" : `${localTime(kept.keptAt)}, ${ageText(kept.keptAt)}`
    ),
    element(
      "td",
      {},
      button("Delete", async () => {
        await sendToLab("/api/delete-moment", { id });
        row.remove();
      })
    )
  );
  return row;
};

const keptListElement = ({ folder, moments }: KeptMoments) =>
  element(
    "section",
    {},
    element("h1", {}, "Kept Moments"),
    paragraph(
      "To try something, open a run in Runs, and press the link at one of its steps. Or open a kept Moment."
    ),
    markLine(
      `Forget does not reach a kept Moment. It stays in ${folder} until you delete it here.`
    ),
    moments.length === 0
      ? paragraph("You kept no Moment yet.", "quiet")
      : element(
          "table",
          {},
          element(
            "tr",
            {},
            ...["Name", "Kind", "Note", "Kept", ""].map((title) =>
              element("th", {}, title)
            )
          ),
          ...moments.map(keptRow)
        )
  );

const inexactElements = (parts: readonly InexactPart[]) =>
  parts.length === 0
    ? []
    : [
        markLine(
          "This Moment is not exact, so its result can differ from the real run:"
        ),
        ...parts.map(({ part, mark }) =>
          markLine(`${part}: ${partMarkTexts[mark]}`)
        ),
      ];

const plannedMomentElement = ({ name, inexactParts, diff }: PlannedMoment) =>
  element(
    "div",
    {},
    element("h3", {}, name),
    ...inexactElements(inexactParts),
    ...(diff === ""
      ? [paragraph("The Variant changes nothing in this Moment.")]
      : [
          unfolded("Change of the request", textBlock(diff)),
          button("Copy the change", () => navigator.clipboard.writeText(diff)),
        ])
  );

const followTry = async (
  { id, moments }: TryPlan,
  { isFake }: TryModels,
  place: HTMLElement
) => {
  const results = element("div");
  const stop = button("Stop the calls that did not start", async () => {
    await sendToLab("/api/try-stop", { id });
  });
  place.replaceChildren(stop, results);
  let shownRuns = -1;
  const showProgress = async () => {
    const progress = await readFromLab<TryProgress>("/api/try", { id });
    const hasEnded =
      progress.state === "finished" || progress.state === "stopped";
    if (hasEnded || progress.runs.length !== shownRuns) {
      shownRuns = progress.runs.length;
      results.replaceChildren(resultsElement(progress, moments, isFake));
    }
    if (hasEnded) {
      stop.remove();
    } else if (results.isConnected) {
      setTimeout(showNextProgress, progressPauseMillis);
    }
  };
  const showNextProgress = async () => {
    try {
      await showProgress();
    } catch (error) {
      results.append(markLine(errorText(error)));
    }
  };
  await showProgress();
};

const planElement = (plan: TryPlan, models: TryModels, place: HTMLElement) =>
  element(
    "section",
    { className: "step" },
    element("h2", {}, "Before the start"),
    ...plan.moments.map(plannedMomentElement),
    paragraph(
      `${plan.runs} runs with at most ${plan.highestModelCalls} model calls. Estimated highest cost: ${costText(plan.highestCostUsd)}.${models.isFake ? " This Lab uses the fake model, so it costs nothing." : ""}`
    ),
    button(
      models.isFake
        ? `Start ${plan.runs} runs on the fake model`
        : `Start ${plan.runs} runs and pay for them`,
      async () => {
        await sendToLab("/api/try-start", { id: plan.id });
        await followTry(plan, models, place);
      }
    )
  );

const keepElement = (tried: TriedMoment, variant: () => Variant) => {
  const name = element("input");
  name.value = tried.keptId === null ? "" : tried.name;
  const note = element("textarea");
  note.rows = 2;
  note.value = tried.note;
  const answer = element("p");
  return folded(
    "Keep this Moment with its Variant",
    paragraph(
      "It stays on this machine until you delete it. Forget does not reach it.",
      "quiet"
    ),
    labelled("Name", name),
    labelled("Note: what Billy must do here", note),
    button("Keep", async () => {
      const { id } = await sendToLab<{ readonly id: string }>(
        "/api/keep-moment",
        {
          name: name.value.trim(),
          note: note.value,
          kind: tried.kind,
          moment: tried.moment,
          variant: variant(),
        }
      );
      answer.replaceChildren("Kept as ", momentLink(id, name.value));
    }),
    answer
  );
};

const otherMomentsPart = (tried: TriedMoment, { moments }: KeptMoments) => {
  const others = moments.flatMap(({ id, kept }) =>
    kept !== null && kept.kind === tried.kind && id !== tried.keptId
      ? [{ id, name: kept.name, box: element("input") }]
      : []
  );
  for (const { box } of others) {
    box.type = "checkbox";
  }
  return {
    elements:
      others.length === 0
        ? []
        : [
            element("h3", {}, "Use the Variant also on these kept Moments"),
            element(
              "div",
              { className: "fields" },
              ...others.map(({ name, box }) => labelled(name, box))
            ),
          ],
    picked: () =>
      Promise.all(
        others
          .filter(({ box }) => box.checked)
          .map(async ({ id }) => {
            const { name, kind, moment } = await readFromLab<KeptMoment>(
              "/api/kept-moment",
              { id }
            );
            return { name, kind, moment };
          })
      ),
  };
};

const tryElement = (
  tried: TriedMoment,
  models: TryModels,
  kept: KeptMoments
) => {
  const { name, kind, moment } = tried;
  const form = variantForm(moment, models, tried.variant);
  const others = otherMomentsPart(tried, kept);
  const runs = element("input");
  runs.type = "number";
  runs.min = "1";
  runs.value = "3";
  const place = element("div");
  const showPlan = async () => {
    const plan = await sendToLab<TryPlan>("/api/try-plan", {
      moments: [{ name, kind, moment }, ...(await others.picked())],
      variant: form.variant(),
      namedModels: form.namedModels(),
      runsPerSide: Number(runs.value),
    } satisfies TryRequest);
    place.replaceChildren(planElement(plan, models, place));
  };
  return element(
    "article",
    {},
    element("p", {}, element("a", { href: "#/try" }, "Kept Moments")),
    element("h1", {}, `Try: ${name}`),
    paragraph(
      "A try asks the model again. No tool runs, and nothing changes in an Instance."
    ),
    ...(tried.note === "" ? [] : [paragraph(`Note: ${tried.note}`)]),
    folded("The Moment as sent", momentElement(moment)),
    form.element,
    keepElement(tried, form.variant),
    element("h2", {}, "Runs"),
    ...others.elements,
    element(
      "div",
      { className: "fields" },
      labelled("Runs for each side", runs),
      button("Show the calls and the cost", showPlan)
    ),
    place
  );
};

const momentOfRun = async (
  place: RunPlace,
  step: number
): Promise<TriedMoment> => {
  const { run, request, steps } = await readFromLab<OpenedLabRun>(
    "/api/run",
    runQueryOf(place)
  );
  if (request.state !== "kept") {
    throw new Error("This run has no kept request, so the Lab cannot try it.");
  }
  return {
    name: `${wordsOf(run.kind)} of ${localTime(run.recordedAt)}, step ${step}`,
    kind: run.kind,
    note: "",
    keptId: null,
    moment: momentOfStep(request.moment, steps, step),
    variant: null,
  };
};

const keptMomentOf = async (id: string): Promise<TriedMoment> => ({
  ...(await readFromLab<KeptMoment>("/api/kept-moment", { id })),
  keptId: id,
});

export const tryView: LabView = {
  id: "try",
  title: "Try",
  open: async ([source, id = "", step = "1", ownerId]) => {
    const kept = await readFromLab<KeptMoments>("/api/kept-moments");
    if (source === undefined || source === "") {
      return keptListElement(kept);
    }
    const [models, tried] = await Promise.all([
      readFromLab<TryModels>("/api/try-models"),
      source === "kept"
        ? keptMomentOf(id)
        : momentOfRun({ runId: id, ownerId }, Number(step)),
    ]);
    return tryElement(tried, models, kept);
  },
};
