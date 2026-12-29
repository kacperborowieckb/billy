import { Data, Effect, Option, Schema } from "effect";

import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { toolDeclarationsOf } from "../model-gateway/in-process-tool-host.ts";
import type { ModelGateway } from "../model-gateway/model-gateway.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import { noToolHost } from "../model-gateway/tool-host.ts";
import type { ToolHost } from "../model-gateway/tool-host.ts";
import { lookReportName } from "./page-look-names.ts";
import { pageLookMessage, pageLookSystemText } from "./page-look-prompt.ts";
import type { PageView } from "./page-look-prompt.ts";

const LookReport = Schema.Struct({
  problems: Schema.Array(Schema.String).pipe(
    Schema.annotate({
      description:
        "Each problem in one or two sentences: where it is on the page, what is wrong, and what to change in the layout. The worst comes first. An empty list when the page is good.",
    })
  ),
});

export const pageLookTools: AgentTools = {
  [lookReportName]: outcomeTool({
    description: "Say what must change before the person gets the page.",
    inputSchema: effectInputSchema(LookReport),
  }),
};

const lookHost: ToolHost = {
  ...noToolHost,
  declarations: toolDeclarationsOf(pageLookTools),
};

const decodeReport = Schema.decodeUnknownOption(
  Schema.fromJsonString(LookReport)
);

export class PageNotSeen extends Data.TaggedError("PageNotSeen")<{
  readonly reason: string;
}> {}

export interface LookRun {
  readonly eventId: string;
  readonly deadlineAtMillis: number | undefined;
}

export type LookAtPage = (
  view: PageView,
  run: LookRun
) => Effect.Effect<readonly string[], PageNotSeen>;

export const lookAtPageWith = ({
  generate,
}: Pick<ModelGateway["Service"], "generate">): LookAtPage =>
  Effect.fnUntraced(function* lookAtPage(view, { eventId, deadlineAtMillis }) {
    const { endedWith } = yield* generate({
      task: "page_look",
      eventId,
      system: pageLookSystemText,
      messages: [pageLookMessage(view)],
      toolHost: lookHost,
      messagesReadOnce: true,
      stepLimit: 1,
      ...(deadlineAtMillis === undefined ? {} : { deadlineAtMillis }),
    }).pipe(
      Effect.catchTags({
        StepLimitReached: () =>
          Effect.fail(new PageNotSeen({ reason: "no_report" })),
        ModelUnavailable: ({ errorKind }) =>
          Effect.fail(new PageNotSeen({ reason: errorKind.kind })),
        EffectDrizzleQueryError: Effect.die,
      })
    );
    const report = Option.fromUndefinedOr(endedWith[0]).pipe(
      Option.filter(({ name }) => name === lookReportName),
      Option.flatMap(({ input }) => decodeReport(input))
    );
    return Option.isSome(report)
      ? report.value.problems.filter((problem) => problem.trim() !== "")
      : yield* new PageNotSeen({ reason: "no_report" });
  });
