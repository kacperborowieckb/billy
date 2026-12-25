import { Array as Arr, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { RunTaint } from "../code-mode/script-taint.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { drawPicture } from "./draw-page.ts";
import type { DrawPageServices, PageOnPhone } from "./draw-page.ts";
import type { ServicesOfPage } from "./left-out-services.ts";
import type { LookAtPage } from "./look-at-page.ts";
import { phoneScreen } from "./page-pictures.ts";
import type { PageScreen } from "./page-pictures.ts";
import { refused } from "./page-refused.ts";
import { recordIdsOfParts, taintOfParts, textForModel } from "./page-taint.ts";
import type { PageValue } from "./page-value.ts";
import type { PageSourceServices } from "./read-page-source.ts";
import type { RefusedLooks } from "./refused-looks.ts";

const screensDrawnAtOnce = 3;

export interface LookServices extends Omit<DrawPageServices, "behavior"> {
  readonly lookAtPage: LookAtPage;
  readonly refusedLooks: RefusedLooks;
  readonly sources: Pick<
    PageSourceServices,
    "ownerTimeZone" | "reachedCostLimit"
  >;
  readonly behavior: DrawPageServices["behavior"] &
    Pick<BehaviorConfig, "maxPagePhoneScreens" | "maxPageRepairsPerRun">;
}

export interface LookingRun extends RunTaint {
  readonly eventId: string;
  readonly deadlineAtMillis: number | undefined;
  readonly research: { readonly jobId: string } | undefined;
  readonly ownerWords: string | undefined;
}

const noPage = (reason: string) =>
  new ToolFailed({
    message: `Nothing is stored, and the Owner gets no card. ${reason} Do not make the page again now. Give the answer in another form, such as text, and say in one short sentence that this try of the page did not work and why. Do not say that a page cannot show it.`,
  });

const repairsEnded = noPage(
  "The page still had problems after the last repair that is allowed."
);

const notSeen = noPage(
  "Its picture could not be checked, and the Owner gets no page that nobody looked at."
);

const stopAtCostLimit = Effect.fnUntraced(function* stopAtCostLimit({
  sources,
}: LookServices) {
  const reached = yield* sources.reachedCostLimit;
  if (Option.isSome(reached)) {
    const { window, resetsAtText } = reached.value;
    return yield* noPage(
      `The ${window} cost limit is reached. It ends at ${resetsAtText}.`
    );
  }
});

const repairsLeft = (
  { behavior, refusedLooks }: LookServices,
  { eventId, research }: LookingRun
) =>
  Effect.map(
    refusedLooks({ eventId, jobId: research?.jobId }),
    (looks) => behavior.maxPageRepairsPerRun - looks + 1
  );

const repairsLeftText = (left: number) =>
  left === 1
    ? "This is the last repair that is allowed. Use it before you answer."
    : `You can still repair it ${left} times. Use them before you answer.`;

export const refuseWhenLooksEnded = Effect.fnUntraced(
  function* refuseWhenLooksEnded(services: LookServices, run: LookingRun) {
    yield* stopAtCostLimit(services);
    if ((yield* repairsLeft(services, run)) < 1) {
      return yield* repairsEnded;
    }
  }
);

const screensAfterFirst = (
  pageHeight: number,
  maxScreens: number
): readonly PageScreen[] => {
  const { height } = phoneScreen;
  const screens = Math.ceil(pageHeight / height);
  const count = Math.min(screens, maxScreens) - 1;
  if (count <= 0) {
    return [];
  }
  const endTop =
    screens > maxScreens ? pageHeight - height : (screens - 1) * height;
  return Arr.makeBy(count, (index) => {
    const top = index === count - 1 ? endTop : (index + 1) * height;
    return { top, height: Math.min(height, pageHeight - top) };
  });
};

const picturesOf = Effect.fnUntraced(function* picturesOf(
  services: LookServices,
  { document, height, picture }: PageOnPhone,
  eventId: string
) {
  const others = yield* Effect.forEach(
    screensAfterFirst(height, services.behavior.maxPagePhoneScreens),
    (screen) =>
      drawPicture(services, { document, screen }, eventId).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.fail(notSeen),
            onSome: (drawn) => Effect.succeed(drawn.picture),
          })
        )
      ),
    { concurrency: screensDrawnAtOnce }
  );
  return [picture, ...others];
});

interface PageToSee {
  readonly name: string;
  readonly request: string;
  readonly connectedServices: ServicesOfPage | undefined;
  readonly values: readonly PageValue[];
}

const problemsSeen = Effect.fnUntraced(function* problemsSeen(
  services: LookServices,
  {
    drawn,
    name,
    request,
    connectedServices,
  }: PageToSee & { readonly drawn: PageOnPhone },
  run: LookingRun
) {
  const pictures = yield* picturesOf(services, drawn, run.eventId);
  yield* stopAtCostLimit(services);
  return yield* services
    .lookAtPage(
      {
        name,
        request,
        connectedServices,
        ownerWords: run.ownerWords,
        taint: run,
        pictures,
        leavesOutTheMiddle: drawn.height > pictures.length * phoneScreen.height,
      },
      run
    )
    .pipe(
      Effect.tapError(({ reason }) =>
        Effect.logWarning("Billy did not see a page", { reason })
      ),
      Effect.mapError(() => notSeen)
    );
});

export const lookOrRefuse = Effect.fnUntraced(function* lookOrRefuse(
  services: LookServices,
  page: PageToSee & { readonly drawn: Option.Option<PageOnPhone> },
  run: LookingRun
) {
  if (Option.isNone(page.drawn)) {
    return yield* notSeen;
  }
  const drawn = page.drawn.value;
  const problems = yield* problemsSeen(services, { ...page, drawn }, run);
  if (problems.length === 0) {
    return drawn.picture;
  }
  const left = yield* repairsLeft(services, run);
  if (left < 1) {
    return yield* repairsEnded;
  }
  yield* services.recordReads(recordIdsOfParts(page.values), run.eventId);
  const seen = textForModel(
    problems.map((problem) => `- ${problem}`).join("\n"),
    taintOfParts([run, ...page.values])
  );
  return yield* refused(
    `The picture of the page shows problems:\n${seen}\nRepair the layout and keep what is good. Give the same request again: what you take out of it, the Owner does not get. ${repairsLeftText(left)}`
  );
});
